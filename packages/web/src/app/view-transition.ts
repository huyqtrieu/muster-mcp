import { flushSync } from "react-dom";

type TransitionKind = "route" | "theme";
let latest = 0;
let themeChanging = false;

const motionAllowed = () => document.visibilityState === "visible"
  && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let ghostStyles: { from: number; sheets: CSSStyleSheet[] } | undefined;
/** The page's own styles, copied once (and again when a lazy route adds a stylesheet) for the picture's shadow root. */
const pictureStyles = () => {
  if (ghostStyles?.from === document.styleSheets.length) return ghostStyles.sheets;
  const page = new CSSStyleSheet();
  page.replaceSync([...document.styleSheets].map((sheet) => {
    try {
      return [...sheet.cssRules].map((rule) => rule.cssText).join("\n");
    } catch {
      return "";
    }
  }).join("\n"));
  const still = new CSSStyleSheet();
  still.replaceSync("*, *::before, *::after { animation: none !important; transition: none !important; }");
  ghostStyles = { from: document.styleSheets.length, sheets: [page, still] };
  return ghostStyles.sheets;
};

/**
 * Cross-fades the content area on a route change without ever covering the live page. The old content is copied into an
 * inert, click-through picture over the content area that fades out while the new page fades up underneath, so a click
 * made during the fade lands on the new page or the shell at once. (A View Transition would hold every click until it ends.)
 * The picture lives in a closed shadow root, hidden from assistive technology and from text queries on the page.
 */
const crossFadeRoute = (update: () => void) => {
  const content = document.querySelector<HTMLElement>(".main");
  const host = content?.parentElement;
  if (!content || !host || !motionAllowed()) {
    update();
    return;
  }
  const id = ++latest;
  document.querySelectorAll(".route-ghost").forEach((ghost) => ghost.remove());
  const before = content.getBoundingClientRect();
  const top = Math.max(before.top, 0);
  const picture = content.cloneNode(true) as HTMLElement;
  picture.removeAttribute("id");
  picture.querySelectorAll("[id]").forEach((element) => element.removeAttribute("id"));
  Object.assign(picture.style, { inlineSize: "100%", marginBlockStart: `${before.top - top}px` });
  const ghost = document.createElement("div");
  ghost.className = "route-ghost";
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  const shadow = ghost.attachShadow({ mode: "closed" });
  shadow.adoptedStyleSheets = pictureStyles();
  shadow.append(picture);

  flushSync(update);
  if (id !== latest) return;
  Object.assign(ghost.style, { inlineSize: `${before.width}px`, blockSize: `${Math.max(window.innerHeight - top, 0)}px` });
  // Placed beside the content so the picture keeps the same container queries; then moved onto the old content's spot,
  // whichever box it ends up positioned against.
  host.append(ghost);
  const placed = ghost.getBoundingClientRect();
  Object.assign(ghost.style, { insetBlockStart: `${top - placed.top}px`, insetInlineStart: `${before.left - placed.left}px` });
  const style = getComputedStyle(document.documentElement);
  const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: parseFloat(style.getPropertyValue("--motion-exit")) || 100,
    easing: style.getPropertyValue("--motion-ease-exit").trim() || "ease-in", fill: "forwards",
  });
  void fade.finished.catch(() => { /* Replaced by a newer route change. */ }).finally(() => ghost.remove());
};

/**
 * Applies a route change with a cross-fade of the content area, or a theme change inside a View Transition that
 * cross-fades the whole page (or, given an origin, reveals the new theme as a circle growing from that point). Without motion (reduced motion, a hidden tab or no View Transitions) the update applies at once.
 */
export const startViewTransition = (update: () => void, kind: TransitionKind, origin?: { x: number; y: number }) => {
  if (kind === "route") {
    crossFadeRoute(update);
    return;
  }
  const root = document.documentElement;
  // A theme change made while the previous one still animates applies at once: starting a second transition over a
  // running reveal is what the browser can't do safely.
  if (typeof document.startViewTransition !== "function" || !motionAllowed() || themeChanging) {
    update();
    return;
  }
  const id = ++latest;
  themeChanging = true;
  root.dataset.transition = origin ? "theme-reveal" : kind;
  const transition = document.startViewTransition(() => flushSync(update));
  // From the top bar's switch, the new theme spreads from the button as a growing circle (Kokonut UI's Switch Button).
  transition.ready.then(() => {
    if (!origin) return;
    const radius = Math.hypot(Math.max(origin.x, window.innerWidth - origin.x), Math.max(origin.y, window.innerHeight - origin.y));
    const style = getComputedStyle(root);
    root.animate({
      clipPath: [`circle(0px at ${origin.x}px ${origin.y}px)`, `circle(${radius}px at ${origin.x}px ${origin.y}px)`],
    }, {
      duration: parseFloat(style.getPropertyValue("--motion-reveal")) || 420,
      easing: style.getPropertyValue("--motion-ease").trim() || "ease-out", pseudoElement: "::view-transition-new(root)",
    });
  }, () => { /* A skipped transition still applies its update. */ });
  void transition.finished.finally(() => {
    themeChanging = false;
    if (latest === id) delete root.dataset.transition;
  });
};
