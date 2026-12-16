import { classificationSchema, type AuthoredItem } from "@std/core";
import { catalogSummaryText } from "@std/core/catalog";
import { isClassifiable } from "@std/core/classification";
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronRight, Plus, RotateCcw } from "lucide-react";
import { canAuthor, kindNames, kindPlurals } from "../../shared/api/authoring.ts";
import type { Draft, Identity, ItemPage, ItemSummary, Kind, SavedDraft } from "../../shared/api/authoring.ts";
import { Item, Version } from "./Item.tsx";
import { Button, buttonVariants, ChoiceSelect } from "../../shared/ui/primitives.tsx";
import { pageSize, paginate } from "../../shared/ui/paginate.ts";
import { Pagination } from "../../shared/ui/pagination.tsx";
import { SearchField } from "../../shared/ui/search-field.tsx";
import { SmoothTab, SmoothTabList, SmoothTabs } from "../../shared/ui/smooth-tabs.tsx";
import { catalogParams, emptyFilters, links, readRoute } from "../../app/routes.ts";
import type { CatalogFilters, CatalogRoute } from "../../app/routes.ts";
import { kindIcons } from "../../shared/standards/kind-icons.ts";
import { plural, visibleText } from "../../shared/text.ts";
import { VersionState } from "../../shared/standards/version-state.tsx";
import { reviewStatus } from "../../shared/standards/review-status.ts";
import { StatusSegments } from "../../shared/standards/status-filter.tsx";
import { Failure } from "../../shared/ui/feedback.tsx";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { JumpLink, PageHeading } from "../../shared/ui/page-heading.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { maxListRows, useAllPages } from "../../shared/hooks/use-all-pages.ts";
import { ClassificationEnabled } from "../classification/classification.ts";
import { ClassificationChips, classificationCount } from "../classification/ClassificationControls.tsx";
import { StackIcon } from "../classification/StackIcon.tsx";
import { AppliedFilters, ClassificationFilter } from "./ClassificationFilter.tsx";
import { StackRow } from "./StackRow.tsx";
import { CatalogHeading, CatalogSkeleton } from "./catalog-records.tsx";

const listPath = (filters: CatalogFilters, after?: string) => {
  const params = catalogParams(filters);
  if (after !== undefined) params.set("after", after);
  const search = params.toString();
  return search ? `/items?${search}` : "/items";
};

// The kinds people browse most get a segment each; the rest sit behind "More kinds" so the row stays one line.
const shownKinds = [
  { value: "", label: "All" }, { value: "rule", label: "Rules" }, { value: "project", label: "Projects" },
  { value: "agent", label: "Agent Profiles" },
] as const satisfies readonly { value: Kind | ""; label: string }[];
const moreKinds = [
  { value: "stack", label: "Stacks" }, { value: "kit", label: "Kits" }, { value: "settings", label: "Settings" },
  { value: "fixture", label: "Fixtures" }, { value: "skill", label: "Skills" }, { value: "template", label: "Templates" },
  { value: "command", label: "Commands" },
] as const satisfies readonly { value: Kind; label: string }[];
type MoreKind = (typeof moreKinds)[number]["value"];
/** The order of the kind groups under a chosen stack: what a stack mostly holds first, then the kind filter's order. */
const groupOrder: readonly Kind[] = [...new Set<Kind>([
  "rule", "skill", "template", "command", ...shownKinds.flatMap((option) => option.value ? [option.value] : []),
  ...moreKinds.map((option) => option.value), "workflow",
])];
const isMoreKind = (kind: Kind | ""): kind is MoreKind => moreKinds.some((option) => option.value === kind);
type VersionUpdate = { draft?: number; approved?: number };
type VersionUpdates = ReadonlyMap<string, VersionUpdate>;
const catalogListFields = (item: AuthoredItem, classificationEnabled: boolean) => ({
  summary: catalogSummaryText(item),
  classification: classificationEnabled && isClassifiable(item) ? item.classification : undefined,
});

