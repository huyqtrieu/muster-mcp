import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, GitPullRequest, PencilLine, Plus } from "lucide-react";
import { canAuthor, changePath, isActor } from "../../shared/api/authoring.ts";
import type { ChangeDetail, ChangePage, Identity } from "../../shared/api/authoring.ts";
import { ChangeBadge, statusNames } from "./ChangeBadge.tsx";
import { ChangeReview } from "./ChangeReview.tsx";
import { ItemDiff } from "./ItemDiff.tsx";
import { changedFields } from "../../shared/standards/changed-fields.ts";
import { buttonVariants, Skeleton } from "../../shared/ui/primitives.tsx";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { SmoothTab, SmoothTabList, SmoothTabs } from "../../shared/ui/smooth-tabs.tsx";
import { changeStatuses, links, type QueueStatus } from "../../app/routes.ts";
import { displayDate, visibleText } from "../../shared/text.ts";
import { ListDate } from "../../shared/ui/list-date.tsx";
import { DetailHeading, JumpLink, PageHeading } from "../../shared/ui/page-heading.tsx";
import { Failure } from "../../shared/ui/feedback.tsx";
import { ChangeSkeleton } from "../../shared/ui/skeletons.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { pageSize } from "../../shared/ui/paginate.ts";
import { Pagination } from "../../shared/ui/pagination.tsx";
import { useRefreshReviewCount } from "../../app/WorkspaceShell.tsx";

const changeFilters = ["all", ...changeStatuses, "yours"] as const;

/**
 * The server returns Changes `pageSize` at a time, with the total and a count for every status: newest first, except
 * the open ones, which are a review queue and start with the oldest. "Yours" lists the caller's own Changes, and its
 * counts are theirs too.
 */
const listPath = (status: QueueStatus, page: number) => {
  const filter = status === "yours" ? "&author=me" : status && status !== "all" ? `&status=${status}` : "";
  return `/changes?limit=${pageSize}&offset=${(page - 1) * pageSize}${filter}`;
};

