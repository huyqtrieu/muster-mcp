import { classificationSchema, type AuthoredItem } from "@std/core";
import { catalogSummaryText } from "@std/core/catalog";
import { isClassifiable } from "@std/core/classification";
import { useContext, useEffect, useRef, useState, type RefObject } from "react";
import { ChevronRight, FileText, Plus, RotateCcw } from "lucide-react";
import { canAuthor, kindNames, request } from "../../shared/api/authoring.ts";
import type { Draft, Identity, ItemPage, Kind, SavedDraft } from "../../shared/api/authoring.ts";
import { Item, Version } from "./Item.tsx";
import { Badge, Button, buttonVariants, ChoiceSelect, Skeleton } from "../../shared/ui/primitives.tsx";
import { SearchField } from "../../shared/ui/search-field.tsx";
import { SmoothTab, SmoothTabList, SmoothTabs } from "../../shared/ui/smooth-tabs.tsx";
import { catalogParams, emptyFilters, links, readRoute } from "../../app/routes.ts";
import type { CatalogFilters, CatalogRoute } from "../../app/routes.ts";
import { kindIcons } from "../../shared/standards/kind-icons.ts";
import { visibleText } from "../../shared/text.ts";
import { Empty, Failure } from "../../shared/ui/feedback.tsx";
import { JumpLink, PageHeading } from "../../shared/ui/page-heading.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { ClassificationEnabled } from "../classification/classification.ts";
import { ClassificationChips, classificationCount } from "../classification/ClassificationControls.tsx";
import { StackIcon } from "../classification/StackIcon.tsx";
import { AppliedFilters, ClassificationFilter } from "./ClassificationFilter.tsx";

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
] as const satisfies readonly { value: Kind; label: string }[];
type MoreKind = (typeof moreKinds)[number]["value"];
const isMoreKind = (kind: Kind | ""): kind is MoreKind => moreKinds.some((option) => option.value === kind);
type VersionUpdate = { draft?: number; approved?: number };
type VersionUpdates = ReadonlyMap<string, VersionUpdate>;
const catalogListFields = (item: AuthoredItem, classificationEnabled: boolean) => ({
  summary: catalogSummaryText(item),
  classification: classificationEnabled && isClassifiable(item) ? item.classification : undefined,
});

