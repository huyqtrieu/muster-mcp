import { providers } from "@std/core/providers";
import { Menu } from "@base-ui/react/menu";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { EllipsisVertical, Plus, RotateCcw, Workflow } from "lucide-react";
import { canAuthor, itemPath, request } from "../../shared/api/authoring.ts";
import type { Identity, ItemDetail, ItemPage, ItemSummary } from "../../shared/api/authoring.ts";
import { links } from "../../app/routes.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { displayDate, visibleText } from "../../shared/text.ts";
import { Failure } from "../../shared/ui/feedback.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { Badge, Button, buttonVariants, ChoiceSelect, Skeleton } from "../../shared/ui/primitives.tsx";
import { SearchField } from "../../shared/ui/search-field.tsx";
import { DownloadDialog } from "./DownloadConfiguration.tsx";
import { browserDraftKey, importBrowserDraft } from "./examples.ts";
import "./workflows.css";

/** Details (steps, providers, review state) load for this many rows of each page; further rows list without them. */
const detailLimit = 50;
const detailConcurrency = 6;

type Status = "draft" | "review" | "approved";
type StatusFilter = Status | "all";
type Sort = "updated" | "name";
type Detail = ItemDetail | "failed";
type Row = {
  summary: ItemSummary;
  detail: Detail | undefined;
  name: string;
  status: { kind: Status; label: string } | null;
  stepCount: number | null;
  providerIds: string[];
  updated: string | null;
};

