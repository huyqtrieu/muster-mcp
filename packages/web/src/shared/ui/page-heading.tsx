import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export const PageHeading = ({ title, action }: { title: string; action?: ReactNode }) => (
  <header className="page-heading">
    <h1>{title}</h1>
    {action}
  </header>
);

/**
 * One heading pattern for every detail view: an icon, then the title with its badges (led by the kind) on one line,
 * then one meta line that starts with the literal identity. Anything else the view needs sits in `children` below.
 */
export const DetailHeading = ({ title, label, icon: Icon, identity, badges, meta, children }: {
  title: string; label?: string; icon: LucideIcon; identity?: string; badges?: ReactNode; meta?: ReactNode;
  children?: ReactNode;
}) => (
  <header className="detail-heading">
    <span className="detail-icon" title={label}><Icon size={18} aria-hidden="true" /></span>
    <div className="detail-title">
      <div className="detail-title-row">
        <h1>{title}</h1>
        {(label || badges) && <div className="detail-badges">
          {label && <span className="kind-badge">{label}</span>}
          {badges}
        </div>}
      </div>
      {(identity || meta) && <div className="detail-meta">
        {identity && <code className="detail-identity">{identity}</code>}
        {meta}
      </div>}
    </div>
    {children && <div className="detail-heading-extra">{children}</div>}
  </header>
);

export const JumpLink = ({ target, children, className = "detail-link" }: {
  target: string; children: ReactNode; className?: string;
}) => (
  <a className={className} href={`#${target}`} onClick={(event) => {
    event.preventDefault();
    const anchor = document.getElementById(target);
    anchor?.focus({ preventScroll: true });
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    anchor?.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
  }}>{children}</a>
);
