/**
 * Tool dock, adapted from Kokonut UI's Tool Dock (MIT): https://kokonutui.com/docs/navigation/toolbar
 * Kept: a toolbar with one tab stop whose arrow keys, Home and End move along it; one plate that slides on a spring to
 * the item under the pointer or keyboard focus; a tooltip that names the item with its shortcut drawn as keycaps, shown
 * after a short delay that stays warm while moving along the dock, and on keyboard focus. Adapted: the console's dock
 * holds commands, not drawing tools, so the plate marks where you are instead of a chosen tool; the editor keeps its own
 * shortcuts (no single-key tool keys), and its menus are the flyouts; it stays in the page's flow rather than being
 * thrown to a canvas edge; console tokens, radii and the shared tooltip look in style.css.
 */
import { animate, useReducedMotion, type AnimationPlaybackControls } from "motion/react";
import {
  useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type FocusEvent, type KeyboardEvent,
  type PointerEvent,
} from "react";
import { Button, cn } from "../primitives.tsx";

const tipDelay = 400;
/** How long the tooltip stays warm after it hides, so the next item's shows at once. */
const tipWarm = 300;
const plateSpring = { type: "spring", bounce: 0, visualDuration: 0.22 } as const;

type Tip = { label: string; keys: string[]; x: number; y: number; side: "bottom" | "end" };
const itemOf = (target: EventTarget | null) => target instanceof Element ? target.closest<HTMLElement>("[data-dock-item]") : null;
const shown = (element: HTMLElement) => element.getClientRects().length > 0 && !element.matches(":disabled");

/**
 * The dock: a toolbar. Mark each item with `data-dock-item` (DockButton does), and give it `data-dock-tip` and
 * `data-dock-keys` (space-separated keycaps) for its tooltip. Hidden and disabled items are skipped by the arrow keys.
 */