export const Changes = ({ queueStatus: status, page: requestedPage, identity }: {
  queueStatus: QueueStatus; page: number; identity: Identity;
}) => {
  const { state, reload, stale } = useResource<ChangePage>(listPath(status, requestedPage));
  // While another page or status loads, the previous one stays in place.
  const data = "data" in state ? state.data : stale;
  const changes = data?.changes ?? [];
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize));
  // A page past the end, such as after the last Change on it was reviewed away, shows the last page instead.
  const pastEnd = "data" in state && requestedPage > pages;
  useEffect(() => { if (pastEnd) window.location.replace(links.changeList(status, pages)); }, [pastEnd, status, pages]);
  // While another page or status loads, the rows on screen keep the page and status they came from.
  const shownView = useRef({ status, page: Math.min(requestedPage, pages) });
  if ("data" in state) shownView.current = { status, page: Math.min(requestedPage, pages) };
  const { status: shownStatus, page } = shownView.current;
  const offset = (page - 1) * pageSize;
  const filtered = changes;
  // Reviewers start on the Open tab when a Change waits for their review, as the Dashboard counts it: their own open
  // Changes don't. The open Changes lead this page, so it holds the ones to look at. The All tab, chosen on purpose, stays All.
  const reviewer = identity.role === "maintainer" || identity.role === "admin";
  const landing = status === "" && reviewer && "data" in state &&
    state.data.changes.some((change) => change.status === "open" && !isActor(identity, change.author));
  useEffect(() => { if (landing) window.location.replace(links.changeList("open")); }, [landing]);
  const queue = shownStatus === "open";
  // A tab that lists one status needn't repeat it on every row; All and Yours mix statuses.
  const statusColumn = shownStatus === "" || shownStatus === "all" || shownStatus === "yours";
  return <>
    <PageHeading title="Changes" action={canAuthor(identity) && <a className={buttonVariants({ variant: "outline" })} href={links.submitDrafts}>Submit drafts</a>} />
    {/* The statuses are known before the list loads, so the filter is in place at once; only its counts wait. */}
    <SmoothTabs kind="radio" value={status || "all"} onValueChange={(filter) => { window.location.hash = links.changeList(filter); }}>
      <SmoothTabList variant="segments" className="change-toolbar" aria-label="Filter changes by status">
        {changeFilters.map((filter) => {
          const label = filter === "all" ? "All" : filter === "yours" ? "Yours" : statusNames[filter];
          // The counts are for everyone's Changes, so they stay off while the list shows only the caller's.
          const counted = filter !== "yours" && shownStatus !== "yours";
          const count = counted ? data?.counts[filter] : undefined;
          return <SmoothTab key={filter} value={filter}>{label}{count !== undefined
            ? <span className="change-count" data-attention={filter === "open" && count > 0 ? "" : undefined}>{count}</span>
            : counted && "loading" in state && <Skeleton className="change-count-skeleton" aria-hidden="true" />}</SmoothTab>;
        })}
      </SmoothTabList>
    </SmoothTabs>
    {"error" in state ? <Failure error={state.error} retry={reload} /> : !data || pastEnd || landing ? <ChangesTableSkeleton queue={queue} statusColumn={status === "" || status === "all" || status === "yours"} /> :
      filtered.length === 0 ? status === "yours"
        ? <EmptyState title="You haven’t submitted any changes."
          description="Changes you submit for review appear here, with their decisions."
          action={canAuthor(identity) && <a className={buttonVariants()} href={links.submitDrafts}>Submit drafts</a>} />
        : status && status !== "all"
        ? <EmptyState title="No changes match this status."
          action={<a className={buttonVariants({ variant: "outline" })} href={links.changeList("all")}>Show all changes</a>} />
        : <EmptyState title="No changes have been submitted yet."
          description="A Change appears here once someone submits a draft for review."
          action={canAuthor(identity) && <a className={buttonVariants()} href={links.newDraft}><Plus aria-hidden="true" />New draft</a>} /> :
        <><div className="panel table-scroll" aria-busy={"loading" in state || undefined}>
          <table className="data-table changes-table" aria-label="Submitted changes">
            <thead><tr>
              <th scope="col">Change</th>{statusColumn && <th scope="col" className="change-status">Status</th>}
              <th scope="col" className="change-wide-meta">Submitted by</th>
              <th scope="col" className="change-wide-meta">{queue ? "Submitted, oldest first" : "Submitted"}</th>
            </tr></thead>
            <tbody>{filtered.map((change) => {
              const author = visibleText(change.author);
              const time = <ListDate iso={change.createdAt} />;
              return <tr key={change.id} className="row-link">
                <th scope="row">
                  <a className="row-target" href={links.change(change.id, shownStatus, page)}>{visibleText(change.title)}</a>
                  <small className="change-compact-meta muted">{author} · {time}</small>
                </th>
                {statusColumn && <td className="change-status"><ChangeBadge status={change.status} /></td>}
                <td className="change-wide-meta muted">{author}</td>
                <td className="change-wide-meta muted">{time}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        {pages > 1 && <Pagination page={page} pages={pages} from={offset + 1} to={offset + filtered.length} total={data.total}
          hrefFor={(target) => links.changeList(shownStatus, target)} />}</>}
  </>;
};

/** The table's own shape while the first page loads: its header, then six rows at the row height. */
const ChangesTableSkeleton = ({ queue, statusColumn }: { queue: boolean; statusColumn: boolean }) => <>
  <p className="sr-only" role="status">Loading changes…</p>
  <div className="panel table-scroll changes-skeleton" aria-hidden="true">
    <table className="data-table changes-table">
      <thead><tr>
        <th scope="col">Change</th>{statusColumn && <th scope="col" className="change-status">Status</th>}
        <th scope="col" className="change-wide-meta">Submitted by</th>
        <th scope="col" className="change-wide-meta">{queue ? "Submitted, oldest first" : "Submitted"}</th>
      </tr></thead>
      <tbody>{[0, 1, 2, 3, 4, 5].map((row) => <tr key={row}>
        <th scope="row"><span className="skeleton-line"><Skeleton style={{ inlineSize: row % 2 ? "min(12rem, 100%)" : "min(16rem, 100%)" }} /></span></th>
        {statusColumn && <td className="change-status"><Skeleton className="skeleton-badge" /></td>}
        <td className="change-wide-meta"><span className="skeleton-line"><Skeleton style={{ inlineSize: "9rem" }} /></span></td>
        <td className="change-wide-meta"><span className="skeleton-line"><Skeleton style={{ inlineSize: "3rem" }} /></span></td>
      </tr>)}</tbody>
    </table>
  </div>
</>;

export const Change = ({ id, queueStatus, page, identity, mcpConnect }: {
  id: string; queueStatus: QueueStatus; page: number; identity: Identity; mcpConnect: boolean;
}) => {
  const { state, reload } = useResource<ChangeDetail>(changePath(id));
  return <>
    <div><a className="detail-link" href={links.changeList(queueStatus, page)}><ArrowLeft size={15} aria-hidden="true" />Back to changes</a></div>
    {"loading" in state ? <ChangeSkeleton /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
      <ChangeWorkspace initial={state.data} identity={identity} mcpConnect={mcpConnect} reload={reload} />}
  </>;
};

/**
 * After a decision, the way on through the queue: the oldest open Change the caller can review. It looks at the first
 * page of the queue only, so if every Change there is the caller's own, no link appears even when a later one could be
 * reviewed; the Open tab still lists them.
 */
const NextOpenChange = ({ identity, reviewedId }: { identity: Identity; reviewedId: string }) => {
  const { state } = useResource<ChangePage>(listPath("open", 1));
  if (!("data" in state)) return null;
  const next = state.data.changes.find(({ id, author }) => id !== reviewedId && !isActor(identity, author));
  return next && <p><a className="detail-link" href={links.change(next.id, "open")}>Next open change<ArrowRight size={15} aria-hidden="true" /></a></p>;
};

const ChangeWorkspace = ({ initial, identity, mcpConnect, reload }: {
  initial: ChangeDetail; identity: Identity; mcpConnect: boolean; reload: () => void;
}) => {
  const [change, setChange] = useState(initial);
  const refreshReviewCount = useRefreshReviewCount();
  const result = useRef<HTMLDivElement>(null);
  const sameAuthor = isActor(identity, change.author);
  const canReview = (identity.role === "maintainer" || identity.role === "admin") && !sameAuthor;
  const open = change.status === "open";
  const title = visibleText(change.title);
  const submittedVersions = `${change.items.length} submitted ${change.items.length === 1 ? "version" : "versions"}`;
  const submitted = <time dateTime={change.createdAt}>{displayDate(change.createdAt)}</time>;
  // One legend line, above the first diff that has changed text to read.
  const legend = change.items.some(({ before, after }) => before !== null && changedFields(before, after).length > 0);
  useEffect(() => {
    if (change !== initial) result.current?.focus();
  }, [change, initial]);

  const diffs = <div className="change-main">
    {legend && <p className="diff-legend">Removed text is struck through. Added text is underlined.</p>}
    {change.items.map((item, index) => <ItemDiff key={item.key} id={`change-item-${index}`} item={item} status={change.status} />)}
  </div>;
  // The review travels beside the diffs on wide screens. Narrower, an open Change reads its diffs before the
  // decision, while a closed one leads with its outcome; DOM order follows so reading and focus order match.
  const review = <section className="panel change-review" aria-labelledby="review-heading">
    <div className="change-review-head">
      <h2 id="review-heading" tabIndex={-1} className="section-heading">Review</h2>
    </div>
    <div className="change-review-body">
      <div className="change-review-context">
        <dl className="change-facts">
          <div><dt>Submitted by</dt><dd>{visibleText(change.author)}</dd></div>
          <div><dt>Submitted on</dt><dd>{submitted}</dd></div>
          {change.reviewer && <div><dt>{statusNames[change.status]} by</dt><dd>{visibleText(change.reviewer)}</dd></div>}
        </dl>
        {change.items.length > 1 && <nav className="change-items" aria-labelledby="change-items-heading">
          <h3 id="change-items-heading">Items in this Change</h3>
          <ol>{change.items.map((item, index) => <li key={item.key}>
            <JumpLink target={`change-item-${index}`} className="change-item-link">
              <code>{visibleText(item.key)}</code>
              <span>v{item.version}{item.before === null && " · new"}</span>
            </JumpLink>
          </li>)}</ol>
        </nav>}
      </div>
      <div className="change-review-decision">
        {/* The toast announces the outcome; this lasting note takes focus once the dialog closes. */}
        {change !== initial && <div ref={result} className="notice" role="note" tabIndex={-1}>
          {change.status === "approved" ? "Approval recorded." : "Rejection recorded."}
        </div>}
        {change !== initial && <NextOpenChange identity={identity} reviewedId={change.id} />}
        {open && canReview && <ChangeReview id={change.id} title={title} submittedVersions={submittedVersions}
          mcpConnect={mcpConnect} onReviewed={(reviewed) => { setChange(reviewed); refreshReviewCount(); }} reload={reload} />}
        {open && !canReview && <p className="muted">{sameAuthor ? "You cannot review a change you submitted. Ask another maintainer or admin to review it." :
          "Only a maintainer or admin can review this open change."}</p>}
        {!open && change.note && <p className="note"><strong>Review note:</strong> {visibleText(change.note, true)}</p>}
        {change.status === "rejected" && <div className="notice flow" role="note">
          <p>{change.items.length === 1 ? "The submitted draft is unchanged." : "The submitted drafts are unchanged."}
            {" "}Edit {change.items.length === 1 ? "it" : "them"}, then submit a new Change.</p>
          <ul className="revise-links">{change.items.map((item) => <li key={item.key}>
            <a className="detail-link" href={links.item(item.key)}><PencilLine size={15} aria-hidden="true" />
              <span>Revise <code>{visibleText(item.key)}</code></span></a>
          </li>)}</ul>
        </div>}
        {change.status !== "rejected" && <p className="change-boundary">Approval makes these versions the current approved standards. It does not deploy or update agent configuration.</p>}
      </div>
    </div>
  </section>;

  return <div className="detail-content change-page">
    <DetailHeading title={title} icon={GitPullRequest} badges={<ChangeBadge status={change.status} />}
      meta={<>
        <span>{submittedVersions}</span>
        {open && canReview && <JumpLink target="review-heading" className="detail-link change-review-jump">
          <ArrowDown size={15} aria-hidden="true" />Go to review actions</JumpLink>}
      </>} />
    <div className="change-layout" data-status={change.status}>
      {open ? <>{diffs}{review}</> : <>{review}{diffs}</>}
    </div>
  </div>;
};
