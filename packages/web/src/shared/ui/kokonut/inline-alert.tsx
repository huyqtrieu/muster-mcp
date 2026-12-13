/**
 * Inline alert, adapted from Kokonut UI (MIT): https://kokonutui.com/docs/feedback/inline-alert
 * Kept: one block whose tone says where things stand, a round icon that swaps with a small blur as the state changes,
 * a title that rolls over, the list of failed checks that folds away, a re-run action, and the new tone wiping in
 * across the old one from the start edge as things pass. Adapted: the caller owns the checks and the re-run (no
 * simulated retries, deploy step or dismiss); console notice tones (Rejected Red for errors, Draft Amber for warnings,
 * the Review Ink tint once everything passes); 12px panel radius; classes in style.css.
 */
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "../primitives.tsx";

export type AlertTone = "error" | "warning" | "ok";
const easeOut = [0.23, 1, 0.32, 1] as const;
const roll = { initial: { opacity: 0, y: 4, filter: "blur(2px)" }, animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  exit: { opacity: 0, y: -4, filter: "blur(2px)" }, transition: { duration: 0.2, ease: easeOut } };

/** A failed check's mark: a tinted disc with a cross for an error, or a bang for a warning. */
export const CheckGlyph = ({ severity }: { severity: "error" | "warning" }) =>
  <svg aria-hidden="true" className="inline-alert-glyph" data-severity={severity} fill="none" viewBox="0 0 16 16">
    <circle cx={8} cy={8} fill="currentColor" opacity={0.15} r={8} />
    {severity === "error"
      ? <path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" stroke="currentColor" strokeLinecap="round" strokeWidth={1.8} />
      : <path d="M8 4.6v4.2M8 11.3v.1" stroke="currentColor" strokeLinecap="round" strokeWidth={1.8} />}
  </svg>;

const ToneIcon = ({ tone, busy }: { tone: AlertTone; busy: boolean }) => busy
  ? <svg aria-hidden="true" className="inline-alert-spinner" fill="none" viewBox="0 0 16 16">
    <circle cx={8} cy={8} opacity={0.3} r={5.5} stroke="currentColor" strokeWidth={2} />
    <path d="M8 2.5a5.5 5.5 0 0 1 5.5 5.5" stroke="currentColor" strokeLinecap="round" strokeWidth={2} />
  </svg>
  : tone === "ok"
    ? <svg aria-hidden="true" fill="none" viewBox="0 0 16 16"><m.path d="M4.5 8.3l2.3 2.2 4.7-4.8" stroke="currentColor"
      strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }}
      transition={{ duration: 0.25, delay: 0.05, ease: easeOut }} /></svg>
    : <svg aria-hidden="true" fill="none" viewBox="0 0 16 16">
      <path d={tone === "error" ? "M8 4.5v4.5M8 11.4v.1" : "M8 4.5v4.5M8 11.4v.1"} stroke="currentColor" strokeLinecap="round" strokeWidth={2} />
    </svg>;

/**
 * The alert: a region (pass its name through aria-labelledby or aria-label) holding the heading, a line that says
 * where things stand, the actions and the findings. `busy` shows that the checks are running again.
 */
export const InlineAlert = ({ tone, busy = false, heading, status, actions, children, className, ...props }:
  Omit<ComponentProps<"section">, "children"> & {
    tone: AlertTone; busy?: boolean; heading: ReactNode;
    /** One line that rolls over when it changes, such as "Saving is blocked until these are fixed." */
    status: string;
    actions?: ReactNode; children?: ReactNode;
  }) => {
  const still = useReducedMotion();
  // The tone underneath stays painted while the new one wipes in over it.
  const [washes, setWashes] = useState<{ tone: AlertTone; id: number }[]>([{ tone, id: 0 }]);
  const next = useRef(1);
  if (washes.at(-1)?.tone !== tone) setWashes([...washes.slice(-1), { tone, id: next.current++ }]);
  return <section {...props} className={cn("inline-alert", className)} data-tone={tone} aria-busy={busy || undefined}>
    {washes.map((wash, index) => <m.span key={wash.id} aria-hidden="true" className="inline-alert-wash" data-tone={wash.tone}
      initial={index === 0 || still ? false : { clipPath: "inset(0% 100% 0% 0%)" }} animate={{ clipPath: "inset(0% 0% 0% 0%)" }}
      transition={{ duration: 0.6, ease: easeOut }} />)}
    <div className="inline-alert-inner">
      <span className="inline-alert-icon" data-tone={tone} data-busy={busy || undefined}>
        <AnimatePresence initial={false} mode="popLayout">
          <m.span key={busy ? "busy" : tone} className="inline-alert-icon-mark" initial={{ opacity: 0, scale: 0.8, filter: "blur(2px)" }}
            animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} exit={{ opacity: 0, scale: 0.8, filter: "blur(2px)" }}
            transition={{ duration: 0.2, ease: easeOut }}>
            <ToneIcon tone={tone} busy={busy} />
          </m.span>
        </AnimatePresence>
      </span>
      <div className="inline-alert-body">
        <div className="inline-alert-head">{heading}</div>
        <div className="inline-alert-status" aria-live="polite">
          <AnimatePresence initial={false} mode="popLayout">
            <m.p key={status} {...roll}>{status}</m.p>
          </AnimatePresence>
        </div>
        {children}
        {actions && <div className="inline-alert-actions">{actions}</div>}
      </div>
    </div>
  </section>;
};

/** The findings, folded open or shut with a height spring. */
export const AlertList = ({ open, children, className, id }: { open: boolean; children: ReactNode; className?: string; id?: string }) =>
  <AnimatePresence initial={false}>
    {open && <m.div key="list" id={id} className="inline-alert-list" initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1, transition: { height: { duration: 0.3, ease: easeOut }, opacity: { duration: 0.2, delay: 0.08 } } }}
      exit={{ height: 0, opacity: 0, transition: { height: { duration: 0.25, ease: easeOut }, opacity: { duration: 0.12 } } }}>
      <div className={className}>{children}</div>
    </m.div>}
  </AnimatePresence>;
