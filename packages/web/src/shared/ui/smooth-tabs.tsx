import { animate, m, useMotionValue, useReducedMotion, type AnimationPlaybackControls, type MotionValue } from "motion/react";
import {
  Children, cloneElement, createContext, isValidElement, use, useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type ComponentProps, type KeyboardEvent, type PointerEvent, type ReactElement, type ReactNode, type RefObject,
} from "react";
import { cn } from "./primitives.tsx";
import { enter, slide } from "./motion.tsx";

/**
 * Smooth tabs, adapted from Kokonut UI's Swipe Tabs (MIT): https://kokonutui.com/docs/navigation/smooth-tab
 * Kept: one indicator drawn from a fractional tab position, so it can follow a drag and hand the drag's speed to the
 * spring that settles it; dragging the chosen option's indicator, or swiping across the panel on touch, moves to a
 * neighbouring option; a held arrow key jumps instead of queueing springs. Adapted: two kinds over one API (below); the
 * indicator stays inside the chosen option and slides from where it was; only the chosen panel is mounted, so a field
 * never exists twice; the spring is critically damped (--motion-panel) and nothing moves under reduced motion; the
 * console's tokens and classes in style.css instead of Tailwind colours.
 * - kind "tabs" is a tablist that switches panels; arrow keys move focus and Enter or Space selects.
 * - kind "radio" is a radiogroup for a segmented filter; arrow keys select as they move.
 * Both keep one tab stop (roving tabindex) and wrap with the arrow keys; Home and End jump to the ends.
 */
type Kind = "tabs" | "radio";
type Choose = { velocity?: number; jump?: boolean; focus?: boolean };
type TabsState = {
  kind: Kind; value: string | null; base: string; direction: number; activateOnFocus: boolean;
  list: RefObject<HTMLDivElement | null>; indicator: RefObject<HTMLSpanElement | null>;
  /** The indicator's position in options: 0 … n - 1 at rest, fractional while it moves, beyond the ends while stretched. */
  progress: MotionValue<number>;
  /** True while a drag or swipe moves the indicator by hand. */
  dragging: RefObject<boolean>;
  select: (value: string, how?: Choose) => void;
  /** Stops the indicator where it is drawn, so a drag can pick it up mid-flight. */
  hold: () => void;
  /** Sends the indicator back to the chosen option. */
  settle: (velocity?: number) => void;
};
const TabsContext = createContext<TabsState | null>(null);
const TabStop = createContext<string | undefined>(undefined);

const useTabs = (part: string) => {
  const state = use(TabsContext);
  if (!state) throw new Error(`${part} must be inside SmoothTabs.`);
  return state;
};
const tabId = (base: string, value: string) => `${base}tab-${value}`;
const panelId = (base: string, value: string) => `${base}panel-${value}`;
const tabsIn = (list: HTMLElement | null) => [...(list?.querySelectorAll<HTMLButtonElement>("[data-smooth-tab]") ?? [])];

/** Past the first or last option the indicator moves this fraction of the drag. */
const rubber = 0.35;
/** Movement, in px, before deciding between a horizontal drag and a vertical scroll. */
const axisLock = 6;
/** A release at this speed (options per second) moves on however short the drag was. */
const flick = 2.5;
/** Release speed is measured over the last stretch of the drag only, in ms. */
const velocityWindow = 100;

type Box = { left: number; top: number; width: number; height: number };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
/** Each option's box in the list's own coordinates, so a transformed ancestor (a dialog scaling in) doesn't skew it. */
const boxes = (tabs: HTMLElement[]): Box[] =>
  tabs.map((tab) => ({ left: tab.offsetLeft, top: tab.offsetTop, width: tab.offsetWidth, height: tab.offsetHeight }));

/** The indicator's box at a fractional position; past an end it presses against the wall and gives on the far side. */
const boxAt = (all: Box[], progress: number): Box | undefined => {
  const last = all.length - 1;
  if (last < 0) return undefined;
  const p = clamp(progress, 0, last);
  const i = Math.min(Math.floor(p), Math.max(last - 1, 0));
  const a = all[i]!;
  const b = all[Math.min(i + 1, last)]!;
  const t = p - i;
  let left = lerp(a.left, b.left, t);
  let width = lerp(a.width, b.width, t);
  const over = progress < 0 ? -progress : progress - last;
  if (over > 0) {
    const squash = width * Math.min(over, 0.5) * 0.4;
    width -= squash;
    if (progress > last) left += squash;
  }
  return { left, width, top: lerp(a.top, b.top, t), height: lerp(a.height, b.height, t) };
};
const stretch = (raw: number, last: number) => raw < 0 ? raw * rubber : raw > last ? last + (raw - last) * rubber : raw;

