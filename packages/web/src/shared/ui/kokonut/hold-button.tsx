/**
 * Hold button, adapted from Kokonut UI (MIT): https://kokonutui.com/docs/buttons/hold-button
 * Kept: press and hold to confirm; the fill tracks the hold and drains back after an early release; on completion the
 * button turns solid and the label rolls to a drawn check. Adapted: one danger tone from the console tokens, a stable
 * accessible name, a built-in description of the keyboard path (hold Enter or Space), and classes in style.css.
 */
import { AnimatePresence, animate, m, useMotionValue, useReducedMotion, useTransform, type AnimationPlaybackControls } from "motion/react";
import { Trash2, type LucideIcon } from "lucide-react";
import {
  useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type PointerEvent, type ReactNode,
} from "react";
import { cn } from "../primitives.tsx";

type Phase = "idle" | "holding" | "complete";
const holdKeys = new Set([" ", "Enter"]);
const easeOut = [0.23, 1, 0.32, 1] as const;
const labelTransition = { duration: 0.2, ease: easeOut };
/** Time (ms) a full fill takes to drain after an early release. */
const drainMs = 300;
/** The holding label waits this long (ms), so a quick tap doesn't flicker it. */
const labelDelayMs = 150;

const DrawnCheck = () => (
  <svg aria-hidden="true" className="hold-button-check" fill="none" viewBox="0 0 16 16">
    <m.path d="M3.5 8.5 6.5 11.5 12.5 4.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"
      initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.3, delay: 0.1, ease: easeOut }} />
  </svg>
);

export type HoldButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "onClick"> & {
  /** Idle label, such as "Hold to revoke". */
  children: ReactNode;
  icon?: LucideIcon;
  /** How long (ms) the button has to be held. */
  holdDuration?: number;
  holdingLabel?: ReactNode;
  /** Label once the hold completes, such as "Revoked". */
  completeLabel: ReactNode;
  /** How long (ms) the complete state shows before resetting. 0 keeps it. */
  resetAfter?: number;
  /** Runs once the button has been held for the full duration; a click or an early release never runs it. */
  onHoldComplete: () => void;
};

/**
 * A destructive action confirmed by holding instead of a dialog. Pointer: press and hold. Keyboard: hold Enter or Space.
 * The accessible name stays the idle label (or the caller's aria-label) while the visible label changes.
 */
