import { useEffect, useState } from "react";
import { Boxes, GitPullRequest, History, Plus, Workflow } from "lucide-react";
import { links } from "../../app/routes.ts";
import { canAuthor, isActor, itemPath, request } from "../../shared/api/authoring.ts";
import type { ChangeSummary, Identity, ItemDetail, ItemPage, ItemSummary, Kind } from "../../shared/api/authoring.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { displayDate, visibleText } from "../../shared/text.ts";
import { Failure, Loading } from "../../shared/ui/feedback.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { buttonVariants, Skeleton } from "../../shared/ui/primitives.tsx";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { ChangeBadge } from "../changes/ChangeBadge.tsx";

/** The summary reads at most this many catalog pages; a larger catalog shows its count with a "+". */
const pageLimit = 20;
const detailConcurrency = 4;

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const kindPlurals = {
  rule: ["Rule", "Rules"], agent: ["Agent Profile", "Agent Profiles"], stack: ["Stack", "Stacks"], kit: ["Kit", "Kits"],
  project: ["Project", "Projects"], settings: ["Settings", "Settings"], fixture: ["Fixture", "Fixtures"],
  workflow: ["Workflow", "Workflows"], skill: ["Skill", "Skills"], template: ["Template", "Templates"],
} satisfies Record<Kind, [string, string]>;

type CatalogSummary = {
  /** Approved standards other than workflows, which the summary counts on their own. */
  approved: number;
  byKind: [Kind, number][];
  workflows: { approved: number; inReview: number; drafts: number; unknown: number };
  more: boolean;
};

/** Counts the approved catalog from the list API, then checks which unapproved workflow drafts are in review. */
const useCatalogSummary = () => {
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
      const reviews: (boolean | undefined)[] = [];
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(detailConcurrency, pending.length) }, async () => {
        while (next < pending.length && !signal.aborted) {
          const index = next++;
          try {
            reviews[index] = (await request<ItemDetail>(itemPath(pending[index]!.key), { signal })).review !== null;
          } catch {
            reviews[index] = undefined;
          }
        }
      }));
      if (signal.aborted) return;
      const inReview = reviews.filter((review) => review === true).length;
      const drafts = reviews.filter((review) => review === false).length;
      setState({ data: {
        approved: [...counts.values()].reduce((sum, count) => sum + count, 0),
        byKind: [...counts].sort((a, b) => b[1] - a[1]),
        workflows: {
          approved: workflows.filter((item) => item.approvedVersion !== null).length,
          inReview, drafts, unknown: pending.length - inReview - drafts,
        },
        more: after !== null,
      } });
    };
    load().catch(() => { if (!signal.aborted) setState({ error: true }); });
    return () => controller.abort();
  }, []);
  return state;
};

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
      ? <Failure error={state.error} retry={reload} collection fallback="Couldn't load changes." /> : <>
        <DashboardSummary changes={state.data.changes} identity={identity} />
        <RecentChanges changes={state.data.changes} identity={identity} />
      </>}
  </>;
};

const SummaryItem = ({ id, icon: Icon, label, value, detail, link, busy }: {
  id: string; icon: typeof Boxes; label: string; value: string | undefined; detail?: string;
  link: { href: string; label: string }; busy?: boolean;
}) => (
  <div className="summary-item" aria-busy={busy || undefined}>
    <h2 id={id} className="summary-label"><Icon size={16} aria-hidden="true" />{label}</h2>
    {value === undefined
      ? <p className="summary-value skeleton-line"><Skeleton style={{ inlineSize: "8rem" }} /></p>
      : <p className="summary-value">{value}</p>}
    <p className="summary-detail">{detail}</p>
    <a className="summary-link" href={link.href} aria-describedby={id}>{link.label}</a>
  </div>
);

const DashboardSummary = ({ changes, identity }: { changes: ChangeSummary[]; identity: Identity }) => {
  const catalog = useCatalogSummary();
  const open = changes.filter(({ status }) => status === "open");
  const reviewer = identity.role === "maintainer" || identity.role === "admin";
  const yours = open.filter((change) => isActor(identity, change.author)).length;
  const summary = "data" in catalog ? catalog.data : undefined;
  const more = summary?.more ? "+" : "";
  const kinds = summary?.byKind.slice(0, 3).map(([kind, count]) => `${count} ${kindPlurals[kind][count === 1 ? 0 : 1]}`) ?? [];
  const otherKinds = summary?.byKind.slice(3).reduce((sum, [, count]) => sum + count, 0) ?? 0;
  if (otherKinds) kinds.push(`${otherKinds} other`);
  const flows = summary?.workflows;
  const flowDetail = flows && [
    flows.inReview && `${flows.inReview} in review`, flows.drafts && plural(flows.drafts, "draft"),
    flows.unknown && plural(flows.unknown, "unapproved draft"),
  ].filter(Boolean).join(" · ");
  const failed = "error" in catalog ? "Couldn't load the catalog." : undefined;
  return <section className="panel dashboard-summary" aria-label="Summary">
    <SummaryItem id="summary-review" icon={GitPullRequest} label="Review queue" value={plural(open.length, "open change")}
      detail={open.length === 0 ? "Nothing is waiting for review." : reviewer
        ? `${open.length - yours} awaiting your review` : `${yours} submitted by you`}
      link={{ href: links.changeList("open"), label: "View open changes" }} />
    <SummaryItem id="summary-standards" icon={Boxes} label="Approved standards" busy={"loading" in catalog}
      value={failed ?? (summary && (summary.approved ? `${summary.approved}${more} approved` : "None approved yet"))}
      detail={kinds.join(" · ")} link={{ href: links.standards, label: "View all standards" }} />
    <SummaryItem id="summary-workflows" icon={Workflow} label="Workflows" busy={"loading" in catalog}
      value={failed ?? (flows && (flows.approved ? `${flows.approved}${more} approved` : "None approved yet"))}
      detail={flowDetail || undefined} link={{ href: links.workflows, label: "View workflows" }} />
  </section>;
};

const RecentChanges = ({ changes, identity }: { changes: ChangeSummary[]; identity: Identity }) => (
  <section className="panel panel-flush dashboard-recent" aria-labelledby="dashboard-recent-changes">
    <div className="row-between panel-flush-head">
      <h2 id="dashboard-recent-changes" className="section-heading"><History size={16} aria-hidden="true" />Recent changes</h2>
      <a className="detail-link" href={links.changes}>View all changes</a>
    </div>
    {changes.length ? <ul className="records">
      {changes.slice(0, 5).map((change) => <li className="record row-link" key={change.id}>
        <div className="record-primary">
          <a className="row-target" href={links.change(change.id)}>{visibleText(change.title)}</a>
          <small className="muted">{visibleText(change.author)} · <time dateTime={change.createdAt}>{displayDate(change.createdAt)}</time></small>
        </div>
        <ChangeBadge status={change.status} />
      </li>)}
    </ul> : <div className="panel-flush-body"><EmptyState framed={false} icon={History} title="No changes have been submitted yet."
      description="Changes appear here once someone submits a draft for review."
      action={canAuthor(identity) && <a className={buttonVariants({ variant: "outline" })} href={links.newDraft}>
        <Plus aria-hidden="true" />New draft
      </a>} /></div>}
  </section>
);