/** The fractional position whose indicator is centred on `x`, from the options' centres. */
const positionAt = (all: Box[], x: number) => {
  const centres = all.map((box) => box.left + box.width / 2);
  const last = centres.length - 1;
  if (last < 1) return 0;
  let i = 0;
  while (i < last - 1 && x > centres[i + 1]!) i++;
  const a = centres[i]!;
  const b = centres[i + 1]!;
  return i + (x - a) / (b - a || 1);
};
const centreAt = (all: Box[], progress: number) => {
  const box = boxAt(all, clamp(progress, 0, all.length - 1));
  return box ? box.left + box.width / 2 : 0;
};

/** The enabled option nearest to `index`, preferring the side the drag was heading. */
const nearestEnabled = (tabs: HTMLButtonElement[], index: number, toward: number) => {
  const at = clamp(index, 0, tabs.length - 1);
  for (let step = 0; step < tabs.length; step++) {
    for (const candidate of toward < 0 ? [at - step, at + step] : [at + step, at - step]) {
      if (tabs[candidate] && !tabs[candidate].disabled) return candidate;
    }
  }
  return -1;
};

/** Speed in options per second over the last stretch of samples. */
const speed = (samples: { p: number; t: number }[]) => {
  const first = samples[0];
  const last = samples.at(-1);
  if (!first || !last || last.t === first.t) return 0;
  return ((last.p - first.p) / (last.t - first.t)) * 1000;
};

export const SmoothTabs = <Value extends string,>({ kind = "tabs", value, onValueChange, activateOnFocus = kind === "radio", children }: {
  kind?: Kind;
  /** null: no option here is chosen (the choice lives elsewhere, such as a "More kinds" menu). */
  value: Value | null;
  onValueChange: (value: Value) => void;
  /** Select as focus moves. Radios always do; tabs wait for Enter or Space unless set. */
  activateOnFocus?: boolean;
  children: ReactNode;
}) => {
  const base = useId();
  const list = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  const progress = useMotionValue(-1);
  const still = useReducedMotion() ?? false;
  const [direction, setDirection] = useState(0);
  const [, setNudge] = useState(0);
  const dragging = useRef(false);
  const running = useRef<AnimationPlaybackControls | null>(null);
  /** The option the indicator rests in (-1: none), and where the running spring is heading (NaN: nowhere yet). */
  const chosen = useRef(-1);
  const heading = useRef(Number.NaN);
  const next = useRef<Choose>({});

  // The indicator lives in the chosen option; away from it, it is moved and sized to the drawn position.
  const paint = useCallback((p: number) => {
    const tabs = tabsIn(list.current);
    const own = tabs[chosen.current];
    const element = indicator.current;
    if (!element || !own) return;
    const box = Math.abs(p - chosen.current) < 0.001 ? undefined : boxAt(boxes(tabs), p);
    element.style.transform = box ? `translate(${box.left - own.offsetLeft}px, ${box.top - own.offsetTop}px)` : "";
    element.style.inlineSize = box ? `${box.width}px` : "";
    element.style.blockSize = box ? `${box.height}px` : "";
  }, []);
  useEffect(() => progress.on("change", paint), [progress, paint]);
  useEffect(() => () => running.current?.stop(), []);

  const glide = (to: number, { velocity = 0, jump = false }: Choose = {}) => {
    running.current?.stop();
    running.current = null;
    heading.current = to;
    if (jump || still || progress.get() < 0) {
      progress.jump(to);
      paint(to);
      return;
    }
    running.current = animate(progress, to, { ...slide(), velocity });
  };

  // A new choice slides the indicator from wherever it was drawn: the old option, or the end of a drag.
  useLayoutEffect(() => {
    const at = value === null ? -1 : tabsIn(list.current).findIndex((tab) => tab.dataset.value === value);
    if (at !== chosen.current) {
      chosen.current = at;
      const how = next.current;
      next.current = {};
      if (at < 0) {
        running.current?.stop();
        heading.current = Number.NaN;
        progress.jump(-1);
        return;
      }
      glide(at, how);
      paint(progress.get());
    } else if (at >= 0 && !dragging.current && heading.current !== at) {
      // A choice the owner refused: the indicator goes back.
      glide(at);
    }
  });

  const select = (option: string, how: Choose = {}) => {
    const tabs = tabsIn(list.current);
    if (how.focus) tabs.find((tab) => tab.dataset.value === option)?.focus();
    if (option === value) {
      glide(chosen.current, how);
      return;
    }
    const order = tabs.map((tab) => tab.dataset.value);
    const from = value === null ? -1 : order.indexOf(value);
    setDirection(from === -1 ? 0 : Math.sign(order.indexOf(option) - from));
    next.current = how;
    heading.current = Number.NaN;
    setNudge((n) => n + 1);
    onValueChange(option as Value);
  };
  const hold = () => {
    running.current?.stop();
    running.current = null;
    heading.current = Number.NaN;
  };
  return <TabsContext value={{
    kind, value, base, direction, activateOnFocus, list, indicator, progress, dragging, select, hold,
    settle: (velocity = 0) => glide(chosen.current, { velocity }),
  }}>
    {children}
  </TabsContext>;
};

