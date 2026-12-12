import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, GitPullRequest } from "lucide-react";
import { changePath, isActor } from "../../shared/api/authoring.ts";
import type { ChangeDetail, ChangeStatus, ChangeSummary, Identity } from "../../shared/api/authoring.ts";
import { ChangeReview } from "./ChangeReview.tsx";
import { ItemDiff } from "./ItemDiff.tsx";
import { Badge, Button } from "../../shared/ui/primitives.tsx";
import { links } from "../../app/routes.ts";
import { displayDate, visibleText } from "../../shared/text.ts";
import { DetailHeading, JumpLink, PageHeading } from "../../shared/ui/page-heading.tsx";
import { Empty, Failure, Loading } from "../../shared/ui/feedback.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";

const statusNames: Record<ChangeStatus, string> = { open: "Open", approved: "Approved", rejected: "Rejected" };
const changeFilters = ["", "open", "approved", "rejected"] as const;

export const Changes = () => {
  const { state, reload } = useResource<{ changes: ChangeSummary[] }>("/changes");
  const [status, setStatus] = useState<ChangeStatus | "">("");
  const changes = "data" in state ? state.data.changes : [];
  const filtered = status ? changes.filter((change) => change.status === status) : changes;
  return <>
    <PageHeading title="Changes" />
    {"data" in state && <div className="change-toolbar" role="group" aria-label="Filter changes by status">
      {changeFilters.map((filter) => {
        const label = filter ? statusNames[filter] : "All";
        const count = filter ? changes.filter((change) => change.status === filter).length : changes.length;
        return <Button key={filter} type="button" variant={status === filter ? "outline" : "ghost"} aria-label={label}
          aria-pressed={status === filter} className="aria-pressed:bg-muted" onClick={() => setStatus(filter)}>
          {label}<span className="change-count" aria-hidden="true">{count}</span>
        </Button>;
      })}
    </div>}
    {"loading" in state ? <Loading what="changes" /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
      filtered.length === 0 ? <Empty>{status ? "No changes match this status." : "No changes have been submitted yet."}</Empty> :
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
              return <tr key={change.id}>
                <th scope="row">
                  <a className="change-title" href={links.change(change.id)}>{visibleText(change.title)}</a>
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

const ChangeBadge = ({ status }: { status: ChangeStatus }) => {
  return <Badge variant={status === "open" ? "draft" : status}>{statusNames[status]}</Badge>;
};

export const Change = ({ id, identity }: { id: string; identity: Identity }) => {
  const { state, reload } = useResource<ChangeDetail>(changePath(id));
  return <>
    <div><a className="detail-link" href={links.changes}><ArrowLeft size={15} aria-hidden="true" />Back to changes</a></div>
    {"loading" in state ? <Loading what="change" /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
      <ChangeWorkspace initial={state.data} identity={identity} reload={reload} />}
  </>;
};

const ChangeWorkspace = ({ initial, identity, reload }: { initial: ChangeDetail; identity: Identity; reload: () => void }) => {
  const [change, setChange] = useState(initial);
  const result = useRef<HTMLDivElement>(null);
  const sameAuthor = isActor(identity, change.author);
  const canReview = (identity.role === "maintainer" || identity.role === "admin") && !sameAuthor;
  const open = change.status === "open";
  useEffect(() => {
    if (change !== initial) result.current?.focus();
  }, [change, initial]);
  return <div className="flow detail-content">
    <DetailHeading title={visibleText(change.title)} label="Change review" icon={GitPullRequest} badges={<ChangeBadge status={change.status} />}>
      <p className="detail-description">{change.items.length} submitted {change.items.length === 1 ? "version" : "versions"}
        {" · "}<time dateTime={change.createdAt}>{displayDate(change.createdAt)}</time></p>
      {open && canReview && <div>
        <JumpLink target="review-heading"><ArrowDown size={15} aria-hidden="true" />Go to review actions</JumpLink>
      </div>}
      {open && !canReview && <p className="muted text-sm">{sameAuthor ? "You cannot review a change you submitted." :
        "Only a maintainer or admin can review this open change."}</p>}
    </DetailHeading>
    {change.items.map((item) => <ItemDiff key={item.key} item={item} />)}
    {open && canReview && <ChangeReview id={change.id} onReviewed={setChange} reload={reload} />}
    {change !== initial && <div ref={result} className="notice" role="status" tabIndex={-1}>
      {change.status === "approved" ? "Approval recorded." : "Rejection recorded."}
    </div>}
    <section className="panel flow" aria-label="Change details">
      <h2>Submission details</h2>
      <dl className="metadata">
        <div><dt>Submitted by</dt><dd>{visibleText(change.author)}</dd></div>
        <div><dt>Submitted on</dt><dd><time dateTime={change.createdAt}>{displayDate(change.createdAt)}</time></dd></div>
        {change.reviewer && <div><dt>Reviewed by</dt><dd>{visibleText(change.reviewer)}</dd></div>}
      </dl>
      {change.note && <p className="note"><strong>Review note:</strong> {visibleText(change.note, true)}</p>}
      <p className="muted">Approval makes these versions the current approved standards. It does not deploy or update agent configuration.</p>
    </section>
  </div>;
};
