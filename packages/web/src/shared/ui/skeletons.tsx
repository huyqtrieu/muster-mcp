import { Skeleton } from "./primitives.tsx";

/**
 * Page skeletons: the shape of a detail page while its one request loads, laid out with the page's own classes so the
 * content lands where its shape was. The shapes are hidden from assistive tech; a status line says what is loading.
 */

const LoadingStatus = ({ what }: { what: string }) => <p className="sr-only" role="status">{`Loading ${what}…`}</p>;

/** One bar in the line box of the text it stands in for. */
const Line = ({ size }: { size: string }) => <span className="skeleton-line"><Skeleton style={{ inlineSize: size }} /></span>;

/** A field: its label line over a control. */
const FieldSkeleton = () => <div className="field"><Line size="6rem" /><Skeleton className="skeleton-control" /></div>;

/** A detail heading: the icon tile, a title line at the title size and the key or meta line under it. */
const HeadingSkeleton = ({ meta }: { meta: string }) => (
  <div className="detail-heading">
    <Skeleton className="skeleton-icon" />
    <div className="detail-title">
      <div className="detail-title-row"><span className="skeleton-line skeleton-title"><Skeleton /></span></div>
      <div className="detail-meta"><Line size={meta} /></div>
    </div>
  </div>
);

/** An item: heading, the two state cells, then the editor with its mode tabs and fields. */
export const ItemSkeleton = () => <>
  <LoadingStatus what="item" />
  <div className="page-skeleton" data-skeleton="item" aria-hidden="true">
    <HeadingSkeleton meta="12rem" />
    <div className="item-layout">
      <div className="item-status state-strip">
        <div className="state-cell skeleton-cell" />
        <div className="state-cell skeleton-cell" />
      </div>
      <div className="item-main">
        <div className="panel flow">
          {/* The version history switch ends the tab row, as it does in the editor. */}
          <div className="skeleton-tab-row">
            <Skeleton className="skeleton-tray rounded-(--radius-soft)" />
            <span className="skeleton-line"><Skeleton style={{ inlineSize: "8rem" }} /></span>
          </div>
          <FieldSkeleton />
          <FieldSkeleton />
          <FieldSkeleton />
        </div>
      </div>
    </div>
  </div>
</>;

/** A Change: heading, then the diff beside the review (stacked on narrow screens, as the page is). */
export const ChangeSkeleton = () => <>
  <LoadingStatus what="change" />
  <div className="detail-content change-page" data-skeleton="change" aria-hidden="true">
    <HeadingSkeleton meta="9rem" />
    <div className="change-layout">
      <div className="change-main">
        <div className="panel flow skeleton-diff"><Line size="12rem" /><Line size="70%" /><Line size="55%" /></div>
      </div>
      <div className="panel flow change-review skeleton-review"><Line size="5rem" /><Line size="10rem" /><Line size="8rem" /></div>
    </div>
  </div>
</>;

/** A workflow: heading, the action bar, then the canvas well at the editor's canvas height. */
export const WorkflowSkeleton = () => <>
  <LoadingStatus what="workflow" />
  <div className="workflow-editor" data-skeleton="workflow" aria-hidden="true">
    <HeadingSkeleton meta="12rem" />
    <div className="workflow-actions skeleton-toolbar">
      <Skeleton className="skeleton-control" style={{ inlineSize: "8rem" }} />
      <Skeleton className="skeleton-control" style={{ inlineSize: "7rem" }} />
    </div>
    <div className="workflow-workbench"><div className="workflow-canvas" /></div>
  </div>
</>;

/** A saved version: its facts line, then the record. The page heading is already in place above it. */
export const VersionSkeleton = () => <>
  <LoadingStatus what="version" />
  <div className="panel version-card flow" data-skeleton="version" aria-hidden="true">
    <Line size="20rem" />
    <Line size="60%" />
    <Line size="80%" />
    <Line size="45%" />
  </div>
</>;