export const StandardsWorkspace = ({ identity, mcpConnect, route }: { identity: Identity; mcpConnect: boolean; route: CatalogRoute }) => {
  const { filters } = route;
  const detail = route.view !== "standards";
  const classificationEnabled = useContext(ClassificationEnabled);
  const [listRevision, setListRevision] = useState(0);
  const [versionUpdates, setVersionUpdates] = useState<VersionUpdates>(() => new Map());
  // One catalog page: the kind is a filter on it, so the title stays put whatever is filtered.
  const title = "Standards";
  const newDraft = canAuthor(identity) && <a className={buttonVariants({ variant: detail ? "outline" : "default" })} href={links.newDraft}>
    <Plus aria-hidden="true" />New draft
  </a>;
  /** Typed searches replace the current history entry, so Back leaves the catalog instead of replaying keystrokes. */
  const navigate = (filters: CatalogFilters, replace = false) => {
    const hash = route.view === "item" ? links.item(route.key, filters) :
      route.view === "version" ? links.version(route.key, route.version, filters) : links.catalog(filters);
    if (replace) window.location.replace(hash);
    else window.location.hash = hash;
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
      <section className="catalog-browser" aria-label="Standards catalog">
        {detail && <div className="catalog-panel-heading">
          <p className="catalog-panel-title">{title}</p>{newDraft}
        </div>}
        <Standards filters={filters} activeKey={detail ? route.key : undefined} onFilter={navigate}
          versionUpdates={versionUpdates} listRevision={listRevision} />
      </section>
      {detail && <section id="catalog-detail" className="catalog-detail" tabIndex={-1} aria-label="Item detail">
        {route.view === "item"
          ? <Item key={route.key} itemKey={route.key} identity={identity} mcpConnect={mcpConnect} filters={filters} onSaved={onSaved}
            onApproved={(key, version) => rememberVersions(key, { approved: version })} />
          : <Version key={`${route.key}:${route.version}`} itemKey={route.key} version={route.version} filters={filters} />}
      </section>}
    </div>
  </>;
};

const Standards = ({ filters, activeKey, onFilter, versionUpdates, listRevision }: {
  filters: CatalogFilters; activeKey?: string; onFilter: (filters: CatalogFilters, replace?: boolean) => void;
  versionUpdates: VersionUpdates; listRevision: number;
}) => {
  const path = listPath(filters);
  const { state, reload, stale } = useResource<ItemPage>(path, listRevision);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const applyFilters = (next: CatalogFilters, replace = false) => {
    // Compared with the address as well as the rendered list: a choice made before the last one's hash change has
    // rendered (arrow keys held or pressed quickly) must still navigate, or the late render would undo it.
    const latest = readRoute(window.location.hash);
    const addressed = "filters" in latest ? listPath(latest.filters) : undefined;
    if (listPath(next) === path && addressed === path) reload();
    else onFilter(next, replace);
  };
  const clearFilters = () => {
    (filterTrigger.current ?? searchInput.current)?.focus({ preventScroll: true });
    applyFilters(emptyFilters);
  };
  return <>
    <FilterForm path={path} filters={filters} onFilter={applyFilters} onClear={clearFilters}
      filterTrigger={filterTrigger} searchInput={searchInput} pending={"loading" in state} />
    <div className="catalog-results">
      <Results state={state} stale={stale} filters={filters} activeKey={activeKey} versionUpdates={versionUpdates} onClear={clearFilters}
        retry={() => {
          searchInput.current?.focus({ preventScroll: true });
          reload();
        }} />
    </div>
  </>;
};

const FilterForm = ({ path, filters, onFilter, onClear, filterTrigger, searchInput, pending }: {
  path: string; filters: CatalogFilters; onFilter: (filters: CatalogFilters, replace?: boolean) => void; onClear: () => void;
  filterTrigger: RefObject<HTMLButtonElement | null>; searchInput: RefObject<HTMLInputElement | null>; pending: boolean;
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
  const submit = (next: CatalogFilters, replace = false) => onFilter({ ...next, query: next.query.trim() }, replace);
  return <form className="catalog-toolbar" role="search" aria-label="Standards filters" onSubmit={(event) => {
    event.preventDefault();
    submit(inputs);
  }}>
    <SearchField label="Search standards" value={inputs.query} placeholder="Summary or ID" inputRef={searchInput}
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
    <div className="catalog-filter-row">
      <KindFilter value={inputs.kind} onChange={(kind) => {
        const next = { ...inputs, kind };
        setInputs(next);
        submit(next);
      }} />
      {(inputs.kind || inputs.query || filters.kind || filters.query || classificationCount(filters.classification) > 0) &&
        <Button variant="ghost" type="button" className="catalog-clear" aria-label="Clear filters" onClick={() => {
          setInputs(emptyFilters);
          onClear();
        }}><RotateCcw aria-hidden="true" />Clear</Button>}
    </div>
    {classificationEnabled && <AppliedFilters value={filters.classification} onRemove={(facet, label) => {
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
  return <>
    <SmoothTabs kind="radio" value={more ? null : value} onValueChange={onChange}>
      <SmoothTabList variant="segments" aria-label="Kind">
        {shownKinds.map((option) => <SmoothTab key={option.value || "all"} value={option.value}>{option.label}</SmoothTab>)}
      </SmoothTabList>
    </SmoothTabs>
    <div className="kind-more" data-selected={more ? "" : undefined}>
      <ChoiceSelect<MoreKind> label="More kinds" placeholder="More kinds" value={more} options={moreKinds} onValueChange={onChange} />
    </div>
  </>;
};

const Results = ({ state, stale, filters, activeKey, versionUpdates, onClear, retry }: {
  state: ReturnType<typeof useResource<ItemPage>>["state"]; stale?: ItemPage; filters: CatalogFilters; activeKey?: string;
  versionUpdates: VersionUpdates; onClear: () => void; retry: () => void;
}) => {
  const classificationEnabled = useContext(ClassificationEnabled);
  const firstPage = "data" in state ? state.data : undefined;
  const [loaded, setLoaded] = useState<{ firstPage: ItemPage; page: ItemPage; busy: boolean; error?: unknown }>();
  const current = loaded?.firstPage === firstPage ? loaded : undefined;
  const page = current?.page ?? firstPage;
  const busy = current?.busy ?? false;
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, [firstPage]);

  const loadMore = async () => {
    if (!firstPage || !page?.next || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoaded({ firstPage, page, busy: true });
    try {
      const more = await request<ItemPage>(listPath(filters, page.next), { signal: controller.signal });
      if (!controller.signal.aborted) {
        const items = [...new Map([...page.items, ...more.items].map((item) => [item.key, item])).values()];
        setLoaded({ firstPage, page: { items, next: more.next }, busy: false });
      }
    } catch (error) {
      if (!controller.signal.aborted) setLoaded({ firstPage, page, busy: false, error });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  };

  const selected = classificationSchema.safeParse(filters.classification ?? {}).data;
  const filtered = catalogParams(filters).size > 0;
  const count = page?.items.length ?? 0;
  // A new search keeps the previous results in place, dimmed, until its own arrive.
  const shown = page ?? ("loading" in state ? stale : undefined);
  const refreshing = !page && shown !== undefined;
  return <>
    <p className="catalog-result-status" role="status" aria-atomic="true">
      {page ? `${count} ${count === 1 ? "standard" : "standards"} shown. ${page.next ? "More results available." : "No more results."}`
        : "loading" in state ? "Loading standards…" : ""}
    </p>
    {"loading" in state && !shown && <CatalogSkeleton classification={classificationEnabled} />}
    {"error" in state && <CatalogFailure error={state.error} retry={retry} />}
    {shown && (shown.items.length === 0 ? filtered ?
      <div className="empty panel">
        <span className="catalog-icon"><FileText size={17} aria-hidden="true" /></span>
        <p>No items match these filters.</p>
        <Button type="button" variant="outline" onClick={onClear}>Clear filters</Button>
      </div> : <Empty>No standards items yet.</Empty> :
      <div className="catalog-records" data-classification={classificationEnabled || undefined} aria-busy={busy || refreshing}
        data-refreshing={refreshing || undefined}>
        <div className="catalog-table-heading" aria-hidden="true">
          <span>Standard</span>{classificationEnabled && <span>Tech stack</span>}<span>Versions</span>
        </div>
        <ul className="catalog-list" aria-label="Standards items">
          {shown.items.map((item) => {
            const update = versionUpdates.get(item.key);
            const approvedVersion = Math.max(item.approvedVersion ?? 0, update?.approved ?? 0);
            const draftVersion = Math.max(item.draftVersion ?? 0, update?.draft ?? 0, approvedVersion);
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
                {classificationEnabled && <span className="catalog-stack" data-empty={!stacks?.length || undefined}>
                  {stacks?.length ? <>
                    <small className="catalog-stack-label" aria-hidden="true">Tech stack</small>
                    <span className="sr-only">Tech stack:</span>
                    <ClassificationChips value={{ stacks }} selected={selected} />
                  </> : <span className="muted" aria-hidden="true">&mdash;</span>}
                </span>}
                <span className="catalog-status">
                  {!!draftVersion && draftVersion !== approvedVersion &&
                    <Badge variant="draft">Draft v{draftVersion}</Badge>}
                  {!!approvedVersion && <Badge variant="approved">Approved v{approvedVersion}</Badge>}
                </span>
                <ChevronRight className="catalog-arrow" aria-hidden="true" size={16} />
              </a>
            </li>;
          })}
        </ul>
      </div>)}
    {current && "error" in current && <CatalogFailure error={current.error} retry={() => void loadMore()} more />}
    {page?.next && !(current && "error" in current) && <div><Button type="button" variant="outline" disabled={busy}
      onClick={() => void loadMore()}>{busy ? "Loading more…" : "Load more"}</Button></div>}
  </>;
};

/** Placeholder rows in the list's own frame, so the first results replace them without moving the page. */
const CatalogSkeleton = ({ classification }: { classification: boolean }) => (
  <div className="catalog-records catalog-skeleton" data-classification={classification || undefined} aria-hidden="true">
    <div className="catalog-table-heading">
      <span>Standard</span>{classification && <span>Tech stack</span>}<span>Versions</span>
    </div>
    <ul className="catalog-list">
      {["58%", "44%", "66%", "38%"].map((width) => <li key={width}><span className="catalog-record">
        <span className="catalog-item">
          <Skeleton className="catalog-icon" />
          <span className="catalog-copy">
            <strong className="skeleton-line"><Skeleton style={{ inlineSize: width }} /></strong>
            <small className="skeleton-line"><Skeleton style={{ inlineSize: "6rem" }} /></small>
          </span>
        </span>
        {classification && <span className="catalog-stack" />}
        <span className="catalog-status"><Skeleton className="skeleton-badge" /></span>
        <span />
      </span></li>)}
    </ul>
  </div>
);

const CatalogFailure = ({ error, retry, more = false }: { error: unknown; retry: () => void; more?: boolean }) =>
  <Failure error={error} retry={retry} collection fallback={more ? "Couldn't load more standards." : "Couldn't load standards."} />;
