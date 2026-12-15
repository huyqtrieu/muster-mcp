import { providers } from "@std/core/providers";
import { Menu } from "@base-ui/react/menu";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { EllipsisVertical, Plus, RotateCcw, X } from "lucide-react";
import { canAuthor, itemPath, request } from "../../shared/api/authoring.ts";
import type { Identity, ItemDetail, ItemPage, ItemSummary } from "../../shared/api/authoring.ts";
import { links } from "../../app/routes.ts";
import { maxListRows, useAllPages } from "../../shared/hooks/use-all-pages.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { pageSize, paginate } from "../../shared/ui/paginate.ts";
import { Pagination } from "../../shared/ui/pagination.tsx";
import { visibleText } from "../../shared/text.ts";
import { ListDate } from "../../shared/ui/list-date.tsx";
import { Failure } from "../../shared/ui/feedback.tsx";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { Badge, Button, buttonVariants, ChoiceSelect, Skeleton } from "../../shared/ui/primitives.tsx";
import { VersionState } from "../../shared/standards/version-state.tsx";
import { SearchField } from "../../shared/ui/search-field.tsx";
import { reviewStatus, type ReviewStatus, type StatusFilter } from "../../shared/standards/review-status.ts";
import { StatusSegments } from "../../shared/standards/status-filter.tsx";
import { FilterPopover } from "../catalog/ClassificationFilter.tsx";
import { DownloadDialog } from "./DownloadConfiguration.tsx";
import { browserDraftKey, importBrowserDraft } from "./examples.ts";
import "./workflows.css";

const detailConcurrency = 6;

type Sort = "updated" | "name";
type Detail = ItemDetail | "failed";
type Row = {
  summary: ItemSummary;
  detail: Detail | undefined;
  name: string;
  status: ReviewStatus | null;
  approvedVersion: number | undefined;
  /** The draft ahead of the approved version, if there is one. */
  draftVersion: number | undefined;
  inReview: boolean;
  stepCount: number | null;
  providerIds: string[];
  updated: string | null;
};

const sortOptions = [
  { value: "updated", label: "Updated, newest first" }, { value: "name", label: "Name" },
] as const satisfies readonly { value: Sort; label: string }[];
const providerIds = Object.keys(providers) as (keyof typeof providers)[];
const providerLabel = (id: string) => visibleText(Object.hasOwn(providers, id) ? providers[id as keyof typeof providers].label : id);

const listPath = (query: string, after?: string) => {
  const params = new URLSearchParams({ kind: "workflow" });
  if (query) params.set("q", query);
  if (after !== undefined) params.set("after", after);
  return `/items?${params}`;
};

const toRow = (summary: ItemSummary, detail: Detail | undefined): Row => {
  const approved = summary.approvedVersion ?? 0;
  const draft = summary.draftVersion ?? 0;
  const loaded = typeof detail === "object" ? detail : undefined;
  const latest = loaded?.draft ?? loaded?.approved;
  const item = latest?.item.kind === "workflow" ? latest.item : undefined;
  const inReview = draft > approved && Boolean(loaded?.review);
  // The status filter reads the proposed state: a draft ahead of the approved version is what's being worked on.
  const status = reviewStatus(approved, draft, inReview);
  return {
    summary, detail, status, inReview,
    approvedVersion: approved || undefined,
    draftVersion: draft > approved ? draft : undefined,
    name: item ? visibleText(item.name) : visibleText(summary.id),
    stepCount: item?.steps.length ?? null,
    providerIds: [...new Set(item?.steps.flatMap((step) => step.agent ? [step.agent.provider] : []))],
    updated: latest?.createdAt ?? null,
  };
};

/** The name of the format 1 configuration the earlier Workflows screen kept in this browser, if there is one. */
const browserDraftName = (email: string) => {
  try {
    const raw = window.localStorage.getItem(browserDraftKey(email));
    return raw === null ? undefined : importBrowserDraft(raw).name;
  } catch {
    return undefined;
  }
};

/** Fetches each row's detail once, a few at a time, so the list renders before every detail has arrived. */
const useDetails = (keys: readonly string[]) => {
  const [details, setDetails] = useState<ReadonlyMap<string, Detail>>(() => new Map());
  const requested = useRef(new Set<string>());
  const settled = useRef(new Set<string>());
  const wanted = keys.join("\n");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const started = wanted.split("\n").filter((key) => key && !requested.current.has(key));
    for (const key of started) requested.current.add(key);
    let next = 0;
    const work = async () => {
      while (next < started.length && !signal.aborted) {
        const key = started[next++]!;
        let result: Detail;
        try {
          result = await request<ItemDetail>(itemPath(key), { signal });
        } catch {
          if (signal.aborted) return;
          result = "failed";
        }
        settled.current.add(key);
        setDetails((previous) => new Map(previous).set(key, result));
      }
    };
    for (let worker = 0; worker < Math.min(detailConcurrency, started.length); worker++) void work();
    return () => {
      controller.abort();
      for (const key of started) if (!settled.current.has(key)) requested.current.delete(key);
    };
  }, [wanted]);
  return details;
};