type TabProps = { value?: unknown; disabled?: boolean };
const optionsOf = (children: ReactNode) => Children.toArray(children).flatMap((child) =>
  isValidElement<TabProps>(child) && typeof child.props.value === "string"
    ? [{ value: child.props.value, disabled: !!child.props.disabled }] : []);

type Drag = { pointer: number; x: number; y: number; axis: "x" | "y" | null; centre: number; samples: { p: number; t: number }[] };

export const SmoothTabList = ({ className, variant = "tabs", children, onKeyDown, ...props }:
  Omit<ComponentProps<"div">, "role"> & { variant?: "tabs" | "segments" }) => {
  const tabs = useTabs("SmoothTabList");
  const options = optionsOf(children);
  const drag = useRef<Drag | null>(null);
  const swallowClick = useRef(false);
  // The chosen option is the one tab stop; with nothing chosen here, the first option takes it.
  const stop = options.find((option) => option.value === tabs.value && !option.disabled)?.value
    ?? options.find((option) => !option.disabled)?.value;
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const enabled = tabsIn(event.currentTarget).filter((tab) => !tab.disabled);
    const current = enabled.indexOf(event.target as HTMLButtonElement);
    if (current === -1) return;
    const vertical = tabs.kind === "radio";
    const index = event.key === "ArrowRight" || (vertical && event.key === "ArrowDown") ? (current + 1) % enabled.length
      : event.key === "ArrowLeft" || (vertical && event.key === "ArrowUp") ? (current - 1 + enabled.length) % enabled.length
        : event.key === "Home" ? 0 : event.key === "End" ? enabled.length - 1 : -1;
    const target = enabled[index];
    if (!target) return;
    event.preventDefault();
    target.focus();
    // A held key repeats faster than any spring settles, so it jumps.
    if (tabs.activateOnFocus && target.dataset.value !== undefined) tabs.select(target.dataset.value, { jump: event.repeat });
  };

  // The chosen option's indicator can be dragged along the row; letting go chooses the option it was nearest to.
  const grab = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || tabs.value === null || drag.current) return;
    const tab = (event.target as Element).closest<HTMLButtonElement>("[data-smooth-tab]");
    if (!tab || tab.dataset.value !== tabs.value || tab.disabled) return;
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, axis: null, centre: 0, samples: [] };
  };
  const pull = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    const all = boxes(tabsIn(event.currentTarget));
    if (current.axis === null) {
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < axisLock) return;
      current.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (current.axis === "y") return;
      tabs.hold();
      tabs.dragging.current = true;
      current.centre = centreAt(all, tabs.progress.get());
      current.x = event.clientX;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.dragging = "";
    }
    if (current.axis !== "x") return;
    const p = stretch(positionAt(all, current.centre + event.clientX - current.x), all.length - 1);
    tabs.progress.set(p);
    current.samples.push({ p, t: event.timeStamp });
    while (current.samples.length > 2 && event.timeStamp - current.samples[0]!.t > velocityWindow) current.samples.shift();
  };
  const release = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    drag.current = null;
    delete event.currentTarget.dataset.dragging;
    if (current.axis !== "x") return;
    tabs.dragging.current = false;
    const velocity = speed(current.samples);
    if (cancelled) return tabs.settle();
    // The release would click the option under the pointer; the drag has already chosen.
    swallowClick.current = true;
    window.setTimeout(() => { swallowClick.current = false; }, 0);
    const all = tabsIn(event.currentTarget);
    const p = tabs.progress.get();
    const aim = Math.abs(velocity) > flick ? (velocity > 0 ? Math.floor(p) + 1 : Math.ceil(p) - 1) : Math.round(p);
    const target = all[nearestEnabled(all, aim, velocity)]?.dataset.value;
    if (target === undefined) return tabs.settle(velocity);
    tabs.select(target, { velocity, focus: true });
  };

  return <div ref={tabs.list} role={tabs.kind === "tabs" ? "tablist" : "radiogroup"} {...props} data-variant={variant}
    className={cn("smooth-tab-list", className)} onKeyDown={move}
    onPointerDown={grab} onPointerMove={pull} onPointerUp={(event) => release(event, false)}
    onPointerCancel={(event) => release(event, true)} onLostPointerCapture={(event) => release(event, false)}
    onClickCapture={(event) => {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    }}>
    <TabStop value={stop}>{children}</TabStop>
  </div>;
};

