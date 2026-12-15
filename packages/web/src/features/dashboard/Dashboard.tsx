import { useEffect, useState } from "react";
import { ChevronRight, GitPullRequest, Plus } from "lucide-react";
import { links } from "../../app/routes.ts";
import { canAuthor, isActor, kindNames, request } from "../../shared/api/authoring.ts";
import type { ChangeSummary, Identity, ItemPage, ItemSummary, Kind } from "../../shared/api/authoring.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { plural, visibleText } from "../../shared/text.ts";
import { ListDate } from "../../shared/ui/list-date.tsx";
import { Failure } from "../../shared/ui/feedback.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { buttonVariants, Skeleton } from "../../shared/ui/primitives.tsx";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { ChangeBadge } from "../changes/ChangeBadge.tsx";

/** The summary reads at most this many catalog pages; a larger catalog shows its count with a "+". */
const pageLimit = 20;
/** Each personal panel lists at most this many entries. */
const panelLimit = 5;

const kindPlurals = {
  rule: ["Rule", "Rules"], agent: ["Agent Profile", "Agent Profiles"], stack: ["Stack", "Stacks"], kit: ["Kit", "Kits"],
  project: ["Project", "Projects"], settings: ["Settings", "Settings"], fixture: ["Fixture", "Fixtures"],
  workflow: ["Workflow", "Workflows"], skill: ["Skill", "Skills"], template: ["Template", "Templates"],
} satisfies Record<Kind, [string, string]>;

type CatalogSummary = {
  /** Approved standards other than workflows, which the summary counts on their own. */
  approved: number;
  byKind: [Kind, number][];
  workflows: { approved: number; inReview: number; drafts: number };
  /** The signed-in person's saved drafts that are newer than approved and not in an open Change. */
  drafts: ItemSummary[];
  more: boolean;
};

/** Counts the approved catalog and the caller's unsubmitted drafts from the list API. */
const useCatalogSummary = (identity: Identity) => {
  const [state, setState] = useState<{ data: CatalogSummary } | { loading: true } | { error: true }>({ loading: true });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      const items: ItemSummary[] = [];
      let after: string | null = null;
      let pages = 0;
      do {
        const page: ItemPage = await request<ItemPage>(after === null ? "/items" : `/items?${new URLSearchParams({ after })}`, { signal });
        items.push(...page.items);
        after = page.next;
      } while (after !== null && ++pages < pageLimit);
      const counts = new Map<Kind, number>();
      for (const item of items) {
        if (item.approvedVersion !== null && item.kind !== "workflow") counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
      }
      const workflows = items.filter((item) => item.kind === "workflow");
      const pending = workflows.filter((item) => (item.draftVersion ?? 0) > (item.approvedVersion ?? 0));
      const inReview = pending.filter((item) => item.inReview).length;
      const drafts = items.filter((item) => item.draftAuthor !== null && isActor(identity, item.draftAuthor) &&
        (item.draftVersion ?? 0) > (item.approvedVersion ?? 0) && !item.inReview);
      setState({ data: {
        approved: [...counts.values()].reduce((sum, count) => sum + count, 0),
        byKind: [...counts].sort((a, b) => b[1] - a[1]),
        workflows: {
          approved: workflows.filter((item) => item.approvedVersion !== null).length,
          inReview, drafts: pending.length - inReview,
        },
        drafts,
        more: after !== null,
      } });
    };
    load().catch(() => { if (!signal.aborted) setState({ error: true }); });
    return () => controller.abort();
  }, [identity]);
  return state;
};

/** Open Changes a reviewer can act on: everyone's but their own. */
const awaitingReview = (changes: ChangeSummary[], identity: Identity) =>
  changes.filter((change) => change.status === "open" && !isActor(identity, change.author));