export const WorkflowList = ({ identity, page: requestedPage, status }: { identity: Identity; page: number; status: StatusFilter }) => {
  const [query, setQuery] = useState("");
  const [applied, setAppliedQuery] = useState("");
  const [selectedProviders, setSelectedProvidersState] = useState<readonly string[]>([]);
  const [sort, setSortOrder] = useState<Sort>("updated");
  // Any change to the search or filters starts again from the first page.
  const firstPageAgain = () => { if (requestedPage > 1) window.location.replace(links.workflowList(undefined, status)); };
  const setApplied = (next: string) => { setAppliedQuery(next); firstPageAgain(); };
  const setSelectedProviders = (next: readonly string[] | ((previous: readonly string[]) => readonly string[])) => {
    setSelectedProvidersState(next); firstPageAgain();
  };
  // The status lives in the address, so a filtered list can be shared and Back returns to it.
  const setStatus = (next: StatusFilter) => { window.location.hash = links.workflowList(undefined, next); };
  const setSort = (next: Sort) => { setSortOrder(next); firstPageAgain(); };
  const path = listPath(applied);
  const { state, reload, stale } = useResource<ItemPage>(path);
  const firstPage = "data" in state ? state.data : undefined;
  // Every cursor page for the search is read, then the rows are paged locally.
  const all = useAllPages(firstPage, (after) => listPath(applied, after));

  // A new search keeps the previous rows in place, dimmed, until its own arrive.
  const listed = firstPage ? { items: all.items ?? firstPage.items } : "loading" in state ? stale : undefined;
  const refreshing = !firstPage && listed !== undefined;
  const items = listed?.items ?? [];
  // The status, providers, steps and update date all come from each row's detail, and the filters and both sorts depend on
  // them, so every listed row (at most 2,000, a few at a time) loads its detail rather than only the rows on screen.
  const detailKeys = useMemo(() => items.map((item) => item.key), [items]);
  const details = useDetails(detailKeys);
  const detailsPending = detailKeys.some((key) => !details.has(key));
  const rows = useMemo(() => items.map((item) => toRow(item, details.get(item.key))), [items, details]);
  const shown = useMemo(() => {
    const matching = rows.filter((row) =>
      (status === "" || row.status === status) &&
      (selectedProviders.length === 0 || selectedProviders.some((id) => row.providerIds.includes(id))));
    // Rows whose details haven't arrived yet sort last, in the order the server returned them.
    return matching.sort((a, b) => sort === "name" ? a.name.localeCompare(b.name)
      : (b.updated ?? "").localeCompare(a.updated ?? ""));
  }, [rows, status, selectedProviders, sort]);

  const filtered = status !== "" || selectedProviders.length > 0;
  const searching = applied !== "";
  // An emptied list offers its own single Clear filters, so the toolbar's steps aside.
  const emptyResult = !!listed && shown.length === 0 && (rows.length > 0 || searching);
  const busy = all.busy;
  const paged = paginate(shown, requestedPage);
  const newWorkflow = canAuthor(identity) && <a className={buttonVariants()} href={links.newWorkflow}>
    <Plus aria-hidden="true" />New workflow
  </a>;
  // With no workflows at all, the empty state offers New workflow, so the heading's steps aside: one primary action.
  const firstRun = !!listed && rows.length === 0 && !searching;
  const clearFilters = () => { if (status) setStatus(""); setSelectedProviders([]); };
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const toggleProvider = (id: string, on: boolean) =>
    setSelectedProviders((previous) => on ? [...previous.filter((entry) => entry !== id), id] : previous.filter((entry) => entry !== id));

  const [browserDraft, setBrowserDraft] = useState(() => canAuthor(identity) ? browserDraftName(identity.email) : undefined);
  const importHeading = useId();
  const dismissBrowserDraft = () => {
    try {
      window.localStorage.removeItem(browserDraftKey(identity.email));
    } catch { /* storage unavailable */ }
    setBrowserDraft(undefined);
    document.getElementById("content")?.focus({ preventScroll: true });
  };

  return <>
    <PageHeading title="Workflows" action={!firstRun && newWorkflow || undefined} />
    <p className="page-note">Team workflows chain agent steps and review gates. This screen doesn’t start agent sessions.</p>
    {browserDraft !== undefined && <section className="notice workflow-import" aria-labelledby={importHeading}>
      <h2 id={importHeading}>Import your browser configuration as a workflow</h2>
      <p>This browser kept “{visibleText(browserDraft)}” from the earlier Workflows screen. Importing opens it as a Plan, implement,
        review workflow with the same clients and Role, ready to name and save. Importing or dismissing removes it from this browser.</p>
      <div className="actions">
        <a className={buttonVariants({ variant: "outline" })} href={links.importWorkflow}>Import</a>
        <Button type="button" variant="ghost" onClick={dismissBrowserDraft}>Dismiss</Button>
      </div>
    </section>}
    <form className="workflow-toolbar" role="search" aria-label="Workflow filters" onSubmit={(event) => {
      event.preventDefault();
      setApplied(query.trim());
    }}>
      <SearchField label="Search workflows" hideLabel value={query} placeholder="Name or ID" applied={applied}
        pending={"loading" in state} onValueChange={setQuery} onSearch={setApplied} />
      <div className="workflow-selects">
        <ChoiceSelect<Sort> label="Sort" value={sort} options={sortOptions} onValueChange={setSort} />
        {/* Providers is the less used filter, so it waits behind Add filter; each choice applies at once. */}
        <FilterPopover triggerRef={filterTrigger}>
          <div className="filter-options">
            <fieldset className="filter-group">
              <legend>Providers</legend>
              <div className="filter-options-list">{providerIds.map((id) => <label key={id} className="checkbox">
                <input type="checkbox" checked={selectedProviders.includes(id)} onChange={(event) => toggleProvider(id, event.target.checked)} />
                <span>{providers[id].label}</span>
              </label>)}</div>
            </fieldset>
          </div>
        </FilterPopover>
      </div>
      <p className="catalog-result-status" role="status" aria-atomic="true">
        {firstPage ? busy ? "Loading workflows…" : detailsPending ? "Loading workflow details…"
          : `${shown.length} ${shown.length === 1 ? "workflow" : "workflows"} found.`
          : "loading" in state ? "Loading workflows…" : ""}
      </p>
      <div className="catalog-filter-row">
        <span className="catalog-status-group">
          <span className="catalog-filter-label">Status</span>
          <span className="kind-tray"><StatusSegments value={status} onChange={setStatus} /></span>
        </span>
        {/* A provider chosen behind Add filter stays in sight, so an active filter is never hidden. */}
        {selectedProviders.length > 0 && <ul className="applied-filters" aria-label="Provider filters">
          {selectedProviders.map((id) => <li key={id}>
            <Button type="button" variant="outline" className="applied-filter" aria-label={`Remove ${providerLabel(id)} filter`}
              onClick={() => {
                toggleProvider(id, false);
                filterTrigger.current?.focus({ preventScroll: true });
              }}>
              {providerLabel(id)}<X aria-hidden="true" />
            </Button>
          </li>)}
        </ul>}
        {filtered && !emptyResult && <Button variant="ghost" type="button" className="catalog-clear" aria-label="Clear filters" onClick={clearFilters}>
          <RotateCcw aria-hidden="true" />Clear
        </Button>}
      </div>
    </form>
    {"loading" in state && !listed && <WorkflowSkeleton />}
    {"error" in state && <Failure error={state.error} retry={reload} collection fallback="Couldn't load workflows." />}
    {listed && (shown.length === 0 ? firstRun
      ? <EmptyState title="No workflows yet." description="Start from an example, such as plan, implement and review." action={newWorkflow || undefined} />
      : <EmptyState title="No workflows match these filters."
        action={<Button type="button" variant="outline" onClick={() => { clearFilters(); setQuery(""); setApplied(""); }}>Clear filters</Button>} /> : <div className="workflow-records" aria-busy={busy || refreshing} data-refreshing={refreshing || undefined}>
      <div className="workflow-table-heading" aria-hidden="true">
        <span>Name</span><span>Steps</span><span>Providers</span><span className="workflow-status"><span>Approved</span><span>Draft</span></span><span>Updated</span><span />
      </div>
      <ul className="workflow-list" aria-label="Workflows">
        {paged.rows.map((row) => <WorkflowRow key={row.summary.key} row={row} canDuplicate={canAuthor(identity)} />)}
      </ul>
    </div>)}
    {all.error !== undefined && <Failure error={all.error} retry={all.retry} fallback="Couldn't load more workflows." />}
    {all.capped && <p className="muted">Showing the first {maxListRows.toLocaleString("en-US")}. Refine the search to see the rest.</p>}
    {paged.pages > 1 && <Pagination {...paged} hrefFor={(next) => links.workflowList(next, status)} />}
  </>;
};

