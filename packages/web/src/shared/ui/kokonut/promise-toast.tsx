/**
 * Promise toast, adapted from Kokonut UI (MIT): https://kokonutui.com/docs/feedback/promise-toast
 * Kept: one toast follows a request from "working" to its outcome (a ring that spins, closes, then draws a check or a
 * bang while the title rolls over), stacked when idle and fanned out on hover or focus, swipe or Escape to dismiss, and
 * a success that leaves after a pause that hovering, focus and a hidden tab hold. Adapted: no retry, undo or counted
 * progress (the console has no such actions); the caller keeps its own promise; one polite status region announces
 * every toast; console tokens and classes in style.css.
 */
import { X } from "lucide-react";
import { AnimatePresence, animate, m, useMotionValue, useTransform } from "motion/react";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Status = "loading" | "success" | "error";
/** A title, or a title and a second line. */
export type ToastLines = string | [string, string];
export type ToastOptions<T> = {
  /** The title while the request runs, such as "Revoking Laptop". */
  loading: string;
  /** A second line while it runs. */
  waiting?: string;
  success: ToastLines | ((value: T) => ToastLines);
  /** `false` when the page reports the failure in place: the toast then leaves without a second error message. */
  error: ToastLines | ((error: unknown) => ToastLines) | false;
};
type ToastState = { id: number; status: Status; title: string; body: string };
type Toasts = {
  /** Shows a toast that follows `work` and returns `work` unchanged, so the caller still handles its result. */
  promise: <T>(work: Promise<T>, options: ToastOptions<T>) => Promise<T>;
};

const easeOut = [0.23, 1, 0.32, 1] as const;
const stackSpring = { type: "spring", stiffness: 380, damping: 34 } as const;
const toastHeight = 64;
const gap = 8;
const visibleCount = 3;
const stayMs = 5000;

const split = (lines: ToastLines): [string, string] => typeof lines === "string" ? [lines, ""] : lines;
const linesFor = <V,>(lines: ToastLines | ((value: V) => ToastLines), value: V) => split(typeof lines === "function" ? lines(value) : lines);

const ToastContext = createContext<Toasts>({ promise: (work) => work });

/** The app's toasts: `const toast = useToast(); await toast.promise(request(...), { loading, success, error })`. */
export const useToast = () => use(ToastContext);

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toasts, setToasts] = useState<ToastState[]>([]);
  const nextId = useRef(1);
  const update = useCallback((id: number, patch: Partial<ToastState>) =>
    setToasts((all) => all.map((toast) => toast.id === id ? { ...toast, ...patch } : toast)), []);
  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((toast) => toast.id !== id)), []);
  const promise = useCallback(<T,>(work: Promise<T>, options: ToastOptions<T>) => {
    const id = nextId.current++;
    setToasts((all) => [...all, { id, status: "loading", title: options.loading, body: options.waiting ?? "" }]);
    work.then((value) => {
      const [title, body] = linesFor(options.success, value);
      update(id, { status: "success", title, body });
    }, (error: unknown) => {
      if (options.error === false) return dismiss(id);
      const [title, body] = linesFor(options.error, error);
      update(id, { status: "error", title, body });
    });
    return work;
  }, [update, dismiss]);
  const value = useMemo(() => ({ promise }), [promise]);
  return <ToastContext value={value}>
    {children}
    <Toaster toasts={toasts} dismiss={dismiss} />
  </ToastContext>;
};

/** Where toasts land: stacked when idle, fanned out while the pointer or focus is on them. */
const Toaster = ({ toasts, dismiss }: { toasts: ToastState[]; dismiss: (id: number) => void }) => {
  const [expanded, setExpanded] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);
  useEffect(() => {
    // Timers stop while the tab is in the background, so nothing is missed.
    const onVisibility = () => setTabHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  useEffect(() => { if (toasts.length === 0) setExpanded(false); }, [toasts.length]);
  // Newest first, so index 0 sits in front.
  const ordered = [...toasts].reverse();
  const shown = Math.min(toasts.length, visibleCount);
  const height = shown === 0 ? 0 : expanded ? shown * (toastHeight + gap) : toastHeight + (shown - 1) * 12;
  return <div className="toaster" role="status" aria-label="Notifications" data-empty={toasts.length === 0 || undefined}
    style={{ blockSize: height }}
    onFocus={() => setExpanded(true)}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false); }}
    onPointerEnter={(event) => { if (event.pointerType === "mouse") setExpanded(true); }}
    onPointerLeave={() => setExpanded(false)}>
    <ol className="toaster-list">
      <AnimatePresence initial={false}>
        {ordered.map((toast, index) => <ToastItem key={toast.id} toast={toast} index={index} expanded={expanded}
          paused={expanded || tabHidden} onDismiss={() => dismiss(toast.id)} />)}
      </AnimatePresence>
    </ol>
  </div>;
};