export const StandardsWorkspace = ({ identity, mcpConnect, route }: { identity: Identity; mcpConnect: boolean; route: CatalogRoute }) => {
  const { filters } = route;
  const detail = route.view !== "library";
  const classificationEnabled = useContext(ClassificationEnabled);
  const [listRevision, setListRevision] = useState(0);
  const [versionUpdates, setVersionUpdates] = useState<VersionUpdates>(() => new Map());
  // The keys the list shows, in its order and across all its pages, so an open item can step to its neighbours.
  const [order, setOrder] = useState<readonly string[]>([]);
  const listed = useCallback((keys: readonly string[]) => setOrder((previous) =>
    previous.length === keys.length && previous.every((key, index) => key === keys[index]) ? previous : keys), []);
  // One catalog page: the kind is a filter on it, so the title stays put whatever is filtered.
  const title = "Library";
  // An empty catalog's own empty state offers New draft, so the heading's steps aside and the page has one primary action.
  const [firstRun, setFirstRun] = useState(false);
  const newDraftLink = (primary: boolean) => canAuthor(identity) && <a className={buttonVariants({ variant: primary ? "default" : "outline" })}
    href={links.newDraft}><Plus aria-hidden="true" />New draft</a>;
  const newDraft = !firstRun && newDraftLink(!detail);
  /** Typed searches replace the current history entry, so Back leaves the catalog instead of replaying keystrokes. */
  const hashFor = (filters: CatalogFilters) => route.view === "item" ? links.item(route.key, filters) :
    route.view === "version" ? links.version(route.key, route.version, filters) : links.catalog(filters);
  const navigate = (filters: CatalogFilters, replace = false) => {
    const hash = hashFor(filters);
    if (replace) window.location.replace(hash);
    else window.location.hash = hash;
  };
  const neighbor = (offset: number) => {
    if (route.view !== "item") return undefined;
    const at = order.indexOf(route.key);
    const key = at < 0 ? undefined : order[at + offset];
    return key === undefined ? undefined : links.item(key, { ...filters, page: Math.floor((at + offset) / pageSize) + 1 });
  };
  const rememberVersions = (key: string, update: VersionUpdate) => {
    setVersionUpdates((previous) => new Map(previous).set(key, { ...previous.get(key), ...update }));
  };
  const onSaved = ({ key, draft }: SavedDraft, previous: Draft) => {
    rememberVersions(key, { draft: draft.version });
    if (JSON.stringify(catalogListFields(draft.item, classificationEnabled)) !==
        JSON.stringify(catalogListFields(previous.item, classificationEnabled))) {
      setListRevision((revision) => revision + 1);
    }
  };

  return <>
    {!detail && <PageHeading title={title} action={newDraft} />}
    {detail && <JumpLink target="catalog-detail" className="detail-skip">Skip to item detail</JumpLink>}
    <div className="catalog-layout" data-detail={detail || undefined}>
      <section className="catalog-browser" aria-label="Library catalog">
        {detail && <div className="catalog-panel-heading">
          <p className="catalog-panel-title">{title}</p>{newDraft}
        </div>}
        <Standards filters={filters} activeKey={detail ? route.key : undefined} onFilter={navigate}
          pageHref={(page) => hashFor({ ...filters, page })} compact={detail}
          versionUpdates={versionUpdates} listRevision={listRevision} onListed={listed} onFirstRun={setFirstRun}
          newDraft={newDraftLink(true)} />
      </section>
      {detail && <section id="catalog-detail" className="catalog-detail" tabIndex={-1} aria-label="Item detail">
        {route.view === "item"
          ? <Item key={route.key} itemKey={route.key} identity={identity} mcpConnect={mcpConnect} filters={filters} onSaved={onSaved}
            neighbors={{ previous: neighbor(-1), next: neighbor(1) }}
            onApproved={(key, version) => rememberVersions(key, { approved: version })} />
          : <Version key={`${route.key}:${route.version}`} itemKey={route.key} version={route.version} filters={filters} />}
      </section>}
    </div>
  </>;
};