/** Placeholder rows in the list's own frame, so the first results replace them without moving the page. */
const WorkflowSkeleton = () => (
  <div className="workflow-records workflow-skeleton" aria-hidden="true">
    <div className="workflow-table-heading">
      <span>Name</span><span>Steps</span><span>Providers</span><span className="workflow-status"><span>Approved</span><span>Draft</span></span><span>Updated</span><span />
    </div>
    <ul className="workflow-list">
      {["52%", "68%", "40%"].map((width) => <li key={width} className="workflow-row">
        <span className="workflow-name">
          <strong className="skeleton-line"><Skeleton style={{ inlineSize: width }} /></strong>
          <small className="skeleton-line"><Skeleton style={{ inlineSize: "8rem" }} /></small>
        </span>
        <span className="skeleton-line"><Skeleton style={{ inlineSize: "3rem" }} /></span>
        <span className="workflow-providers"><Skeleton className="skeleton-badge" /></span>
        <span className="workflow-status"><Skeleton className="skeleton-badge" /><span /></span>
        <span className="skeleton-line"><Skeleton style={{ inlineSize: "6rem" }} /></span>
        <span />
      </li>)}
    </ul>
  </div>
);

/** Shown before the rest fold into a count, so every row keeps to one line at desktop widths. */
const shownProviders = 2;

