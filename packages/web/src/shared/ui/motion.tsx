import { LazyMotion, MotionConfig, type Transition } from "motion/react";
import type { ReactNode } from "react";

// Layout animations need motion's larger feature set, so it loads after first paint; until then elements render in place.
const loadFeatures = () => import("./motion-features.ts").then((module) => module.default);

/** Motion for the whole console: features load lazily, and the person's reduced-motion setting turns movement off. */
export const MotionProvider = ({ children }: { children: ReactNode }) => (
  <LazyMotion features={loadFeatures} strict>
    <MotionConfig reducedMotion="user">{children}</MotionConfig>
  </LazyMotion>
);

const seconds = (token: string, fallback: number) => {
  const value = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(token));
  return Number.isFinite(value) ? value / 1000 : fallback;
};

/** A critically damped spring (no overshoot) that settles in about --motion-panel, for indicators that slide. */
export const slide = (): Transition => ({ type: "spring", bounce: 0, visualDuration: seconds("--motion-panel", 0.22) });
/** Entry: --motion-route on --motion-ease. */
export const enter = (): Transition => ({ duration: seconds("--motion-route", 0.16), ease: [0.22, 1, 0.36, 1] });