const Standards = ({ filters, activeKey, onFilter, pageHref, compact, versionUpdates, listRevision, onListed, onFirstRun, newDraft }: {
  newDraft: ReactNode; onFirstRun: (firstRun: boolean) => void; filters: CatalogFilters; activeKey?: string; onFilter: (filters: CatalogFilters, replace?: boolean) => void;
  pageHref: (page: number) => string; compact: boolean;
  versionUpdates: VersionUpdates; listRevision: number; onListed: (keys: readonly string[]) => void;
}) => {
  const path = listPath(filters);
  const { state, reload, stale } = useResource<ItemPage>(path, listRevision);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  // Whether the rows shown, after the review state filter the console applies, are none while filters are set.
  const [emptyResult, setEmptyResult] = useState(false);
  // The count line sits on the search row; the results report it.
  const [resultStatus, setResultStatus] = useState("");
  const applyFilters = (next: CatalogFilters, replace = false) => {
    // Compared with the address as well as the rendered list: a choice made before the last one's hash change has
    // rendered (arrow keys held or pressed quickly) must still navigate, or the late render would undo it.
    const latest = readRoute(window.location.hash);
    const addressed = "filters" in latest ? listPath(latest.filters) : undefined;
    const samePage = (next.page ?? 1) === (("filters" in latest ? latest.filters.page : undefined) ?? 1);
    const sameStatus = (next.status ?? "") === (("filters" in latest ? latest.filters.status : undefined) ?? "");
    if (listPath(next) === path && addressed === path && samePage && sameStatus) reload();
    else onFilter(next, replace);
  };
  const clearFilters = () => {
    (filterTrigger.current ?? searchInput.current)?.focus({ preventScroll: true });
    applyFilters(emptyFilters);
  };
  return <>
    <FilterForm path={path} filters={filters} onFilter={applyFilters} onClear={clearFilters}
      filterTrigger={filterTrigger} searchInput={searchInput} pending={"loading" in state}
      // The empty result offers its own single clear action.
      emptyResult={emptyResult} resultStatus={resultStatus} />
    <div className="catalog-results">
      <Results state={state} stale={stale} filters={filters} activeKey={activeKey} versionUpdates={versionUpdates} onClear={clearFilters} newDraft={newDraft} onListed={onListed} onFirstRun={onFirstRun} onEmpty={setEmptyResult} onStatus={setResultStatus}
        pageHref={pageHref} compact={compact}
        retry={() => {
          searchInput.current?.focus({ preventScroll: true });
          reload();
        }} />
    </div>
  </>;
};