export const ToolDock = ({ orientation = "horizontal", tipSide = orientation === "horizontal" ? "bottom" : "end", className, children,
  onKeyDown, onFocus, onBlur, onPointerOver, onPointerLeave, onPointerDown, ...props }:
  Omit<ComponentProps<"div">, "role"> & { orientation?: "horizontal" | "vertical"; tipSide?: "bottom" | "end" }) => {
  const dock = useRef<HTMLDivElement>(null);
  const plate = useRef<HTMLSpanElement>(null);
  const plateAt = useRef<HTMLElement | null>(null);
  const plateMotion = useRef<AnimationPlaybackControls | null>(null);
  const current = useRef<HTMLElement | null>(null);
  const still = useReducedMotion() ?? false;
  const [tip, setTip] = useState<Tip | null>(null);
  const tipTimer = useRef<number>(undefined);
  const warmUntil = useRef(0);

  const items = useCallback(() => [...(dock.current?.querySelectorAll<HTMLElement>("[data-dock-item]") ?? [])].filter(shown), []);

  // One tab stop: the item last focused, or the first one available.
  const rove = useCallback(() => {
    const all = items();
    const stop = current.current && all.includes(current.current) ? current.current : all[0];
    for (const element of dock.current?.querySelectorAll<HTMLElement>("[data-dock-item]") ?? []) {
      element.tabIndex = element === stop ? 0 : -1;
    }
  }, [items]);
  useLayoutEffect(rove);
  useEffect(() => {
    const element = dock.current;
    if (!element) return;
    // Items appear and hide with the width (a menu only on narrow screens, say), so the tab stop is checked again.
    const observer = new ResizeObserver(rove);
    observer.observe(element);
    return () => observer.disconnect();
  }, [rove]);

  const box = (item: HTMLElement) => {
    const outer = dock.current!.getBoundingClientRect();
    const inner = item.getBoundingClientRect();
    return { x: inner.left - outer.left - dock.current!.clientLeft, y: inner.top - outer.top - dock.current!.clientTop,
      width: inner.width, height: inner.height };
  };

  /** Slides the plate to an item, or fades it where it is when `item` is null. */
  const movePlate = (item: HTMLElement | null) => {
    const element = plate.current;
    if (!element) return;
    plateMotion.current?.stop();
    if (!item) {
      plateAt.current = null;
      plateMotion.current = animate(element, { opacity: 0 }, { duration: still ? 0 : 0.14 });
      return;
    }
    const { x, y, width, height } = box(item);
    // From nowhere the plate appears in place; between items it slides.
    const jump = still || plateAt.current === null;
    plateAt.current = item;
    plateMotion.current = animate(element, { x, y, width, height, opacity: 1 },
      jump ? { duration: 0, opacity: { duration: still ? 0 : 0.14 } } : plateSpring);
  };

  const hideTip = () => {
    window.clearTimeout(tipTimer.current);
    setTip((open) => {
      if (open) warmUntil.current = Date.now() + tipWarm;
      return null;
    });
  };
  const showTip = (item: HTMLElement) => {
    window.clearTimeout(tipTimer.current);
    const label = item.dataset.dockTip;
    if (!label) return setTip(null);
    const open = () => {
      const { x, y, width, height } = box(item);
      setTip({ label, keys: item.dataset.dockKeys?.split(" ").filter(Boolean) ?? [], side: tipSide,
        x: tipSide === "bottom" ? x + width / 2 : x + width, y: tipSide === "bottom" ? y + height : y + height / 2 });
    };
    if (tip || Date.now() < warmUntil.current) open();
    else tipTimer.current = window.setTimeout(open, tipDelay);
  };
  useEffect(() => () => window.clearTimeout(tipTimer.current), []);

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.key === "Escape" && tip) {
      // That Escape only hides the tooltip; the page's own Escape (such as leaving full screen) waits for the next one.
      event.preventDefault();
      hideTip();
      return;
    }
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const all = items();
    const at = all.indexOf(itemOf(event.target)!);
    if (at === -1 || event.target !== all[at]) return;
    const forward = orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
    const back = orientation === "horizontal" ? "ArrowLeft" : "ArrowUp";
    const to = event.key === forward ? (at + 1) % all.length : event.key === back ? (at - 1 + all.length) % all.length
      : event.key === "Home" ? 0 : event.key === "End" ? all.length - 1 : -1;
    if (to === -1) return;
    event.preventDefault();
    all[to]?.focus();
  };

  return <div ref={dock} role="toolbar" aria-orientation={orientation} {...props} className={cn("tool-dock", className)}
    data-orientation={orientation} onKeyDown={move}
    onFocus={(event: FocusEvent<HTMLDivElement>) => {
      onFocus?.(event);
      const item = itemOf(event.target);
      if (!item) return;
      current.current = item;
      rove();
      if (item.matches(":focus-visible")) {
        movePlate(item);
        showTip(item);
      }
    }}
    onBlur={(event: FocusEvent<HTMLDivElement>) => {
      onBlur?.(event);
      hideTip();
      if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(":hover")) movePlate(null);
    }}
    onPointerOver={(event: PointerEvent<HTMLDivElement>) => {
      onPointerOver?.(event);
      if (event.pointerType === "touch") return;
      const item = itemOf(event.target);
      if (!item || item === plateAt.current) return;
      movePlate(item);
      showTip(item);
    }}
    onPointerLeave={(event: PointerEvent<HTMLDivElement>) => {
      onPointerLeave?.(event);
      hideTip();
      const focused = itemOf(document.activeElement);
      movePlate(focused && event.currentTarget.contains(focused) && focused.matches(":focus-visible") ? focused : null);
    }}
    onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
      onPointerDown?.(event);
      hideTip();
    }}>
    <span ref={plate} className="tool-dock-plate" aria-hidden="true" />
    {children}
    {tip && <span className="tip tool-dock-tip" data-side={tip.side} aria-hidden="true"
      style={{ insetInlineStart: tip.x, insetBlockStart: tip.y }}>
      {tip.label}
      {tip.keys.length > 0 && <span className="tool-dock-keys">{tip.keys.map((key, index) => <kbd key={index}>{key}</kbd>)}</span>}
    </span>}
  </div>;
};

/** A dock item: a ghost button whose hover surface is the dock's sliding plate. `shortcut` is drawn as keycaps in its tooltip. */
export const DockButton = ({ tip, shortcut, className, variant = "ghost", ...props }: ComponentProps<typeof Button> & {
  tip?: string; shortcut?: string[];
}) => <Button variant={variant} {...props} data-dock-item="" data-dock-tip={tip} data-dock-keys={shortcut?.join(" ")}
  className={cn(variant === "ghost" && "hover:bg-transparent", className)} />;
