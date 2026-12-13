/**
 * Save status, adapted from Kokonut UI (MIT): https://kokonutui.com/docs/feedback/save-status
 * Kept: one pill whose width glides as its words change, moving Editing → Saving → Saved; the new word rolls in while
 * the old one rolls out; Saved draws its check, then settles into a quiet "Saved just now" that ages. Adapted: the
 * editors save only when asked (no autosave, so no offline queue or syncing), and a pause after editing reads
 * "Unsaved changes"; neutral console tones (status colours are for review state), the 8px control radius, classes in
 * style.css. The pill is a polite status region, so each word is announced.
 */
import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "../primitives.tsx";

export type SaveState = { kind: "idle" | "editing" | "unsaved" | "saving" } | { kind: "saved"; at: number; fresh: boolean };

const easeOut = [0.23, 1, 0.32, 1] as const;
/** How long after the last edit the pill reads "Editing" before "Unsaved changes". */
const editingMs = 900;
/** How long a new save shows its drawn check before it settles. */
const freshMs = 1600;

/**
 * Where an editor stands against its saved draft. `edits` is anything that changes identity on each edit (the item or
 * its source); `saved` starts the pill at Saved, for an editor that remounted on the draft it just saved.
 */
export const useSaveStatus = ({ dirty, saving, edits, saved = false }: {
  dirty: boolean; saving: boolean; edits: unknown; saved?: boolean;
}): SaveState => {
  const [editing, setEditing] = useState(false);
  const [savedAt, setSavedAt] = useState(() => saved ? Date.now() : null);
  const [fresh, setFresh] = useState(saved);
  const lastEdit = useRef(edits);
  useEffect(() => {
    if (Object.is(lastEdit.current, edits)) return;
    lastEdit.current = edits;
    setEditing(true);
    const timer = window.setTimeout(() => setEditing(false), editingMs);
    return () => window.clearTimeout(timer);
  }, [edits]);
  // A save that ends with nothing left unsaved is a new Saved; one that fails leaves the edits unsaved.
  const wasSaving = useRef(saving);
  useEffect(() => {
    if (wasSaving.current && !saving && !dirty) {
      setSavedAt(Date.now());
      setFresh(true);
      setEditing(false);
    }
    wasSaving.current = saving;
  }, [saving, dirty]);
  useEffect(() => {
    if (!fresh) return;
    const timer = window.setTimeout(() => setFresh(false), freshMs);
    return () => window.clearTimeout(timer);
  }, [fresh, savedAt]);
  if (saving) return { kind: "saving" };
  if (dirty) return { kind: editing ? "editing" : "unsaved" };
  return savedAt === null ? { kind: "idle" } : { kind: "saved", at: savedAt, fresh };
};

const ago = (at: number, now: number) => {
  const minutes = Math.floor(Math.max(0, now - at) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `at ${new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
};

/** The settled Saved label ages while it shows. */
const useNow = (ticking: boolean) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [ticking]);
  return now;
};

const Spinner = () => <svg aria-hidden="true" className="save-status-spinner" fill="none" viewBox="0 0 14 14">
  <circle cx={7} cy={7} opacity={0.25} r={5.5} stroke="currentColor" strokeWidth={2} />
  <path d="M7 1.5a5.5 5.5 0 0 1 5.5 5.5" stroke="currentColor" strokeLinecap="round" strokeWidth={2} />
</svg>;

const Check = ({ draw }: { draw: boolean }) => <svg aria-hidden="true" className="save-status-check" fill="none" viewBox="0 0 14 14">
  <m.path d="M2.8 7.3l2.7 2.6 5.7-5.8" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
    initial={draw ? { pathLength: 0 } : false} animate={{ pathLength: 1 }} transition={{ duration: 0.25, delay: 0.1, ease: easeOut }} />
</svg>;

const Dot = ({ hollow }: { hollow?: boolean }) => <svg aria-hidden="true" className="save-status-dot" viewBox="0 0 8 8">
  <circle cx={4} cy={4} r={hollow ? 2.75 : 3} fill={hollow ? "none" : "currentColor"} stroke="currentColor" strokeWidth={hollow ? 1.5 : 0} />
</svg>;

const look = (state: SaveState, now: number) => {
  switch (state.kind) {
    case "editing": return { key: "editing", icon: <Dot />, label: "Editing" };
    case "unsaved": return { key: "unsaved", icon: <Dot hollow />, label: "Unsaved changes" };
    case "saving": return { key: "saving", icon: <Spinner />, label: "Saving" };
    case "saved": return state.fresh ? { key: "fresh", icon: <Check draw />, label: "Saved" }
      : { key: "saved", icon: <Check draw={false} />, label: `Saved ${ago(state.at, now)}` };
    default: return null;
  }
};

/** One pill for the editor's save state; empty (and hidden) while nothing has changed or been saved here. */
export const SaveStatus = ({ state, className }: { state: SaveState; className?: string }) => {
  const now = useNow(state.kind === "saved" && !state.fresh);
  const shown = look(state, now);
  return <m.span role="status" className={cn("save-status", className)} data-state={state.kind} layout
    transition={{ type: "spring", stiffness: 500, damping: 40 }} style={{ borderRadius: 8 }}>
    <AnimatePresence initial={false} mode="popLayout">
      {shown && <m.span key={shown.key} className="save-status-label" layout="position"
        initial={{ opacity: 0, y: 8, filter: "blur(2px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        exit={{ opacity: 0, y: -8, filter: "blur(2px)" }} transition={{ duration: 0.2, ease: easeOut }}>
        {shown.icon}{shown.label}
      </m.span>}
    </AnimatePresence>
  </m.span>;
};