const FilterForm = ({ path, filters, onFilter, onClear, filterTrigger, searchInput, pending, emptyResult, resultStatus }: {
  path: string; filters: CatalogFilters; onFilter: (filters: CatalogFilters, replace?: boolean) => void; onClear: () => void;
  filterTrigger: RefObject<HTMLButtonElement | null>; searchInput: RefObject<HTMLInputElement | null>; pending: boolean;
  emptyResult: boolean; resultStatus: string;
}) => {
  const [form, setForm] = useState({ path, inputs: filters });
  // The query this form last searched for as the person typed; its own result keeps what they have typed since.
  const typed = useRef<string>(undefined);
  if (form.path !== path) {
    setForm({ path, inputs: { ...filters, query: filters.query === typed.current ? form.inputs.query : filters.query } });
  }
  const inputs = form.path === path ? form.inputs : filters;
  const setInputs = (next: CatalogFilters) => setForm({ path, inputs: next });
  const classificationEnabled = useContext(ClassificationEnabled);
  // The stacks the Stack row offers, undefined while its labels load. A single stack the row shows as chosen isn't also an
  // applied chip; one it can't show (several from Add filter, or one without a label) keeps its chip.
  const [rowStacks, setRowStacks] = useState<readonly string[]>();
  const chosenStacks = filters.classification?.stacks ?? [];
  const rowChosen = chosenStacks.length === 1 && (rowStacks === undefined || rowStacks.includes(chosenStacks[0]!));
  const { stacks: _rowStack, ...appliedClassification } = filters.classification ?? {};
  // Any change to the filters starts again from the first page.
  const submit = ({ page: _page, ...next }: CatalogFilters, replace = false) => onFilter({ ...next, query: next.query.trim() }, replace);
  return <form className="catalog-toolbar" role="search" aria-label="Library filters" onSubmit={(event) => {
    event.preventDefault();
    submit(inputs);
  }}>
    <SearchField label="Search library" hideLabel value={inputs.query} placeholder="Search" inputRef={searchInput} clearable={!emptyResult}
      applied={filters.query} pending={pending} onValueChange={(query) => setInputs({ ...inputs, query })}
      onSearch={(query) => {
        typed.current = query;
        submit({ ...inputs, query }, true);
      }} />
    {classificationEnabled && <div className="catalog-controls">
      <ClassificationFilter value={filters.classification} triggerRef={filterTrigger}
        onApply={(classification) => {
          filterTrigger.current?.focus({ preventScroll: true });
          submit({ ...inputs, classification });
        }} />
    </div>}
    {classificationEnabled && <StackRow value={filters.classification?.stacks} onStacks={setRowStacks} onChange={(stacks) => {
      const { stacks: _stacks, ...rest } = filters.classification ?? {};
      submit({ ...inputs, classification: stacks.length ? { ...rest, stacks } : rest });
    }} />}
    <p className="catalog-result-status" role="status" aria-atomic="true">{resultStatus}</p>
    <div className="catalog-filter-row">
      <KindFilter value={inputs.kind} onChange={(kind) => {
        const next = { ...inputs, kind };
        setInputs(next);
        submit(next);
      }} />
      <span className="catalog-status-group">
        <span className="catalog-filter-label">Status</span>
        <span className="kind-tray">
          <StatusSegments value={filters.status ?? ""} onChange={(status) => submit({ ...inputs, status: status || undefined })} />
        </span>
      </span>
      {!emptyResult && (inputs.kind || inputs.query || filters.kind || filters.query || filters.status || classificationCount(filters.classification) > 0) &&
        <Button variant="ghost" type="button" className="catalog-clear" aria-label="Clear filters" onClick={() => {
          setInputs(emptyFilters);
          onClear();
        }}><RotateCcw aria-hidden="true" />Clear</Button>}
    </div>
    {classificationEnabled && <AppliedFilters value={rowChosen ? appliedClassification : filters.classification} onRemove={(facet, label) => {
      const current = filters.classification;
      const classification = { ...current, [facet]: (current?.[facet] ?? []).filter((entry) => entry !== label) };
      filterTrigger.current?.focus({ preventScroll: true });
      submit({ ...inputs, classification });
    }} />}
  </form>;
};

/** Kind applies as soon as it is chosen; arrow keys move the choice along the row. */
const KindFilter = ({ value, onChange }: { value: Kind | ""; onChange: (kind: Kind | "") => void }) => {
  const more = isMoreKind(value) ? value : null;
  // One tray: the common kinds as segments, then "More kinds" as its last segment.
  return <div className="kind-tray">
    <SmoothTabs kind="radio" value={more ? null : value} onValueChange={onChange}>
      <SmoothTabList variant="segments" aria-label="Kind">
        {shownKinds.map((option) => <SmoothTab key={option.value || "all"} value={option.value}>{option.label}</SmoothTab>)}
      </SmoothTabList>
    </SmoothTabs>
    <div className="kind-more" data-selected={more ? "" : undefined}>
      <ChoiceSelect<MoreKind> label="More kinds" placeholder="More kinds" value={more} options={moreKinds} onValueChange={onChange} />
    </div>
  </div>;
};

/** What a row shows and filters by: the list's own numbers, ahead of the list refreshing after a save or an approval. */
const rowVersions = (item: ItemSummary, update: VersionUpdate | undefined) => {
  const approvedVersion = Math.max(item.approvedVersion ?? 0, update?.approved ?? 0);
  const draftVersion = Math.max(item.draftVersion ?? 0, update?.draft ?? 0, approvedVersion);
  const inReview = !!item.inReview && !update?.draft;
  return { approvedVersion, draftVersion, inReview, status: reviewStatus(approvedVersion, draftVersion, inReview) };
};

