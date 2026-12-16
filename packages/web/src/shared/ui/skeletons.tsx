import { useRef, type CSSProperties, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useWindowFill } from "../hooks/use-window-fill.ts";
import { cn, Skeleton } from "./primitives.tsx";

/**
 * Page skeletons: the shape of a page or section while its request loads, laid out with the page's own classes so the
 * content lands where its shape was. The shapes are hidden from assistive tech; a status line says what is loading, and
 * the region that holds them is marked busy. Under reduced motion the shapes hold still.
 */

export const LoadingStatus = ({ what }: { what: string }) => <p className="sr-only" role="status">{`Loading ${what}…`}</p>;

/**
 * A busy region around a section's shapes. It takes no box of its own (display: contents), so the shapes sit in the
 * parent's grid exactly where the content will.
 */
export const SkeletonRegion = ({ name, what, children }: { name: string; what: string; children: ReactNode }) => (
  <div className="skeleton-region" data-skeleton={name} aria-busy="true">
    <LoadingStatus what={what} />
    {children}
  </div>
);

type LineTag = "span" | "small" | "strong" | "p" | "code";

/** One bar in the line box of the text it stands in for; without a size it takes its line's width. */
export const Line = ({ size, as: Tag = "span", className }: { size?: string; as?: LineTag; className?: string }) => (
  <Tag className={cn("skeleton-line", className)} aria-hidden="true"><Skeleton style={size ? { inlineSize: size } : undefined} /></Tag>
);

/** A field: its label line over a control (a textarea of `rows` lines when given), and its hint line under it. */
export const FieldSkeleton = ({ label = "6rem", hint, rows }: { label?: string; hint?: string; rows?: number }) => (
  <div className="field">
    <Line size={label} />
    <Skeleton className="skeleton-control" data-rows={rows}
      style={rows ? { "--skeleton-rows": rows } as CSSProperties : undefined} />
    {hint && <Line as="small" size={hint} />}
  </div>
);

/** A button's shape at the control height. */
export const ButtonSkeleton = ({ size }: { size: string }) => <Skeleton className="skeleton-control" style={{ inlineSize: size }} aria-hidden="true" />;

/** A segmented row (kinds, statuses, stacks): the tray at its height and `size` wide, with a bar where the segments go. */
export const TraySkeleton = ({ size }: { size: string }) => (
  <span className="kind-tray skeleton-segments" style={{ inlineSize: size }} aria-hidden="true"><Skeleton /></span>
);

