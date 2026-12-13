/**
 * Empty state, adapted from Kokonut UI (MIT): https://kokonutui.com/docs/feedback/empty-state
 * Kept: the fanned drawing of blank cards that lifts and spreads while the call to action is hovered or focused, and the
 * staggered reveal of the copy. Adapted: no sample data or fake rows; the action is whatever real link or button the page
 * passes in; the gradient tile became the console's tonal icon square; tokens and classes live in style.css.
 */
import { FileText, type LucideIcon } from "lucide-react";
import { m } from "motion/react";
import { useState, type ReactNode } from "react";
import { cn } from "../primitives.tsx";

const easeOut = [0.23, 1, 0.32, 1] as const;
const morph = { type: "spring", stiffness: 380, damping: 34 } as const;
const reveal = {
  hidden: { opacity: 0, y: 6, filter: "blur(2px)" },
  shown: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.3, ease: easeOut } },
};

/** Two blank cards fanned behind the one the action would make. */
const Drawing = ({ icon: Icon, primed }: { icon: LucideIcon; primed: boolean }) => {
  const spread = primed ? 1.35 : 1;
  return <div className="empty-drawing" aria-hidden="true">
    {[-1, 1].map((side) => <m.span key={side} className="empty-drawing-card" initial={{ rotate: 0, x: 0, y: 0 }}
      animate={{ rotate: side * 7.5 * spread, x: side * 22 * spread, y: 6 }} transition={morph} />)}
    <m.span className="empty-drawing-front" animate={{ y: primed ? -5 : 0 }} transition={morph}>
      <span className="catalog-icon"><Icon size={16} /></span>
      <span className="empty-drawing-lines"><span /><span /></span>
    </m.span>
  </div>;
};

/**
 * An empty list: a short title, an optional line of context and an optional real action (a link or a button). The
 * drawing reacts while the action is hovered or focused, so the action reads as what fills the space.
 */
export const EmptyState = ({ icon = FileText, title, description, action, framed = true, className }: {
  icon?: LucideIcon; title: ReactNode; description?: ReactNode; action?: ReactNode;
  /** false inside a panel that already frames it, so it doesn't nest a second panel. */
  framed?: boolean;
  className?: string;
}) => {
  const [primed, setPrimed] = useState(false);
  return <div className={cn(framed && "panel", "empty empty-state", className)} data-framed={framed || undefined}>
    <Drawing icon={icon} primed={primed} />
    <m.div className="empty-state-copy" initial="hidden" animate="shown" transition={{ staggerChildren: 0.05, delayChildren: 0.1 }}>
      <m.p className="empty-state-title" variants={reveal}>{title}</m.p>
      {description && <m.p className="empty-state-description" variants={reveal}>{description}</m.p>}
      {action && <m.div className="empty-state-actions" variants={reveal}
        onFocus={() => setPrimed(true)} onBlur={() => setPrimed(false)}
        onPointerEnter={(event) => { if (event.pointerType === "mouse") setPrimed(true); }}
        onPointerLeave={() => setPrimed(false)}>{action}</m.div>}
    </m.div>
  </div>;
};
