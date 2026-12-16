import { useEffect, useLayoutEffect, type RefObject } from "react";

/**
 * Keeps `--fill-top` on `root` at the page offset of the element `selector` finds inside it, so CSS can size that element
 * to end at the window's bottom (`calc(100dvh - var(--fill-top) - …)`) whatever sits above it: a heading that wraps, a
 * notice that appears, a toolbar that grows. It measures after every render, when `root` resizes and when the window does.
 */
export const useWindowFill = (root: RefObject<HTMLElement | null>, selector: string) => {
  const measure = () => {
    const element = root.current;
    const target = element?.querySelector<HTMLElement>(selector);
    if (!element || !target) return;
    const top = `${Math.round(target.getBoundingClientRect().top + window.scrollY)}px`;
    if (element.style.getPropertyValue("--fill-top") !== top) element.style.setProperty("--fill-top", top);
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  // The measure reads only the ref and the page, so the first one serves for the element's life.
  }, []);
};