/** The primary slot never changes identity: a reviewer's waits as a placeholder until the queue is known. */
const DashboardActions = ({ identity, queue }: { identity: Identity; queue: number | undefined }) => {
  const reviewer = isReviewer(identity);
  const waiting = reviewer && queue === undefined;
  const leads = queue !== undefined && queue > 0;
  return <div className="actions">
    {waiting && <Skeleton className="dashboard-action-skeleton" aria-hidden="true" />}
    {leads && <a className={buttonVariants()} href={links.changeList("open")}>
      <GitPullRequest aria-hidden="true" />Review {plural(queue, "change")}
    </a>}
    {canAuthor(identity) && <a className={buttonVariants({ variant: waiting || leads ? "outline" : "default" })} href={links.newDraft}>
      <Plus aria-hidden="true" />New draft
    </a>}
  </div>;
};

export const Dashboard = ({ identity }: { identity: Identity }) => {
  const { state, reload } = useResource<{ changes: ChangeSummary[] }>("/changes");
  const catalog = useCatalogSummary(identity);
  const changes = "data" in state ? state.data.changes : undefined;
  const queue = !isReviewer(identity) ? 0 : changes && awaitingReview(changes, identity).length;
  return <>
    <PageHeading title="Dashboard" action={<DashboardActions identity={identity} queue={"error" in state ? 0 : queue} />} />
    {"error" in state
      ? <Failure error={state.error} retry={reload} collection fallback="Couldn't load changes." />
      : <div className="dashboard-body" data-reviewer={isReviewer(identity) || undefined} aria-busy={changes ? undefined : true}>
        {!changes && <p className="sr-only" role="status">Loading dashboard…</p>}
        <DashboardSummary changes={changes} identity={identity} catalog={catalog} />
        <div className="dashboard-personal">
          {isReviewer(identity) && <WaitingForReview changes={changes} identity={identity} />}
          {canAuthor(identity) && <YourDrafts catalog={catalog} />}
        </div>
        {isReviewer(identity) ? <RecentlyDecided changes={changes} /> : <YourChanges identity={identity} />}
      </div>}
  </>;
};

const SummaryItem = ({ id, label, value, detail, link, busy, tone, lead }: {
  id: string; tone?: "sage"; lead?: boolean; label: string; value: string | undefined; detail?: string;
  link: { href: string; label: string }; busy?: boolean;
}) => (
  <div className="summary-item" data-tone={tone} data-lead={lead || undefined} aria-busy={busy || undefined}>
    <h2 id={id} className="summary-label">{label}</h2>
    {value === undefined
      ? <p className="summary-value skeleton-line"><Skeleton style={{ inlineSize: "8rem" }} /></p>
      : <p className="summary-value">{value}</p>}
    <p className="summary-detail">{detail}</p>
    <a className="summary-link" href={link.href} aria-describedby={id}><span className="summary-link-text">{link.label}</span><ChevronRight size={14} aria-hidden="true" /></a>
  </div>
);

type CatalogState = ReturnType<typeof useCatalogSummary>;
const isReviewer = (identity: Identity) => identity.role === "maintainer" || identity.role === "admin";