const ToastItem = ({ toast, index, expanded, paused, onDismiss }: {
  toast: ToastState; index: number; expanded: boolean; paused: boolean; onDismiss: () => void;
}) => {
  const [swiped, setSwiped] = useState(false);
  const life = useMotionValue(1);
  const x = useMotionValue(0);
  // The further it's swiped, the more it fades.
  const fade = useTransform(x, [0, 160], [1, 0]);
  const settled = toast.status === "success";
  const dismissRef = useRef(onDismiss);
  useEffect(() => { dismissRef.current = onDismiss; });

  // A settled toast waits, then leaves. Hovering, focus or hiding the tab pauses it.
  useEffect(() => {
    if (!settled) {
      life.set(1);
      return;
    }
    const controls = animate(life, 0, {
      duration: (life.get() * stayMs) / 1000, ease: "linear", onComplete: () => dismissRef.current(),
    });
    if (paused) controls.pause();
    return () => controls.stop();
  }, [settled, paused, life]);

  const front = index === 0;
  const hidden = index >= visibleCount;
  const y = expanded ? -index * (toastHeight + gap) : -index * 12;
  const scale = expanded ? 1 : 1 - index * 0.05;
  return <m.li className="toast-slot" initial={{ y: toastHeight, opacity: 0, scale: 1 }}
    animate={{ y, scale, opacity: hidden ? 0 : 1 }} transition={stackSpring}
    exit={swiped ? { x: "110%", opacity: 0, transition: { duration: 0.2 } }
      : { y: y + 10, opacity: 0, scale: scale * 0.97, transition: { duration: 0.15, ease: easeOut } }}
    drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0.05, right: 0.9 }}
    onDragEnd={(_, info) => {
      // A quick flick is enough; a slow drag has to go most of the way.
      if (info.offset.x > 100 || info.velocity.x > 400) {
        setSwiped(true);
        onDismiss();
      }
    }}
    onKeyDown={(event) => { if (event.key === "Escape") onDismiss(); }}
    style={{ x, zIndex: 100 - index, pointerEvents: hidden ? "none" : "auto" }}>
    <m.div className="toast" data-status={toast.status} style={{ opacity: fade }}>
      {/* Toasts behind the front one stay quiet until the stack fans out. */}
      <m.div className="toast-content" initial={false} animate={{ opacity: front || expanded ? 1 : 0 }} transition={{ duration: 0.2 }}>
        <StatusIcon status={toast.status} />
        <div className="toast-text">
          <AnimatePresence initial={false} mode="popLayout">
            <m.div key={toast.title} transition={{ duration: 0.22, ease: easeOut }}
              initial={{ opacity: 0, y: 6, filter: "blur(2px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -6, filter: "blur(2px)" }}>
              <p className="toast-title" title={toast.title}>{toast.title}</p>
              {toast.body && <p className="toast-body" title={toast.body}>{toast.body}</p>}
            </m.div>
          </AnimatePresence>
        </div>
        <button type="button" className="toast-dismiss" aria-label="Dismiss notification" onClick={onDismiss}>
          <X size={14} aria-hidden="true" />
        </button>
      </m.div>
    </m.div>
  </m.li>;
};

/** One ring: it spins while working, closes when done, then draws the mark. */
const StatusIcon = ({ status }: { status: Status }) => {
  const working = status === "loading";
  return <span className="toast-icon" data-status={status}>
    <m.svg aria-hidden="true" viewBox="0 0 32 32" fill="none" animate={working ? { rotate: 360 } : { rotate: 0 }}
      transition={working ? { duration: 0.9, ease: "linear", repeat: Number.POSITIVE_INFINITY } : { duration: 0 }}>
      <m.circle cx={16} cy={16} r={13} stroke="currentColor" strokeLinecap="round" strokeWidth={2.5} initial={false}
        animate={{ pathLength: working ? 0.3 : 1 }} style={{ rotate: -90, transformOrigin: "16px 16px" }}
        transition={{ duration: 0.35, ease: easeOut }} />
    </m.svg>
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none">
      <AnimatePresence initial={false}>
        {status === "success" && <m.path key="check" d="M10.5 16.5l3.6 3.5 7.4-7.6" stroke="currentColor" strokeLinecap="round"
          strokeLinejoin="round" strokeWidth={2.5} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.25, delay: 0.2, ease: easeOut }} />}
        {status === "error" && <m.path key="bang" d="M16 10v7.5M16 21.6v.1" stroke="currentColor" strokeLinecap="round"
          strokeWidth={2.5} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.2, delay: 0.2, ease: easeOut }} />}
      </AnimatePresence>
    </svg>
  </span>;
};
