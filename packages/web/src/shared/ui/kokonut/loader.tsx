/**
 * Loader, adapted from Kokonut UI (MIT): https://kokonutui.com/docs/feedback/loader
 * Kept: rings tinted with currentColor that turn at different speeds. Adapted: the quiet variant only (two thin rings in
 * the muted tone and a one-line label), console tokens in style.css, and no spinning under reduced motion.
 */
import type { CSSProperties } from "react";
import { cn } from "../primitives.tsx";

const ringMask = (stops: string) => `radial-gradient(circle at 50% 50%, ${stops})`;

// Two of Kokonut's four rings: the quiet loader is a hint that work is under way, not a centrepiece.
const rings: { id: string; style: CSSProperties }[] = [
  {
    id: "primary",
    style: {
      background: "conic-gradient(from 0deg, transparent 0deg, currentColor 120deg, color-mix(in srgb, currentColor 50%, transparent) 240deg, transparent 360deg)",
      mask: ringMask("transparent 52%, black 56%, black 66%, transparent 70%"),
      animationDuration: "1.2s",
    },
  },
  {
    id: "counter",
    style: {
      background: "conic-gradient(from 180deg, transparent 0deg, color-mix(in srgb, currentColor 60%, transparent) 45deg, transparent 90deg)",
      mask: ringMask("transparent 80%, black 84%, black 90%, transparent 94%"),
      opacity: 0.6,
      animationDuration: "4s",
      animationDirection: "reverse",
    },
  },
];

/** A quiet, announced loading state: two turning rings and the label, e.g. "Loading changes…". */
export const Loader = ({ label, className }: { label: string; className?: string }) => (
  <div className={cn("loader", className)} role="status">
    <span className="loader-rings" aria-hidden="true">
      {rings.map((ring) => <span key={ring.id} className="loader-ring" style={ring.style} />)}
    </span>
    <span className="loader-label">{label}</span>
  </div>
);