const DashboardSummary = ({ changes, identity, catalog }: { changes: ChangeSummary[] | undefined; identity: Identity; catalog: CatalogState }) => {
  const open = changes?.filter(({ status }) => status === "open");
  const reviewer = isReviewer(identity);
  const yours = open?.filter((change) => isActor(identity, change.author)).length ?? 0;
  const awaiting = (open?.length ?? 0) - yours;
  const lead = reviewer && awaiting > 0;
  const summary = "data" in catalog ? catalog.data : undefined;
  const more = summary?.more ? "+" : "";
  const kinds = summary?.byKind.slice(0, 3).map(([kind, count]) => plural(count, ...kindPlurals[kind])) ?? [];
  const otherKinds = summary?.byKind.slice(3).reduce((sum, [, count]) => sum + count, 0) ?? 0;
  if (otherKinds) kinds.push(`${otherKinds}\xa0other`);
  const flows = summary?.workflows;
  const flowDetail = flows && [
    flows.inReview && `${flows.inReview} in review`, flows.drafts && plural(flows.drafts, "draft"),
  ].filter(Boolean).join(" · ");
  const failed = "error" in catalog ? "Couldn't load the catalog." : undefined;
  return <section className="panel dashboard-summary" aria-label="Summary">
    <SummaryItem id="summary-review" label="Review queue" lead={lead} busy={!open}
      value={open && (lead ? `${awaiting}\xa0awaiting your review` : plural(open.length, "open change"))}
      detail={open && (open.length === 0 ? "Nothing is waiting for review." : lead ? `${open.length} open in total`
        : reviewer ? undefined : `${yours} submitted by you`)}
      link={{ href: links.changeList("open"), label: "View open changes" }} />
    <SummaryItem id="summary-standards" tone="sage" label="Reaching agents today" busy={"loading" in catalog}
      value={failed ?? (summary && (summary.approved ? `${summary.approved}${more} approved` : "None approved yet"))}
      detail={kinds.join(" · ")} link={{ href: links.standards, label: "View all standards" }} />
    <SummaryItem id="summary-workflows" label="Workflows" busy={"loading" in catalog}
      value={failed ?? (flows && (flows.approved ? `${flows.approved}${more} approved` : "None approved yet"))}
      detail={flowDetail || undefined} link={{ href: links.workflows, label: "View workflows" }} />
  </section>;
};

/** Three rows at the record height, standing in for a panel's list while its Changes load. */
const RecordsSkeleton = ({ badge = false }: { badge?: boolean }) => <ul className="records" aria-hidden="true">
  {[0, 1, 2].map((row) => <li className="record" key={row}>
    <div className="record-primary">
      <span className="skeleton-line"><Skeleton style={{ inlineSize: row % 2 ? "9rem" : "12rem" }} /></span>
      <span className="skeleton-line"><Skeleton style={{ inlineSize: "6rem" }} /></span>
    </div>
    {badge && <Skeleton className="skeleton-badge" />}
  </li>)}
</ul>;

const WaitingForReview = ({ changes, identity }: { changes: ChangeSummary[] | undefined; identity: Identity }) => {
  const waiting = changes && awaitingReview(changes, identity)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return <section className="panel panel-flush dashboard-personal-panel" aria-labelledby="dashboard-waiting"
    data-empty={waiting?.length === 0 || undefined} aria-busy={waiting ? undefined : true}>
    <div className="row-between panel-flush-head">
      <h2 id="dashboard-waiting" className="section-heading">Waiting for your review</h2>
      <a className="detail-link" href={links.changeList("open")}>View all<ChevronRight size={14} aria-hidden="true" /></a>
    </div>
    {!waiting ? <RecordsSkeleton /> : waiting.length ? <ul className="records">
      {waiting.slice(0, panelLimit).map((change) => <li className="record row-link" key={change.id}>
        <div className="record-primary">
          <a className="row-target" href={links.change(change.id, "open")}>{visibleText(change.title)}</a>
          <small className="muted">{visibleText(change.author)} · <ListDate iso={change.createdAt} /></small>
        </div>
      </li>)}
    </ul> : <p className="panel-flush-body muted">Nothing is waiting for your review.</p>}
  </section>;
};

const YourDrafts = ({ catalog }: { catalog: CatalogState }) => {
  const drafts = "data" in catalog ? catalog.data.drafts : undefined;
  return <section className="panel panel-flush dashboard-personal-panel dashboard-drafts" aria-labelledby="dashboard-drafts"
    data-empty={drafts?.length === 0 || undefined} aria-busy={"loading" in catalog || undefined}>
    <div className="row-between panel-flush-head">
      <h2 id="dashboard-drafts" className="section-heading">Your drafts</h2>
      {drafts?.length !== 0 && <a className="detail-link" href={links.submitDrafts}>Submit drafts<ChevronRight size={14} aria-hidden="true" /></a>}
    </div>
    {"error" in catalog ? <p className="panel-flush-body muted">Couldn’t load your drafts.</p>
      : !drafts ? <p className="panel-flush-body skeleton-line"><Skeleton style={{ inlineSize: "10rem" }} /></p>
      : drafts.length ? <ul className="records">
        {drafts.slice(0, panelLimit).map((item) => <li className="record row-link" key={item.key}>
          <div className="record-primary">
            <a className="row-target" href={links.item(item.key)}>{visibleText(item.summary?.trim() || item.id)}</a>
            <small className="muted">{kindNames[item.kind]} · Draft v{item.draftVersion}</small>
          </div>
        </li>)}
      </ul> : <p className="panel-flush-body muted">You have no unsubmitted drafts.</p>}
    {drafts && drafts.length > panelLimit && <p className="panel-flush-body muted">and {drafts.length - panelLimit} more</p>}
  </section>;
};

