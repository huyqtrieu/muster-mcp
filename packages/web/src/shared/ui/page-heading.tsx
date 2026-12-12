import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export const PageHeading = ({ title, action }: { title: string; action?: ReactNode }) => (
  <header className="page-heading">
    <h1>{title}</h1>
    {action}
  </header>
);

export const DetailHeading = ({ title, label, icon: Icon, identity, badges, children, compact }: {
  title: string; label: string; icon: LucideIcon; identity?: string; badges?: ReactNode; children?: ReactNode; compact?: boolean;
}) => (
  <header className={compact ? "detail-heading configuration-heading" : "panel detail-heading"}>
    <div className="detail-heading-main">
      <span className="detail-icon"><Icon size={20} aria-hidden="true" /></span>
      <div className="detail-title">
        <p className="eyebrow">{label}</p>
        <h1>{title}</h1>
        {identity && <code className="configuration-identity">{identity}</code>}
        {badges && <div className="actions detail-badges">{badges}</div>}
      </div>
    </div>
    {children}
  </header>
);

export const JumpLink = ({ target, children, className = "detail-link" }: {
  target: string; children: ReactNode; className?: string;
}) => (
  <a className={className} href={`#${target}`} onClick={(event) => {
    event.preventDefault();
    const anchor = document.getElementById(target);
    anchor?.focus({ preventScroll: true });
    anchor?.scrollIntoView({ block: "start" });
  }}>{children}</a>
);
