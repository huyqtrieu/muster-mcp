import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, GitPullRequest, PencilLine, Plus, ShieldCheck } from "lucide-react";
import { canAuthor, changePath, isActor } from "../../shared/api/authoring.ts";
import type { ChangeDetail, ChangeSummary, Identity } from "../../shared/api/authoring.ts";
import { ChangeBadge, statusNames } from "./ChangeBadge.tsx";
import { ChangeReview } from "./ChangeReview.tsx";
import { ItemDiff } from "./ItemDiff.tsx";
import { buttonVariants } from "../../shared/ui/primitives.tsx";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { SmoothTab, SmoothTabList, SmoothTabs } from "../../shared/ui/smooth-tabs.tsx";
import { changeStatuses, links, type QueueStatus } from "../../app/routes.ts";
import { displayDate, visibleText } from "../../shared/text.ts";
import { DetailHeading, JumpLink, PageHeading } from "../../shared/ui/page-heading.tsx";
import { Failure, Loading } from "../../shared/ui/feedback.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";

const changeFilters = ["", ...changeStatuses] as const;

export const Changes = ({ queueStatus: status, identity }: { queueStatus: QueueStatus; identity: Identity }) => {
  const { state, reload } = useResource<{ changes: ChangeSummary[] }>("/changes");
  const changes = "data" in state ? state.data.changes : [];
  // Open changes need action, so they lead; within each group the newest comes first.
  const filtered = [...(status ? changes.filter((change) => change.status === status) : changes)].sort((a, b) =>
    Number(b.status === "open") - Number(a.status === "open") || b.createdAt.localeCompare(a.createdAt));
  return <>
    <PageHeading title="Changes" />
    {"data" in state && <SmoothTabs kind="radio" value={status} onValueChange={(filter) => { window.location.hash = links.changeList(filter); }}>
      <SmoothTabList variant="segments" className="change-toolbar" aria-label="Filter changes by status">
        {changeFilters.map((filter) => {
          const label = filter ? statusNames[filter] : "All";
          const count = filter ? changes.filter((change) => change.status === filter).length : changes.length;
          return <SmoothTab key={filter} value={filter}>{label}<span className="change-count">{count}</span></SmoothTab>;
        })}
      </SmoothTabList>
    </SmoothTabs>}
    {"loading" in state ? <Loading what="changes" /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
      filtered.length === 0 ? status
        ? <EmptyState icon={GitPullRequest} title="No changes match this status."
          action={<a className={buttonVariants({ variant: "outline" })} href={links.changes}>Show all changes</a>} />
        : <EmptyState icon={GitPullRequest} title="No changes have been submitted yet."
          description="A Change appears here once someone submits a draft for review."
          action={canAuthor(identity) && <a className={buttonVariants()} href={links.newDraft}><Plus aria-hidden="true" />New draft</a>} /> :
        <div className="panel table-scroll">
          <table className="data-table changes-table" aria-label="Submitted changes">
            <thead><tr>
              <th scope="col">Change</th><th scope="col">Status</th>
              <th scope="col" className="change-wide-meta">Submitted by</th>
              <th scope="col" className="change-wide-meta">Submitted</th>
            </tr></thead>
            <tbody>{filtered.map((change) => {
              const author = visibleText(change.author);
              const time = <time dateTime={change.createdAt}>{displayDate(change.createdAt)}</time>;
              return <tr key={change.id} className="row-link">
                <th scope="row">
                  <a className="row-target" href={links.change(change.id, status)}>{visibleText(change.title)}</a>
                  <small className="change-compact-meta muted">{author} · {time}</small>
                </th>
                <td><ChangeBadge status={change.status} /></td>
                <td className="change-wide-meta muted">{author}</td>
                <td className="change-wide-meta muted">{time}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
  </>;
};

export const Change = ({ id, queueStatus, identity, mcpConnect }: {
  id: string; queueStatus: QueueStatus; identity: Identity; mcpConnect: boolean;
}) => {
  const { state, reload } = useResource<ChangeDetail>(changePath(id));
  return <>
    <div><a className="detail-link" href={links.changeList(queueStatus)}><ArrowLeft size={15} aria-hidden="true" />Back to changes</a></div>
    {"loading" in state ? <Loading what="change" /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
      <ChangeWorkspace initial={state.data} identity={identity} mcpConnect={mcpConnect} reload={reload} />}
  </>;
};

const ChangeWorkspace = ({ initial, identity, mcpConnect, reload }: {
  initial: ChangeDetail; identity: Identity; mcpConnect: boolean; reload: () => void;
}) => {
  const [change, setChange] = useState(initial);
  const result = useRef<HTMLDivElement>(null);
  const sameAuthor = isActor(identity, change.author);
  const canReview = (identity.role === "maintainer" || identity.role === "admin") && !sameAuthor;
  const open = change.status === "open";
  const title = visibleText(change.title);
  const submittedVersions = `${change.items.length} submitted ${change.items.length === 1 ? "version" : "versions"}`;
  const submitted = <time dateTime={change.createdAt}>{displayDate(change.createdAt)}</time>;
  useEffect(() => {
    if (change !== initial) result.current?.focus();
  }, [change, initial]);

  const diffs = <div className="change-main">
    {change.items.map((item, index) => <ItemDiff key={item.key} id={`change-item-${index}`} item={item} />)}
  </div>;
  // The review travels beside the diffs on wide screens. Narrower, an open Change reads its diffs before the
  // decision, while a closed one leads with its outcome; DOM order follows so reading and focus order match.
  const review = <section className="panel change-review" aria-labelledby="review-heading">
    <div className="change-review-head">
      <h2 id="review-heading" tabIndex={-1} className="section-heading"><ShieldCheck size={16} aria-hidden="true" />Review</h2>
      <ChangeBadge status={change.status} />
    </div>
    <div className="change-review-body">
      <div className="change-review-context">
        <dl className="change-facts">
          <div><dt>Submitted by</dt><dd>{visibleText(change.author)}</dd></div>
          <div><dt>Submitted on</dt><dd>{submitted}</dd></div>
          {change.reviewer && <div><dt>{statusNames[change.status]} by</dt><dd>{visibleText(change.reviewer)}</dd></div>}
        </dl>
        <nav className="change-items" aria-labelledby="change-items-heading">
          <h3 id="change-items-heading">Items in this Change</h3>
          <ol>{change.items.map((item, index) => <li key={item.key}>
            <JumpLink target={`change-item-${index}`} className="change-item-link">
              <code>{visibleText(item.key)}</code>
              <span>v{item.version}{item.before === null && " · new"}</span>
            </JumpLink>
          </li>)}</ol>
        </nav>
      </div>
      <div className="change-review-decision">
        {/* The toast announces the outcome; this lasting note takes focus once the dialog closes. */}
        {change !== initial && <div ref={result} className="notice" role="note" tabIndex={-1}>
          {change.status === "approved" ? "Approval recorded." : "Rejection recorded."}
        </div>}
        {open && canReview && <ChangeReview id={change.id} title={title} submittedVersions={submittedVersions}
          mcpConnect={mcpConnect} onReviewed={setChange} reload={reload} />}
        {open && !canReview && <p className="muted">{sameAuthor ? "You cannot review a change you submitted." :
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
    <DetailHeading title={title} label="Change" icon={GitPullRequest} badges={<ChangeBadge status={change.status} />}
      meta={<>
        <span>{submittedVersions}</span>
        {submitted}
        {open && canReview && <JumpLink target="review-heading" className="detail-link change-review-jump">
          <ArrowDown size={15} aria-hidden="true" />Go to review actions</JumpLink>}
      </>} />
    <div className="change-layout" data-status={change.status}>
      {open ? <>{diffs}{review}</> : <>{review}{diffs}</>}
    </div>
  </div>;
};