const statusOptions = [
  { value: "all", label: "All statuses" }, { value: "draft", label: "Draft" },
  { value: "review", label: "In review" }, { value: "approved", label: "Approved" },
] as const satisfies readonly { value: StatusFilter; label: string }[];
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
  const status = draft > approved
    ? loaded?.review ? { kind: "review" as const, label: "In review" } : { kind: "draft" as const, label: `Draft v${draft}` }
    : approved ? { kind: "approved" as const, label: `Approved v${approved}` } : null;
  return {
    summary, detail, status,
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

export const WorkflowList = ({ identity }: { identity: Identity }) => {
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");
  const [selectedProviders, setSelectedProviders] = useState<readonly string[]>([]);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [sort, setSort] = useState<Sort>("updated");
  const path = listPath(applied);
  const { state, reload, stale } = useResource<ItemPage>(path);
  const firstPage = "data" in state ? state.data : undefined;
  /** `starts` holds where each loaded page begins in `page.items`, so every page gets its own share of details. */
  const [more, setMore] = useState<{ firstPage: ItemPage; page: ItemPage; starts: number[]; busy: boolean; error?: unknown }>();
  const current = more?.firstPage === firstPage ? more : undefined;
  const page = current?.page ?? firstPage;
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, [firstPage]);

  const loadMore = async () => {
    if (!firstPage || !page?.next || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const starts = current?.starts ?? [0];
    setMore({ firstPage, page, starts, busy: true });
    try {
      const next = await request<ItemPage>(listPath(applied, page.next), { signal: controller.signal });
      if (!controller.signal.aborted) {
        const items = [...new Map([...page.items, ...next.items].map((item) => [item.key, item])).values()];
        setMore({ firstPage, page: { items, next: next.next }, starts: [...starts, page.items.length], busy: false });
      }
    } catch (error) {
      if (!controller.signal.aborted) setMore({ firstPage, page, starts, busy: false, error });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  };

  // A new search keeps the previous rows in place, dimmed, until its own arrive.
  const listed = page ?? ("loading" in state ? stale : undefined);
  const refreshing = !page && listed !== undefined;
  const items = listed?.items ?? [];
  const starts = current?.starts ?? [0];
  const detailKeys = starts.flatMap((start, i) =>
    items.slice(start, Math.min(start + detailLimit, starts[i + 1] ?? items.length)).map((item) => item.key));
  const details = useDetails(detailKeys);
  const withDetails = useMemo(() => new Set(detailKeys), [detailKeys.join("\n")]);
  const rows = useMemo(() => items.map((item) => toRow(item, details.get(item.key))), [items, details]);
  const shown = useMemo(() => {
    const matching = rows.filter((row) =>
      (status === "all" || row.status?.kind === status) &&
      selectedProviders.every((id) => row.providerIds.includes(id)));
    // Rows still waiting for details sort last, in the order the server returned them.
    return matching.sort((a, b) => sort === "name" ? a.name.localeCompare(b.name)
      : (b.updated ?? "").localeCompare(a.updated ?? ""));
  }, [rows, status, selectedProviders, sort]);

  const filtered = status !== "all" || selectedProviders.length > 0;
  const searching = applied !== "";
  const busy = current?.busy ?? false;
  const newWorkflow = canAuthor(identity) && <a className={buttonVariants()} href={links.newWorkflow}>
    <Plus aria-hidden="true" />New workflow
  </a>;
  const clearFilters = () => { setStatus("all"); setSelectedProviders([]); };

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
    <PageHeading title="Workflows" action={newWorkflow || undefined} />
    <p className="muted">Team workflows chain agent steps and review gates. This screen doesn’t start agent sessions.</p>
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
      <SearchField label="Search workflows" value={query} placeholder="Name or ID" applied={applied}
        pending={"loading" in state} onValueChange={setQuery} onSearch={setApplied} />
      <div className="workflow-selects">
        <ChoiceSelect<StatusFilter> label="Status" value={status} options={statusOptions} onValueChange={setStatus} />
        <ChoiceSelect<Sort> label="Sort" value={sort} options={sortOptions} onValueChange={setSort} />
      </div>
      <div className="catalog-filter-row">
        <span className="catalog-filter-label" id="workflow-providers-label">Providers</span>
        <div className="kind-segments" role="group" aria-labelledby="workflow-providers-label">
          {providerIds.map((id) => <label key={id} className="kind-segment">
            <input type="checkbox" checked={selectedProviders.includes(id)} onChange={(event) =>
              setSelectedProviders((previous) => event.target.checked ? [...previous, id] : previous.filter((entry) => entry !== id))} />
            {providers[id].label}
          </label>)}
        </div>
        {filtered && <Button variant="ghost" type="button" className="catalog-clear" aria-label="Clear filters" onClick={clearFilters}>
          <RotateCcw aria-hidden="true" />Clear
        </Button>}
      </div>
    </form>
    <p className="catalog-result-status" role="status" aria-atomic="true">
      {page ? `${shown.length} ${shown.length === 1 ? "workflow" : "workflows"} shown. ${page.next ? "More results available." : "No more results."}`
        : "loading" in state ? "Loading workflows…" : ""}
    </p>
    {"loading" in state && !listed && <WorkflowSkeleton />}
    {"error" in state && <Failure error={state.error} retry={reload} collection fallback="Couldn't load workflows." />}
    {listed && (shown.length === 0 ? <div className="empty panel">
      <span className="catalog-icon"><Workflow size={17} aria-hidden="true" /></span>
      {rows.length === 0 && !searching ? <>
        <p>No workflows yet. Start from an example.</p>
        {newWorkflow}
      </> : <>
        <p>No workflows match these filters.</p>
        <Button type="button" variant="outline" onClick={() => { clearFilters(); setQuery(""); setApplied(""); }}>Clear filters</Button>
      </>}
    </div> : <div className="workflow-records" aria-busy={busy || refreshing} data-refreshing={refreshing || undefined}>
      <div className="workflow-table-heading" aria-hidden="true">
        <span>Name</span><span>Steps</span><span>Providers</span><span>Status</span><span>Updated</span><span />
      </div>
      <ul className="workflow-list" aria-label="Workflows">
        {shown.map((row) => <WorkflowRow key={row.summary.key} row={row} detailed={withDetails.has(row.summary.key)}
          canDuplicate={canAuthor(identity)} />)}
      </ul>
    </div>)}
    {current && "error" in current && <Failure error={current.error} retry={() => void loadMore()}
      fallback="Couldn't load more workflows." />}
    {page?.next && !(current && "error" in current) && <div><Button type="button" variant="outline" disabled={busy}
      onClick={() => void loadMore()}>{busy ? "Loading more…" : "Load more"}</Button></div>}
  </>;
};

/** Placeholder rows in the list's own frame, so the first results replace them without moving the page. */
const WorkflowSkeleton = () => (
  <div className="workflow-records workflow-skeleton" aria-hidden="true">
    <div className="workflow-table-heading">
      <span>Name</span><span>Steps</span><span>Providers</span><span>Status</span><span>Updated</span><span />
    </div>
    <ul className="workflow-list">
      {["52%", "68%", "40%"].map((width) => <li key={width} className="workflow-row">
        <span className="workflow-name">
          <strong className="skeleton-line"><Skeleton style={{ inlineSize: width }} /></strong>
          <small className="skeleton-line"><Skeleton style={{ inlineSize: "8rem" }} /></small>
        </span>
        <span className="skeleton-line"><Skeleton style={{ inlineSize: "3rem" }} /></span>
        <span className="workflow-providers"><Skeleton className="skeleton-badge" /></span>
        <span className="workflow-status"><Skeleton className="skeleton-badge" /></span>
        <span className="skeleton-line"><Skeleton style={{ inlineSize: "6rem" }} /></span>
        <span />
      </li>)}
    </ul>
  </div>
);

/** `detailed` rows load their details; the rest, past the first rows of a page, show that they weren't loaded. */
const WorkflowRow = ({ row, detailed, canDuplicate }: { row: Row; detailed: boolean; canDuplicate: boolean }) => {
  const { summary, detail } = row;
  const loading = detail === undefined && detailed;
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
        : <span className="muted" title={detail === undefined ? `Details load for the first ${detailLimit} workflows of each page.` : undefined}>
          {detail === undefined ? "Not loaded" : "Details unavailable"}
        </span>}
    </span>
    <span className="workflow-providers">
      {row.providerIds.map((id) => <Badge key={id}>{providerLabel(id)}</Badge>)}
    </span>
    <span className="workflow-status">
      {row.status && <Badge variant={row.status.kind === "approved" ? "approved" : row.status.kind === "draft" ? "draft" : "secondary"}>
        {row.status.label}
      </Badge>}
    </span>
    <span className="workflow-updated">
      {row.updated && <time dateTime={row.updated}>{displayDate(row.updated)}</time>}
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
