import { Boxes, GitPullRequest, History, Plus } from "lucide-react";
import { links } from "../../app/routes.ts";
import { canAuthor, type ChangeSummary, type Identity } from "../../shared/api/authoring.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { displayDate, visibleText } from "../../shared/text.ts";
import { Failure, Loading } from "../../shared/ui/feedback.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { buttonVariants } from "../../shared/ui/primitives.tsx";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { ChangeBadge } from "../changes/ChangeBadge.tsx";

export const Dashboard = ({ identity }: { identity: Identity }) => {
  const { state, reload } = useResource<{ changes: ChangeSummary[] }>("/changes");
  return <>
    <PageHeading title="Dashboard" action={<div className="actions">
      <a className={buttonVariants({ variant: "outline" })} href={links.standards}>
        <Boxes aria-hidden="true" />Browse Standards
      </a>
      {canAuthor(identity) && <a className={buttonVariants()} href={links.newDraft}>
        <Plus aria-hidden="true" />New draft
      </a>}
    </div>} />
    {"loading" in state ? <Loading what="dashboard" /> : "error" in state
      ? <Failure error={state.error} retry={reload} collection fallback="Couldn't load changes." /> :
      <DashboardChanges changes={state.data.changes} identity={identity} />}
  </>;
};

const DashboardChanges = ({ changes, identity }: { changes: ChangeSummary[]; identity: Identity }) => {
  const openCount = changes.filter(({ status }) => status === "open").length;
  return <>
    <section className="panel row-between" aria-labelledby="dashboard-review-queue">
      <div className="form-section-title">
        <h2 id="dashboard-review-queue" className="section-heading"><GitPullRequest size={16} aria-hidden="true" />Review queue</h2>
        <p>{openCount} open {openCount === 1 ? "change" : "changes"}</p>
      </div>
      <a className={buttonVariants({ variant: "outline" })} href={links.changeList("open")}>View open changes</a>
    </section>
    <section className="panel flow dashboard-recent" aria-labelledby="dashboard-recent-changes">
      <div className="row-between">
        <h2 id="dashboard-recent-changes" className="section-heading"><History size={16} aria-hidden="true" />Recent changes</h2>
        <a className="detail-link" href={links.changes}>View all changes</a>
      </div>
      {changes.length ? <ul className="records">
        {changes.slice(0, 5).map((change) => <li className="record" key={change.id}>
          <div className="record-primary">
            <a className="record-link" href={links.change(change.id)}>{visibleText(change.title)}</a>
            <small className="muted"><time dateTime={change.createdAt}>{displayDate(change.createdAt)}</time></small>
          </div>
          <ChangeBadge status={change.status} />
        </li>)}
      </ul> : <EmptyState framed={false} icon={History} title="No changes have been submitted yet."
        description="Changes appear here once someone submits a draft for review."
        action={canAuthor(identity) && <a className={buttonVariants({ variant: "outline" })} href={links.newDraft}>
          <Plus aria-hidden="true" />New draft
        </a>} />}
    </section>
  </>;
};
