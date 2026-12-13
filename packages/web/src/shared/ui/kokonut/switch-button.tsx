/**
 * Switch button, adapted from Kokonut UI (MIT): https://kokonutui.com/docs/buttons/switch-button
 * Kept: the sun folds into a moon (rays retract one after another while a bite slides over the disc), and the new theme
 * spreads from the button as a circle. Adapted: the console owns the theme (data-theme on <html>) and runs the reveal
 * through its own view transition; the button is the top bar's icon button; part states live in style.css.
 */
import { useId, useLayoutEffect, useRef, type ComponentProps } from "react";
import { buttonVariants, cn } from "../primitives.tsx";

type Theme = "light" | "dark";
const easeOut = "cubic-bezier(0.23, 1, 0.32, 1)";
const easeInOut = "cubic-bezier(0.65, 0, 0.35, 1)";
const rayAngles = [0, 45, 90, 135, 180, 225, 270, 315];
const rays = rayAngles.map((deg) => {
  const rad = (deg * Math.PI) / 180;
  const at = (r: number) => ({ x: Number((12 + r * Math.cos(rad)).toFixed(2)), y: Number((12 + r * Math.sin(rad)).toFixed(2)) });
  return { deg, from: at(7.5), to: at(10) };
});
const animated = ["opacity", "scale", "translate"] as const;
type Snapshot = Map<Element, Keyframe>;

const snapshot = (elements: Element[]): Snapshot => {
  const map: Snapshot = new Map();
  for (const element of elements) {
    const style = getComputedStyle(element);
    const frame: Keyframe = { offset: 0 };
    for (const property of animated) frame[property] = style.getPropertyValue(property);
    map.set(element, frame);
    for (const running of element.getAnimations()) running.cancel();
  }
  return map;
};

const timing = (element: Element, toDark: boolean): KeyframeAnimationOptions => {
  const { part, index = "0" } = (element as SVGElement).dataset;
  const i = Number(index);
  // Rays retract one after another; on the way back they wait for the bite to clear first.
  if (part === "ray") return { delay: toDark ? i * 18 : 140 + i * 22, duration: 260, easing: easeOut };
  if (part === "bite") return { delay: toDark ? 60 : 0, duration: 380, easing: easeInOut };
  return { delay: toDark ? 40 : 0, duration: 380, easing: easeOut };
};

/**
 * The top bar's theme toggle: a pressed "Dark theme" button. It reports the click point so the shell can spread the new
 * theme from it, and morphs its icon from the old theme's look whenever the theme changes from this button.
 */
export const SwitchButton = ({ theme, onThemeChange, className, onClick, ...props }: ComponentProps<"button"> & {
  theme: Theme;
  onThemeChange: (next: Theme, origin: { x: number; y: number }) => void;
}) => {
  const icon = useRef<SVGSVGElement>(null);
  const pending = useRef<Snapshot>(null);
  const maskId = `${useId()}-moon`;
  useLayoutEffect(() => {
    const from = pending.current;
    pending.current = null;
    if (!from || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const [element, frame] of from) element.animate([frame, {}], { ...timing(element, theme === "dark"), fill: "backwards" });
  }, [theme]);

  return <button type="button" aria-label="Dark theme" aria-pressed={theme === "dark"} {...props}
    className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "theme-toggle switch-button", className)}
    onClick={(event) => {
      onClick?.(event);
      if (event.defaultPrevented) return;
      const rect = event.currentTarget.getBoundingClientRect();
      pending.current = snapshot([...(icon.current?.querySelectorAll("[data-part]") ?? [])]);
      onThemeChange(theme === "dark" ? "light" : "dark", { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    }}>
    <svg ref={icon} aria-hidden="true" className="switch-button-icon" fill="none" viewBox="0 0 24 24" width={16} height={16}>
      <mask id={maskId}>
        <rect fill="white" height="32" width="32" x="-4" y="-4" />
        <circle cx="17" cy="7" r="7.5" fill="black" data-part="bite" />
      </mask>
      <g mask={`url(#${maskId})`}>
        <circle cx="12" cy="12" r="4.75" fill="currentColor" data-part="disc" />
      </g>
      <g stroke="currentColor" strokeLinecap="round" strokeWidth="2">
        {rays.map((ray, index) => <line key={ray.deg} data-part="ray" data-index={index}
          x1={ray.from.x} y1={ray.from.y} x2={ray.to.x} y2={ray.to.y} />)}
      </g>
    </svg>
  </button>;
};