/** A detail heading: the icon tile, a title line at the title size and the key or meta line under it. */
export const HeadingSkeleton = ({ meta }: { meta: string }) => (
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
  <div className="page-skeleton" data-skeleton="item" aria-hidden="true" aria-busy="true">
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
  <div className="detail-content change-page" data-skeleton="change" aria-hidden="true" aria-busy="true">
    <HeadingSkeleton meta="9rem" />
    <div className="change-layout">
      <div className="change-main">
        <div className="panel flow skeleton-diff"><Line size="12rem" /><Line size="70%" /><Line size="55%" /></div>
      </div>
      <div className="panel flow change-review skeleton-review"><Line size="5rem" /><Line size="10rem" /><Line size="8rem" /></div>
    </div>
  </div>
</>;

/** A workflow: heading, the action bar, then the canvas well, which runs to the window's bottom as the editor's does. */
export const WorkflowSkeleton = () => {
  const editor = useRef<HTMLDivElement>(null);
  useWindowFill(editor, ".workflow-canvas");
  return <>
    <LoadingStatus what="workflow" />
    <div ref={editor} className="workflow-editor" data-skeleton="workflow" aria-hidden="true" aria-busy="true">
      <HeadingSkeleton meta="12rem" />
      <div className="workflow-actions skeleton-toolbar">
        <Skeleton className="skeleton-control" style={{ inlineSize: "8rem" }} />
        <Skeleton className="skeleton-control" style={{ inlineSize: "7rem" }} />
      </div>
      <div className="workflow-workbench"><div className="workflow-canvas" /></div>
    </div>
  </>;
};

/** A saved version: its facts line, then the record. The page heading is already in place above it. */
export const VersionSkeleton = () => <>
  <LoadingStatus what="version" />
  <div className="panel version-card flow" data-skeleton="version" aria-hidden="true" aria-busy="true">
    <Line size="20rem" />
    <Line size="60%" />
    <Line size="80%" />
    <Line size="45%" />
  </div>
</>;

/** The Changes table's own shape while the first page loads: its header, then six rows at the row height. */
export const ChangesTableSkeleton = ({ queue, statusColumn }: { queue: boolean; statusColumn: boolean }) => <>
  <LoadingStatus what="changes" />
  <div className="panel table-scroll changes-skeleton" aria-hidden="true" aria-busy="true">
    <table className="data-table changes-table">
      <thead><tr>
        <th scope="col">Change</th>{statusColumn && <th scope="col" className="change-status">Status</th>}
        <th scope="col" className="change-wide-meta change-author">Submitted by</th>
        <th scope="col" className="change-wide-meta change-date">{queue ? "Submitted, oldest first" : "Submitted"}</th>
      </tr></thead>
      <tbody>{[0, 1, 2, 3, 4, 5].map((row) => <tr key={row}>
        <th scope="row"><Line size={row % 2 ? "min(12rem, 100%)" : "min(16rem, 100%)"} /></th>
        {statusColumn && <td className="change-status"><Skeleton className="skeleton-badge" /></td>}
        <td className="change-wide-meta change-author"><Line size="9rem" /></td>
        <td className="change-wide-meta change-date"><Line size="3rem" /></td>
      </tr>)}</tbody>
    </table>
  </div>
</>;

/** Members: the table's header, then three rows of email, role select, access badge and action. */
export const MembersSkeleton = () => (
  <SkeletonRegion name="members" what="members">
    <div className="panel table-scroll" aria-hidden="true">
      <table className="data-table members-table">
        <thead><tr>
          <th scope="col">Member</th><th scope="col">Role</th><th scope="col">Access</th><th scope="col">Actions</th>
        </tr></thead>
        <tbody>{["13rem", "10rem", "11.5rem"].map((email) => <tr key={email}>
          <th scope="row"><Line size={email} /></th>
          <td><Skeleton className="skeleton-control members-skeleton-role" /></td>
          <td><Skeleton className="skeleton-badge" /></td>
          <td><Skeleton className="skeleton-control members-skeleton-action" /></td>
        </tr>)}</tbody>
      </table>
    </div>
  </SkeletonRegion>
);

/**
 * Preview a Brief: the assignment form's fields, then the results panel with its title, tray, a group and six Rules, in
 * the page's own layout (the form beside the results on wide screens).
 */
export const PreviewSkeleton = () => (
  <SkeletonRegion name="preview" what="approved standards">
    <div className="preview-layout">
      <div className="panel preview-form" aria-hidden="true">
        <div className="configuration-grid">
          <FieldSkeleton label="2.5rem" hint="9rem" />
          <FieldSkeleton label="3.5rem" hint="7rem" />
        </div>
        <FieldSkeleton label="4rem" hint="16rem" />
        <FieldSkeleton label="2.5rem" rows={2} hint="18rem" />
      </div>
      <div className="preview-results">
        <div className="panel flow" aria-hidden="true">
          <Line as="strong" size="20rem" className="skeleton-section" />
          <TraySkeleton size="7rem" />
          <div className="preview-group">
            <Line as="p" size="5rem" className="preview-group-heading" />
            <ul className="preview-rules">{["62%", "48%", "70%", "54%", "40%", "58%"].map((width) => <li key={width}>
              <Line as="p" size={width} className="preview-rule-summary" />
              <Line as="code" size="11rem" />
            </li>)}</ul>
          </div>
        </div>
      </div>
    </div>
  </SkeletonRegion>
);

/** Submit drafts: the list's legend and Select all, six draft rows, then the submit bar. */
export const SubmitDraftsSkeleton = () => (
  <SkeletonRegion name="submit-drafts" what="your drafts">
    <div className="panel flow submit-drafts" aria-hidden="true">
      <div className="submit-drafts-list">
        <p className="submit-drafts-legend">Your drafts newer than approved</p>
        <span className="checkbox"><span className="skeleton-checkbox" /><span>Select all</span></span>
        <ul>{["14rem", "11rem", "16rem", "12rem", "15rem", "10rem"].map((width, row) => <li key={width}>
          <span className="checkbox"><span className="skeleton-checkbox" /><Line size={width} /></span>
          <Line size="12rem" />
          {row % 3 === 0 ? <Skeleton className="skeleton-badge" /> : <Line size="7rem" />}
          <Line size="5.5rem" />
        </li>)}</ul>
      </div>
      <div className="submit-bar">
        <Line size="5rem" className="submit-count" />
        <FieldSkeleton label="6rem" hint="14rem" />
        <Skeleton className="skeleton-control skeleton-submit" />
      </div>
    </div>
  </SkeletonRegion>
);

/** The name step of a new workflow: its source line, the Name field, the ID line and Open in editor. */
export const WorkflowNameSkeleton = ({ what }: { what: string }) => (
  <SkeletonRegion name="workflow-name" what={what}>
    <div className="panel flow workflow-name-step" aria-hidden="true">
      <h2>Name your workflow</h2>
      {/* A copy's source line is long enough to put its button on a line of its own, as the real one does. */}
      <div className="workflow-name-source"><Line as="p" size="26rem" /><ButtonSkeleton size="13rem" /></div>
      <div className="flow">
        <FieldSkeleton label="5rem" />
        <p className="workflow-name-id"><Line size="15rem" /><ButtonSkeleton size="4.5rem" /></p>
        <Line as="p" size="15rem" />
        <div className="actions"><ButtonSkeleton size="8.5rem" /></div>
      </div>
    </div>
  </SkeletonRegion>
);

/** The Group | Labels table: one row per group, its name in place, with a few label shapes. */
export const ClassificationTableSkeleton = ({ groups }: { groups: readonly string[] }) => (
  <SkeletonRegion name="classification" what="labels">
    <table className="data-table classification-table" aria-hidden="true">
      <thead><tr><th scope="col">Group</th><th scope="col">Labels</th></tr></thead>
      <tbody>{groups.map((group, row) => <tr key={group}>
        <th scope="row">{group}</th>
        <td><span className="classification-chips">
          {[["4rem", "5.5rem", "3.5rem"], ["5rem", "4rem"], ["3.5rem", "6rem", "4.5rem", "4rem"]][row % 3]!.map((width, pill) =>
            <Skeleton key={pill} className="skeleton-badge" style={{ inlineSize: width }} />)}
        </span></td>
      </tr>)}</tbody>
    </table>
  </SkeletonRegion>
);

/**
 * Token rows: for an admin, the revoke warning, then name, recipient and prefix lines with the hold button; for a member,
 * name and prefix with the expiry badge.
 */
export const TokenRowsSkeleton = ({ admin }: { admin: boolean }) => (
  <SkeletonRegion name="tokens" what={admin ? "active tokens" : "assigned tokens"}>
    {admin && <Line as="p" size="min(30rem, 100%)" />}
    <ul className="records" aria-hidden="true">{["7rem", "9rem"].map((width) => <li key={width} className="record">
      <div className="record-primary">
        <Line as="strong" size={width} />
        {admin && <Line as="small" size="16rem" />}
        <Line as="small" size="7rem" />
      </div>
      {admin ? <ButtonSkeleton size="9rem" /> : <Skeleton className="skeleton-badge" style={{ inlineSize: "8rem" }} />}
    </li>)}</ul>
  </SkeletonRegion>
);

/**
 * Connect MCP: the token panel (admins), the client setup and the assigned tokens (members), headings in place, in the
 * page's own layout (tokens beside the setup on wide screens).
 */
export const ConnectMcpSkeleton = ({ admin }: { admin: boolean }) => <div className="mcp-layout">
  {admin && <section className="panel flow">
    <h2 className="section-heading">Issue an MCP token</h2>
    <p className="muted">Each member can have up to 3 read-only tokens. Tokens expire after 90 days.</p>
    <div className="token-form" aria-hidden="true">
      <FieldSkeleton label="4.5rem" />
      <FieldSkeleton label="6rem" />
      <ButtonSkeleton size="9rem" />
    </div>
    <TokenRowsSkeleton admin />
  </section>}
  <section className="panel flow mcp-setup">
    <div className="row-between">
      <h2 className="section-heading">Set up your MCP client</h2>
      <div className="copy-action"><ButtonSkeleton size="11rem" /></div>
    </div>
    <ol className="setup-steps" aria-hidden="true">{["18rem", "20rem", "24rem"].map((width) =>
      <li key={width}><Line size={`min(${width}, 100%)`} /></li>)}</ol>
    <ButtonSkeleton size="7rem" />
  </section>
  {!admin && <section className="panel flow">
    <h2>Tokens assigned to you</h2>
    <TokenRowsSkeleton admin={false} />
  </section>}
</div>;

/** The Library's toolbar: search, Add filter and the Stack row, then the kind and status trays. */
export const LibraryToolbarSkeleton = ({ classification }: { classification: boolean }) => (
  <div className="catalog-toolbar" aria-hidden="true">
    <Skeleton className="skeleton-control" />
    {classification && <div className="catalog-controls"><ButtonSkeleton size="7.5rem" /></div>}
    {classification && <StackRowSkeleton />}
    <p className="catalog-result-status" />
    <div className="catalog-filter-row">
      <TraySkeleton size="min(30rem, 100%)" />
      <TraySkeleton size="min(18rem, 100%)" />
    </div>
  </div>
);

/** The Stack row while the labels load: its tray in place, so the toolbar doesn't move when the segments arrive. */
export const StackRowSkeleton = () => (
  <div className="catalog-stack-group" data-inline="" data-skeleton="stack-row" aria-hidden="true" aria-busy="true">
    <TraySkeleton size="28rem" />
  </div>
);

/** The workflows list: its header and three rows in the list's own frame. */
export const WorkflowListSkeleton = () => (
  <div className="workflow-records workflow-skeleton" aria-hidden="true" aria-busy="true">
    <div className="workflow-table-heading">
      <span>Name</span><span>Steps</span><span>Providers</span><span className="workflow-status"><span>Approved</span><span>Draft</span></span><span>Updated</span><span />
    </div>
    <ul className="workflow-list">
      {["52%", "68%", "40%"].map((width) => <li key={width} className="workflow-row">
        <span className="workflow-name">
          <Line as="strong" size={width} />
          <Line as="small" size="8rem" />
        </span>
        <Line size="3rem" />
        <span className="workflow-providers"><Skeleton className="skeleton-badge" /></span>
        <span className="workflow-status"><Skeleton className="skeleton-badge" /><span /></span>
        <Line size="6rem" />
        <span />
      </li>)}
    </ul>
  </div>
);

/**
 * Rows at the record height (three unless `rows` says), standing in for a panel's list while its Changes load. The
 * Dashboard's decided and own-Changes panels hold their full five, so what sits under them stays put when they fill.
 */
export const RecordsSkeleton = ({ badge = false, rows = 3 }: { badge?: boolean; rows?: number }) => <ul className="records" aria-hidden="true">
  {Array.from({ length: rows }, (_, row) => row).map((row) => <li className="record" key={row}>
    <div className="record-primary">
      <Line size={row % 2 ? "9rem" : "12rem"} />
      <Line size="6rem" />
    </div>
    {badge && <Skeleton className="skeleton-badge" />}
  </li>)}
</ul>;

const summaryItems = [
  { label: "Review queue", link: "View open changes" },
  { label: "Reaching agents today", link: "View all in the Library", tone: "sage" },
  { label: "Workflows", link: "View workflows" },
];

const PanelHead = ({ title, link }: { title: string; link: string }) => (
  <div className="row-between panel-flush-head">
    <h2 className="section-heading">{title}</h2>
    <span className="detail-link">{link}<ChevronRight size={14} /></span>
  </div>
);

/** The Dashboard before anything has loaded: the summary strip, the personal panels and the recent Changes. */
export const DashboardSkeleton = ({ reviewer, author }: { reviewer: boolean; author: boolean }) => (
  <div className="dashboard-body" data-reviewer={reviewer || undefined} data-skeleton="dashboard" aria-busy="true">
    <LoadingStatus what="dashboard" />
    <section className="panel dashboard-summary" aria-hidden="true">
      {summaryItems.map(({ label, link, tone }) => <div key={label} className="summary-item" data-tone={tone}>
        <h2 className="summary-label">{label}</h2>
        <p className="summary-value skeleton-line"><Skeleton style={{ inlineSize: "8rem" }} /></p>
        <p className="summary-detail" />
        <span className="summary-link"><span className="summary-link-text">{link}</span><ChevronRight size={14} /></span>
      </div>)}
    </section>
    <div className="dashboard-personal" aria-hidden="true">
      {reviewer && <section className="panel panel-flush dashboard-personal-panel dashboard-waiting">
        <PanelHead title="Waiting for your review" link="View all" />
        <RecordsSkeleton />
      </section>}
      {author && <section className="panel panel-flush dashboard-personal-panel dashboard-drafts">
        <PanelHead title="Your drafts" link="Submit drafts" />
        <p className="panel-flush-body skeleton-line"><Skeleton style={{ inlineSize: "10rem" }} /></p>
      </section>}
    </div>
    <section className="panel panel-flush dashboard-recent" aria-hidden="true">
      {reviewer ? <PanelHead title="Recently decided" link="View all changes" /> : <PanelHead title="Your changes" link="View all yours" />}
      <RecordsSkeleton badge rows={5} />
    </section>
  </div>
);
