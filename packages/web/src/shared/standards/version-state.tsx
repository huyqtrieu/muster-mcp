import type { ReactNode } from "react";
import { visibleText } from "../text.ts";
import { Badge } from "../ui/primitives.tsx";
import { versionCopy as copy } from "./version-copy.ts";

/**
 * The two version slots every list and header shows, in the signature order: the approved version (or "Not approved"),
 * then the draft when there is one. The draft slot stays in place when empty, so columns of these line up.
 */
export const VersionState = ({ approvedVersion, draftVersion, inReview = false }: {
  approvedVersion?: number; draftVersion?: number; inReview?: boolean;
}) => (
  <>
    <span className="version-slot" data-side="approved">
      {approvedVersion ? <Badge variant="success">{copy.approvedBadge(approvedVersion)}</Badge>
        : <Badge variant="secondary">{copy.notApproved}</Badge>}
    </span>
    <span className="version-slot" data-side="proposed">
      {!!draftVersion && <Badge variant="warning">{copy.draftBadge(draftVersion, inReview)}</Badge>}
    </span>
  </>
);

/** A success pill the colour of its own sage cell would vanish, so on that cell it sits on the surface with a sage edge. */
const onApprovedCell = "bg-surface border-success-border";

/** The switch that shows an item's version history in place of its editor (or source) and back; it sits with what it swaps. */
export const HistorySwitch = ({ count, open, onToggle, controls }: { count: number; open: boolean; onToggle: () => void; controls?: string }) =>
  <button type="button" className="detail-link history-switch" aria-expanded={open} aria-controls={controls} onClick={onToggle}>
    {copy.history(count)}
  </button>;

/**
 * What agents receive today beside what is proposed. The tint tells the side; the heading and badge tell the state.
 * The plum cell also carries what the draft changes, a note about saving, and the actions that act on the draft.
 */
export const StateStrip = ({ approved, proposed, changedFields, note, actions, live = false }: {
  approved?: { version: number; href?: string; summary?: ReactNode };
  proposed?: { version: number; inReview?: boolean; changeHref?: string };
  /** Fields the draft, with any unsaved edits, changes from the approved version. */
  changedFields?: string[];
  note?: ReactNode;
  actions?: ReactNode;
  /** Announce the two states as they change (an approval, a review found); the notes and field list stay quiet as you type. */
  live?: boolean;
}) => (
  <div className="state-strip">
    <section className="state-cell" data-side="approved">
      <h3>{copy.approvedHeading}</h3>
      {approved ? <>
        <p role={live ? "status" : undefined}><Badge variant="success" className={onApprovedCell}>{copy.approvedBadge(approved.version)}</Badge></p>
        {approved.summary && <p className="state-detail">{approved.summary}</p>}
        {approved.href && <a className="detail-link" href={approved.href}>{copy.viewApproved}</a>}
      </> : <>
        <p role={live ? "status" : undefined}><Badge variant="secondary">{copy.notApproved}</Badge></p>
        <p className="state-detail">{copy.notApprovedNote}</p>
      </>}
    </section>
    <section className="state-cell" data-side="proposed">
      <h3>{copy.proposedHeading}</h3>
      {proposed ? <p role={live ? "status" : undefined}><Badge variant="warning">{copy.draftBadge(proposed.version, proposed.inReview)}</Badge></p>
        : <p className="state-detail" role={live ? "status" : undefined}>{copy.noDraft}</p>}
      {!!changedFields?.length && <p className="state-detail">
        {copy.changes}: {changedFields.map((field) => visibleText(field)).join(", ")}
      </p>}
      {note && <p className="state-detail">{note}</p>}
      {(proposed?.changeHref || actions) && <div className="state-actions">
        {proposed?.changeHref && <a className="detail-link" href={proposed.changeHref}>{copy.openChange}</a>}
        {actions}
      </div>}
    </section>
  </div>
);
