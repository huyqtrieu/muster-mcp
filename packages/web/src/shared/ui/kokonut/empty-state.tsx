import type { ReactNode } from "react";
import { cn } from "../primitives.tsx";

/**
 * An empty list: a title in the UI's own noun (a sentence, ending in a period), an optional line of context and at most one action that names what it does.
 * Plain on purpose: no drawing, no tint and no motion. `framed` is false inside a panel that already frames it.
 */
export const EmptyState = ({ title, description, action, framed = true, className }: {
  title: ReactNode; description?: ReactNode; action?: ReactNode;
  framed?: boolean;
  className?: string;
}) => (
  <div className={cn(framed && "panel", "empty empty-state", className)} data-framed={framed || undefined}>
    <p className="empty-state-title">{title}</p>
    {description && <p className="empty-state-description">{description}</p>}
    {action && <div className="empty-state-actions">{action}</div>}
  </div>
);