const Results = ({ state, stale, filters, activeKey, versionUpdates, pageHref, compact, onClear, newDraft, onListed, onFirstRun, onEmpty, onStatus, retry }: {
  newDraft: ReactNode; onFirstRun: (firstRun: boolean) => void; state: ReturnType<typeof useResource<ItemPage>>["state"]; stale?: ItemPage; filters: CatalogFilters; activeKey?: string;
  versionUpdates: VersionUpdates; pageHref: (page: number) => string; compact: boolean; onClear: () => void;
  onListed: (keys: readonly string[]) => void; onEmpty: (empty: boolean) => void; onStatus: (text: string) => void; retry: () => void;
}) => {
  const classificationEnabled = useContext(ClassificationEnabled);
  const page = "data" in state ? state.data : undefined;
  // Every cursor page for these filters is read, then the rows are paged locally.
  const all = useAllPages(page, (after) => listPath(filters, after));
  const selected = classificationSchema.safeParse(filters.classification ?? {}).data;
  const filtered = catalogParams(filters).size > 0 || !!filters.status;
  const searchOnly = !!filters.query && !filters.kind && !filters.status && classificationCount(filters.classification) === 0;
  // A new search keeps the previous results in place, dimmed, until its own arrive.
  // A reload after a save keeps the last complete list in place, so the open item and a later page don't jump.
  const complete = useRef<ItemSummary[]>(undefined);
  if (page && all.items && !all.busy) complete.current = all.items;
  const shown = page ? all.items && { items: all.items } : "loading" in state ? complete.current ? { items: complete.current } : stale : undefined;
  const refreshing = !page && shown !== undefined;
  // The review state is read here, over every page already loaded, since the item API has no such filter.
  // With a stack chosen and every kind listed, the rows are grouped by kind under headings that count the whole group,
  // so a group continued from the previous page repeats its heading. Pages still count rows, not groups.
  const grouped = classificationEnabled && !filters.kind && !!filters.classification?.stacks?.length;
  const filteredRows = (shown?.items ?? []).filter((item) => !filters.status || rowVersions(item, versionUpdates.get(item.key)).status === filters.status);
  // Grouped, the kinds follow groupOrder (Rules, Skills, Templates, Commands first), each still sorted by ID; the item's
  // neighbours read the same order.
  const matching = grouped ? [...filteredRows].sort((a, b) => groupOrder.indexOf(a.kind) - groupOrder.indexOf(b.kind)) : filteredRows;
  const count = page ? matching.length : 0;
  const paged = paginate(matching, filters.page ?? 1);
  const listedKeys = matching.map((item) => item.key).join("\n");
  useEffect(() => onListed(listedKeys ? listedKeys.split("\n") : []), [listedKeys, onListed]);
  const emptyResult = !!shown && matching.length === 0 && filtered;
  useEffect(() => onEmpty(emptyResult), [emptyResult, onEmpty]);
  // Reported before paint, so the heading's New draft and the empty state's are never on screen together.
  const firstRun = !!shown && matching.length === 0 && !filtered;
  useLayoutEffect(() => onFirstRun(firstRun), [firstRun, onFirstRun]);
  const statusText = page ? all.busy ? "Loading standards…" : plural(count, "standard")
    : "loading" in state ? "Loading standards…" : "";
  useEffect(() => onStatus(statusText), [statusText, onStatus]);
  // The Tech stack column only earns its space when something on the page has a label.
  const showStacks = classificationEnabled && !!paged.rows.some((item) => item.classification?.stacks?.length);
  const groupId = useId();
  const kindCounts = new Map<Kind, number>();
  if (grouped) for (const item of matching) kindCounts.set(item.kind, (kindCounts.get(item.kind) ?? 0) + 1);
  const groups = grouped ? paged.rows.reduce<{ kind: Kind; rows: ItemSummary[] }[]>((all, item) => {
    const last = all.at(-1);
    if (last?.kind === item.kind) last.rows.push(item);
    else all.push({ kind: item.kind, rows: [item] });
    return all;
  }, []) : undefined;
  const row = (item: ItemSummary) => {
    const { approvedVersion, draftVersion, inReview } = rowVersions(item, versionUpdates.get(item.key));
    const summary = catalogSummaryText(item);
    const id = visibleText(item.id);
    const title = summary ? visibleText(summary) : id;
    const Icon = kindIcons[item.kind];
    const { stacks, roles, tags } = item.classification ?? {};
    return <li key={item.key}>
      <a className="catalog-record" href={links.item(item.key, filters)}
        aria-current={activeKey === item.key ? "page" : undefined}>
        <span className="catalog-item">
          <span className="catalog-icon">
            {item.kind === "stack" ? <StackIcon value={item.id} size={16} /> : <Icon size={16} aria-hidden="true" />}
          </span>
          <span className="catalog-copy">
            <strong>{title}</strong>
            <small>{summary && <>{id} · </>}{kindNames[item.kind]}</small>
          </span>
          <ClassificationChips value={{ roles, tags }} selected={selected} />
        </span>
        {showStacks && <span className="catalog-stack" data-empty={!stacks?.length || undefined}>
          {stacks?.length ? <>
            <small className="catalog-stack-label" aria-hidden="true">Tech stack</small>
            <span className="sr-only">Tech stack:</span>
            <ClassificationChips value={{ stacks }} selected={selected} />
          </> : <span className="muted" aria-hidden="true">&mdash;</span>}
        </span>}
        <span className="catalog-status">
          <VersionState approvedVersion={approvedVersion || undefined}
            draftVersion={draftVersion !== approvedVersion ? draftVersion : undefined}
            inReview={inReview} />
        </span>
        <ChevronRight className="catalog-arrow" aria-hidden="true" size={16} />
      </a>
    </li>;
  };
  return <>
    {"loading" in state && !shown && <CatalogSkeleton classification={classificationEnabled} />}
    {"error" in state && <CatalogFailure error={state.error} retry={retry} />}
    {shown && (matching.length === 0 ? filtered ?
      <EmptyState title={filters.query ? `No standards match “${visibleText(filters.query)}”.` : "No standards match these filters."}
        action={<Button type="button" variant="outline" onClick={onClear}>{searchOnly ? "Clear search" : "Clear filters"}</Button>} />
      : <EmptyState title="No standards yet."
        description="A standard reaches agents once someone drafts it and a maintainer or admin approves it."
        action={newDraft} /> :
      <div className="catalog-records" data-classification={showStacks || undefined} aria-busy={all.busy || refreshing}
        data-refreshing={refreshing || undefined}>
        <CatalogHeading stacks={showStacks} sortedBy={filters.kind ? "Sorted by ID" : "Sorted by kind, then ID"} />
        {groups ? groups.map(({ kind, rows }) => <div className="catalog-group" key={kind}>
          <h2 className="catalog-group-heading" id={`${groupId}-${kind}`}>{kindPlurals[kind][1]} · {kindCounts.get(kind) ?? rows.length}</h2>
          <ul className="catalog-list" aria-labelledby={`${groupId}-${kind}`}>{rows.map(row)}</ul>
        </div>) : <ul className="catalog-list" aria-label="Library items">{paged.rows.map(row)}</ul>}
      </div>)}
    {all.error !== undefined && <CatalogFailure error={all.error} retry={all.retry} more />}
    {all.capped && <p className="muted">Showing the first {maxListRows.toLocaleString("en-US")}. Refine the search to see the rest.</p>}
    {paged.pages > 1 && <Pagination {...paged} hrefFor={pageHref} compact={compact} />}
  </>;
};

const CatalogFailure = ({ error, retry, more = false }: { error: unknown; retry: () => void; more?: boolean }) =>
  <Failure error={error} retry={retry} collection fallback={more ? "Couldn't load more standards." : "Couldn't load standards."} />;