/** The providers in step order: two chips, then a quiet count. The full list is in the title and read out in full. */
const Providers = ({ ids }: { ids: readonly string[] }) => {
  const labels = ids.map(providerLabel);
  const rest = labels.slice(shownProviders);
  return <span className="workflow-providers" title={rest.length ? labels.join(", ") : undefined}>
    {labels.slice(0, shownProviders).map((label, index) => <Badge key={ids[index]}>{label}</Badge>)}
    {rest.length > 0 && <>
      <span className="workflow-providers-more" aria-hidden="true">+{rest.length}</span>
      <span className="sr-only">and {rest.join(", ")}</span>
    </>}
  </span>;
};

const WorkflowRow = ({ row, canDuplicate }: { row: Row; canDuplicate: boolean }) => {
  const { summary, detail } = row;
  const loading = detail === undefined;
  const [downloading, setDownloading] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return <li className="workflow-row row-link">
    <span className="workflow-name">
      <a className="row-target" href={links.workflow(summary.key)}>{row.name}</a>
      <code>{visibleText(summary.key)}</code>
    </span>
    <span className="workflow-steps">
      {row.stepCount !== null ? `${row.stepCount} ${row.stepCount === 1 ? "step" : "steps"}`
        : loading ? <span className="muted"><span aria-hidden="true">…</span><span className="sr-only">Loading details</span></span>
        : <span className="muted">Details unavailable</span>}
    </span>
    <Providers ids={row.providerIds} />
    <span className="workflow-status">
      <VersionState approvedVersion={row.approvedVersion} draftVersion={row.draftVersion} inReview={row.inReview} />
    </span>
    <span className="workflow-updated">
      {row.updated && <ListDate iso={row.updated} />}
    </span>
    <Menu.Root modal={false}>
      <Menu.Trigger ref={trigger} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label={`Actions for ${row.name}`}>
        <EllipsisVertical aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="choice-positioner" positionMethod="fixed" align="end" side="bottom" sideOffset={6} collisionPadding={8}>
          <Menu.Popup className="choice-popup">
            <Menu.Item className="choice-option workflow-menu-item" render={<a href={links.workflow(summary.key)} />}>Open</Menu.Item>
            {canDuplicate && <Menu.Item className="choice-option workflow-menu-item"
              render={<a href={links.duplicateWorkflow(summary.key)} />}>Duplicate</Menu.Item>}
            <Menu.Item className="choice-option workflow-menu-item" onClick={() => setDownloading(true)}>Download configuration</Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
    {/* A row whose details loaded hands them over; any other row loads them when the dialog opens. */}
    <DownloadDialog open={downloading} onOpenChange={setDownloading} finalFocus={trigger}
      source={typeof detail === "object" ? { key: summary.key, approved: detail.approved, draft: detail.draft } : summary.key} />
  </li>;
};