export const HoldButton = ({
  className, icon: Icon = Trash2, holdDuration = 1200, holdingLabel = "Keep holding", completeLabel, resetAfter = 1800,
  onHoldComplete, children, disabled, "aria-describedby": describedBy, onPointerDown, onPointerUp, onPointerLeave,
  onPointerCancel, onKeyDown, onKeyUp, onBlur, ...props
}: HoldButtonProps) => {
  const [phase, setPhase] = useState<Phase>("idle");
  const [showHoldingLabel, setShowHoldingLabel] = useState(false);
  const labelTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const phaseRef = useRef<Phase>("idle");
  const animation = useRef<AnimationPlaybackControls>(null);
  const completeRef = useRef(onHoldComplete);
  const progress = useMotionValue(0);
  const reduceMotion = useReducedMotion();
  const clipPath = useTransform(progress, (value) => `inset(0 ${(1 - value) * 100}% 0 0)`);
  const hintId = useId();
  const seconds = Math.round(holdDuration / 100) / 10;

  useEffect(() => { completeRef.current = onHoldComplete; }, [onHoldComplete]);
  // The confirmed action ran and the page enabled the button again (it failed, say): ready for another hold at once.
  const wasDisabled = useRef(disabled);
  useEffect(() => {
    if (wasDisabled.current && !disabled && phaseRef.current === "complete") {
      clearTimeout(resetTimer.current);
      progress.set(0);
      phaseRef.current = "idle";
      setPhase("idle");
    }
    wasDisabled.current = disabled;
  }, [disabled, progress]);
  useEffect(() => () => {
    animation.current?.stop();
    clearTimeout(labelTimer.current);
    clearTimeout(resetTimer.current);
  }, []);

  const updatePhase = (next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
    clearTimeout(labelTimer.current);
    if (next === "holding") labelTimer.current = setTimeout(() => setShowHoldingLabel(true), labelDelayMs);
    else setShowHoldingLabel(false);
  };

  const complete = () => {
    updatePhase("complete");
    completeRef.current();
    if (resetAfter > 0) resetTimer.current = setTimeout(() => {
      progress.set(0);
      updatePhase("idle");
    }, resetAfter);
  };

  const startHold = () => {
    if (phaseRef.current !== "idle" || disabled) return;
    updatePhase("holding");
    animation.current?.stop();
    // Picks up from wherever a previous drain left the fill.
    const remaining = (1 - progress.get()) * holdDuration;
    animation.current = animate(progress, 1, {
      duration: remaining / 1000, ease: "linear",
      onComplete: () => { if (phaseRef.current === "holding") complete(); },
    });
  };

  const endHold = () => {
    if (phaseRef.current !== "holding") return;
    updatePhase("idle");
    animation.current?.stop();
    // A near miss visibly unwinds; a short tap barely moves.
    animation.current = animate(progress, 0, { duration: reduceMotion ? 0 : (progress.get() * drainMs) / 1000, ease: easeOut });
  };

  const label = phase === "holding" && showHoldingLabel ? holdingLabel : phase === "complete" ? completeLabel : children;
  const labelKey = phase === "holding" && !showHoldingLabel ? "idle" : phase;

  return <><button {...props} type="button" disabled={disabled}
    className={cn("hold-button", className)}
    aria-disabled={phase === "complete" || undefined}
    aria-describedby={describedBy ? `${describedBy} ${hintId}` : hintId}
    data-complete={phase === "complete" || undefined} data-holding={phase === "holding" || undefined}
    onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
      onPointerDown?.(event);
      if (event.button !== 0) return;
      // Touch pointers are captured implicitly, which would keep the hold going after the finger slides off.
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      startHold();
    }}
    onPointerUp={(event) => { onPointerUp?.(event); endHold(); }}
    onPointerLeave={(event) => { onPointerLeave?.(event); endHold(); }}
    onPointerCancel={(event) => { onPointerCancel?.(event); endHold(); }}
    onContextMenu={(event) => event.preventDefault()}
    onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
      onKeyDown?.(event);
      if (!holdKeys.has(event.key)) return;
      // Stops Enter from firing click and Space from scrolling.
      event.preventDefault();
      if (!event.repeat) startHold();
    }}
    onKeyUp={(event) => {
      onKeyUp?.(event);
      if (!holdKeys.has(event.key)) return;
      event.preventDefault();
      endHold();
    }}
    onBlur={(event) => { onBlur?.(event); endHold(); }}>
    {/* The fill is the button's ink at low strength, revealed left to right; it hides once the button turns solid. */}
    <m.span aria-hidden="true" className="hold-button-fill" style={{ clipPath }} />
    <span className="hold-button-label" aria-hidden="true">
      <AnimatePresence initial={false} mode="popLayout">
        <m.span key={labelKey} className="hold-button-roll" transition={labelTransition}
          initial={{ opacity: 0, y: 10, filter: "blur(2px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -10, filter: "blur(2px)" }}>
          {labelKey === "complete" ? <DrawnCheck /> : <Icon size={16} aria-hidden="true" />}
          {label}
        </m.span>
      </AnimatePresence>
    </span>
    {/* The idle label names the button for assistive technology unless the caller gives a fuller aria-label. */}
    {props["aria-label"] === undefined && <span className="sr-only">{children}</span>}
  </button>
  {/* Outside the button, so neither joins its accessible name. */}
  <span id={hintId} hidden>Press and hold for {seconds} seconds, or hold Enter or Space, to confirm.</span>
  <span className="sr-only" aria-live="polite">{phase === "complete" ? completeLabel : ""}</span>
  </>;
};