/** When a closed Change was approved or rejected; a server that doesn't report it falls back to the submission time. */
const decidedAt = (change: ChangeSummary) => change.reviewedAt ?? change.createdAt;

const ChangeRecords = ({ changes, byline = true, decided = false }: { changes: ChangeSummary[]; byline?: boolean; decided?: boolean }) => <ul className="records">
  {changes.map((change) => <li className="record row-link" key={change.id}>
    <div className="record-primary">
      <a className="row-target" href={links.change(change.id)}>{visibleText(change.title)}</a>
      <small className="muted">{byline && <>{visibleText(change.author)} · </>}{decided ? <>Decided <ListDate iso={decidedAt(change)} /></>
        : <ListDate iso={change.createdAt} />}</small>
    </div>
    <ChangeBadge status={change.status} />
  </li>)}
</ul>;

/** The caller's own Changes in any status, newest first, so a member finds what happened to what they submitted. */
const YourChanges = ({ identity }: { identity: Identity }) => {
  const { state, reload } = useResource<{ changes: ChangeSummary[] }>("/changes?author=me");
  const shown = "data" in state ? state.data.changes.slice(0, panelLimit) : undefined;
  return <section className="panel panel-flush dashboard-recent" aria-labelledby="dashboard-your-changes"
    aria-busy={"loading" in state || undefined}>
    <div className="row-between panel-flush-head">
      <h2 id="dashboard-your-changes" className="section-heading">Your changes</h2>
      <a className="detail-link" href={links.changeList("yours")}>View all yours<ChevronRight size={14} aria-hidden="true" /></a>
    </div>
    {"error" in state ? <div className="panel-flush-body"><Failure error={state.error} retry={reload} collection fallback="Couldn’t load your changes." /></div>
      : !shown ? <RecordsSkeleton badge />
      : shown.length ? <ChangeRecords changes={shown} byline={false} />
      : <div className="panel-flush-body"><EmptyState framed={false} title="You haven’t submitted any changes."
        description="Changes you submit for review appear here, with their decisions."
        action={canAuthor(identity) && <a className={buttonVariants({ variant: "outline" })} href={links.newDraft}>
          <Plus aria-hidden="true" />New draft
        </a>} /></div>}
  </section>;
};

/** Reviewers already see the open Changes in their queue, so this list shows what was decided, latest decision first. */
const RecentlyDecided = ({ changes }: { changes: ChangeSummary[] | undefined }) => {
  const shown = changes?.filter((change) => change.status !== "open")
    .sort((a, b) => decidedAt(b).localeCompare(decidedAt(a))).slice(0, panelLimit);
  return <section className="panel panel-flush dashboard-recent" aria-labelledby="dashboard-recent-changes" aria-busy={shown ? undefined : true}>
    <div className="row-between panel-flush-head">
      <h2 id="dashboard-recent-changes" className="section-heading">Recently decided</h2>
      <a className="detail-link" href={links.changeList("all")}>View all changes<ChevronRight size={14} aria-hidden="true" /></a>
    </div>
    {!shown ? <RecordsSkeleton badge /> : shown.length ? <ChangeRecords changes={shown} decided /> : <div className="panel-flush-body"><EmptyState framed={false}
      title="No changes have been decided yet." description="Approved and rejected changes appear here." /></div>}
  </section>;
};