export const SmoothTab = ({ value, className, children, onClick, ...props }:
  Omit<ComponentProps<"button">, "value" | "role" | "type"> & { value: string }) => {
  const tabs = useTabs("SmoothTab");
  const stop = use(TabStop);
  const selected = tabs.value === value;
  const tab = tabs.kind === "tabs";
  return <button type="button" role={tab ? "tab" : "radio"} id={tabId(tabs.base, value)} data-smooth-tab="" data-value={value}
    aria-selected={tab ? selected : undefined} aria-checked={tab ? undefined : selected}
    aria-controls={tab && selected ? panelId(tabs.base, value) : undefined} tabIndex={stop === value ? 0 : -1}
    data-selected={selected ? "" : undefined} {...props} className={cn("smooth-tab", className)}
    onClick={(event) => {
      onClick?.(event);
      if (!event.defaultPrevented) tabs.select(value);
    }}>
    {selected && <span ref={tabs.indicator} className="smooth-tabs-indicator" aria-hidden="true">
      <span className="smooth-tabs-marker" />
    </span>}
    {children}
  </button>;
};

/** Where a horizontal swipe can't start: fields (text selection) and anything that scrolls sideways itself. */
const keepsSwipe = (target: EventTarget | null, stop: HTMLElement) => {
  for (let element = target instanceof Element ? target : null; element && element !== stop; element = element.parentElement) {
    if (element.matches("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return true;
    const { overflowX } = getComputedStyle(element);
    if ((overflowX === "auto" || overflowX === "scroll") && element.scrollWidth > element.clientWidth) return true;
  }
  return false;
};

/**
 * Shows the chosen panel. A newly chosen panel fades in with a small slide that follows the tab change. The old panel
 * leaves at once, so a field never exists twice (one leaving, one arriving) for assistive technology or autofill.
 * On touch, a sideways swipe across the panel drags it and the indicator together; letting go past a quarter of the
 * width, or with a flick, chooses the neighbouring option.
 */
export const SmoothTabPanels = ({ className, children }: { className?: string; children: ReactNode }) => {
  const tabs = useTabs("SmoothTabPanels");
  const frame = useRef<HTMLDivElement>(null);
  const latest = useRef(tabs);
  latest.current = tabs;
  // Each visit mounts the panel afresh, so its fields start from the draft; the first panel shows without motion.
  const [shown, setShown] = useState({ value: tabs.value, visit: 0 });
  if (shown.value !== tabs.value) setShown({ value: tabs.value, visit: shown.visit + 1 });
  const chosen = Children.toArray(children).find((child): child is ReactElement<PanelProps> =>
    isValidElement<TabProps>(child) && child.props.value === tabs.value);

  // Touch events, not pointer events: the page keeps its vertical scroll, and only a swipe that is clearly sideways
  // is claimed (its touchmove cancelled), so nothing inside loses its own touch scrolling.
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let swipe: { x: number; y: number; axis: "x" | "y" | null; start: number; width: number; samples: { p: number; t: number }[] } | null = null;
    const panel = () => element.querySelector<HTMLElement>(":scope > [role='tabpanel']");
    const start = (event: TouchEvent) => {
      const state = latest.current;
      const touch = event.touches[0];
      const at = tabsIn(state.list.current).findIndex((tab) => tab.dataset.value === state.value);
      if (event.touches.length !== 1 || !touch || at < 0 || keepsSwipe(event.target, element)) return void (swipe = null);
      swipe = { x: touch.clientX, y: touch.clientY, axis: null, start: at, width: element.clientWidth || 1, samples: [] };
    };
    const moveTouch = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!swipe || !touch) return;
      const dx = touch.clientX - swipe.x;
      const dy = touch.clientY - swipe.y;
      if (swipe.axis === null) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < axisLock) {
          if (Math.abs(dx) > Math.abs(dy) && event.cancelable) event.preventDefault();
          return;
        }
        swipe.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        if (swipe.axis === "y") return void (swipe = null);
        latest.current.hold();
        latest.current.dragging.current = true;
      }
      if (event.cancelable) event.preventDefault();
      const last = tabsIn(latest.current.list.current).length - 1;
      const p = stretch(swipe.start - dx / swipe.width, last);
      latest.current.progress.set(p);
      const shift = (swipe.start - p) * swipe.width;
      const target = panel();
      if (target) target.style.translate = `${shift}px 0`;
      swipe.samples.push({ p, t: event.timeStamp });
      while (swipe.samples.length > 2 && event.timeStamp - swipe.samples[0]!.t > velocityWindow) swipe.samples.shift();
    };
    const end = (event: TouchEvent) => {
      const current = swipe;
      swipe = null;
      if (!current || current.axis !== "x") return;
      const state = latest.current;
      state.dragging.current = false;
      const target = panel();
      const velocity = speed(current.samples);
      const p = state.progress.get();
      const moved = p - current.start;
      const all = tabsIn(state.list.current);
      const aim = event.type === "touchcancel" ? current.start
        : Math.abs(velocity) > flick || Math.abs(moved) > 0.25 ? current.start + Math.sign(Math.abs(velocity) > flick ? velocity : moved)
          : current.start;
      const option = aim !== current.start && all[aim] && !all[aim].disabled ? all[aim].dataset.value : undefined;
      if (target) {
        const from = target.style.translate;
        target.style.translate = "";
        // Back to rest: the same panel slides home; a new one takes its place and enters on its own.
        if (option === undefined && from && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          target.animate([{ translate: from }, { translate: "0 0" }], { duration: 220, easing: "cubic-bezier(.22, 1, .36, 1)" });
        }
      }
      if (option === undefined) state.settle(velocity);
      else state.select(option, { velocity });
    };
    element.addEventListener("touchstart", start, { passive: true });
    element.addEventListener("touchmove", moveTouch, { passive: false });
    element.addEventListener("touchend", end);
    element.addEventListener("touchcancel", end);
    return () => {
      element.removeEventListener("touchstart", start);
      element.removeEventListener("touchmove", moveTouch);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", end);
    };
  }, []);

  return <div ref={frame} className={cn("smooth-tab-panels", className)}>
    <PanelEntry value={shown.visit > 0}>
      {chosen && cloneElement(chosen, { key: `${String(chosen.key)}:${shown.visit}` })}
    </PanelEntry>
  </div>;
};

const PanelEntry = createContext(false);
type PanelProps = { value: string; className?: string; children: ReactNode };
const shift = 8;

export const SmoothTabPanel = ({ value, className, children }: PanelProps) => {
  const tabs = useTabs("SmoothTabPanel");
  const entering = use(PanelEntry);
  const still = useReducedMotion();
  const from = { opacity: 0, x: tabs.direction * shift };
  return <m.div role="tabpanel" id={panelId(tabs.base, value)} aria-labelledby={tabId(tabs.base, value)} tabIndex={0}
    className={cn("smooth-tab-panel", className)}
    initial={entering && !still ? from : false} animate={{ opacity: 1, x: 0 }} transition={enter()}>
    {children}
  </m.div>;
};
