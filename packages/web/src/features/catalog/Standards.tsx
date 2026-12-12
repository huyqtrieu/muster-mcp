import { isClassifiable } from "@std/core/classification";
import { useContext, useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronRight, FileText, Plus, RotateCcw, Search } from "lucide-react";
import { canAuthor, kindNames, kindOptions, request } from "../../shared/api/authoring.ts";
import type { Draft, Identity, ItemPage, SavedDraft } from "../../shared/api/authoring.ts";
import { Item, Version } from "./Item.tsx";
import { Badge, Button, buttonVariants, ChoiceSelect, Input } from "../../shared/ui/primitives.tsx";
import { catalogParams, emptyFilters, links } from "../../app/routes.ts";
import type { CatalogFilters, CatalogRoute } from "../../app/routes.ts";
import { visibleText } from "../../shared/text.ts";
import { Empty, Failure, Loading } from "../../shared/ui/feedback.tsx";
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

const filterKinds = [{ value: "", label: "All kinds" } as const, ...kindOptions];

export const StandardsWorkspace = ({ identity, route }: { identity: Identity; route: CatalogRoute }) => {
  const { filters } = route;
  const detail = route.view !== "standards";
  const classificationEnabled = useContext(ClassificationEnabled);
  const [listRevision, setListRevision] = useState(0);
  const [draftVersions, setDraftVersions] = useState<ReadonlyMap<string, number>>(() => new Map());
  const title = filters.kind && filters.kind !== "settings" ? `${kindNames[filters.kind]}s` : filters.kind ? "Settings" : "Standards";
  const newDraft = canAuthor(identity) && <a className={buttonVariants({ variant: detail ? "outline" : "default" })} href={links.newDraft}>
    <Plus aria-hidden="true" />New draft
  </a>;
  const navigate = (filters: CatalogFilters) => {
    window.location.hash = route.view === "item" ? links.item(route.key, filters) :
      route.view === "version" ? links.version(route.key, route.version, filters) : links.catalog(filters);
  };
  const onSaved = ({ key, draft }: SavedDraft, previous: Draft) => {
    setDraftVersions((previous) => new Map(previous).set(key, draft.version));
    if (classificationEnabled && isClassifiable(draft.item) && isClassifiable(previous.item)
      && JSON.stringify(draft.item.classification) !== JSON.stringify(previous.item.classification)) {
      setListRevision((revision) => revision + 1);
    }
  };

  return <>
    {!detail && <PageHeading title={title} action={newDraft} />}
    {detail && <JumpLink target="catalog-detail" className="detail-skip">Skip to item detail</JumpLink>}
    <div className="catalog-layout" data-detail={detail || undefined}>
      <section className="catalog-browser" aria-label="Standards catalog">
        {detail && <div className="catalog-panel-heading">
          <h2>{title}</h2>{newDraft}
        </div>}
        <Standards filters={filters} activeKey={detail ? route.key : undefined} onFilter={navigate}
          draftVersions={draftVersions} listRevision={listRevision} />
      </section>
      {detail && <section id="catalog-detail" className="catalog-detail" tabIndex={-1} aria-label="Item detail">
        {route.view === "item"
          ? <Item key={route.key} itemKey={route.key} identity={identity} filters={filters} onSaved={onSaved} />
          : <Version key={`${route.key}:${route.version}`} itemKey={route.key} version={route.version} filters={filters} />}
      </section>}
    </div>
  </>;
};

const Standards = ({ filters, activeKey, onFilter, draftVersions, listRevision }: {
  filters: CatalogFilters; activeKey?: string; onFilter: (filters: CatalogFilters) => void;
  draftVersions: ReadonlyMap<string, number>; listRevision: number;
}) => {
  const path = listPath(filters);
  const { state, reload } = useResource<ItemPage>(path, listRevision);
  return <>
    <FilterForm path={path} filters={filters} onFilter={(next) => {
      if (listPath(next) === path) reload();
      else onFilter(next);
    }} />
    {"loading" in state ? <Loading what="standards" /> : "error" in state ?
      <Failure error={state.error} retry={reload} /> :
      <Results key={`results:${path}`} firstPage={state.data} filters={filters} activeKey={activeKey} draftVersions={draftVersions} />}
  </>;
};

const FilterForm = ({ path, filters, onFilter }: { path: string; filters: CatalogFilters; onFilter: (filters: CatalogFilters) => void }) => {
  const [form, setForm] = useState({ path, inputs: filters });
  if (form.path !== path) setForm({ path, inputs: filters });
  const inputs = form.path === path ? form.inputs : filters;
  const setInputs = (next: CatalogFilters) => setForm({ path, inputs: next });
  const classificationEnabled = useContext(ClassificationEnabled);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const submit = (next: CatalogFilters) => onFilter({ ...next, query: next.query.trim() });
  return <form className="catalog-toolbar" role="search" aria-label="Standards filters" onSubmit={(event) => {
    event.preventDefault();
    submit(inputs);
  }}>
    <div className="catalog-search-group">
      <label className="catalog-search">
        <span className="sr-only">Search standards</span>
        <Search size={16} aria-hidden="true" />
        <Input ref={searchInput} className="ps-8" type="search" value={inputs.query} onChange={(event) => setInputs({ ...inputs, query: event.target.value })}
          placeholder="Search by ID..." />
      </label>
      <Button variant="ghost" size="icon" type="submit" className="catalog-search-button" aria-label="Search" title="Search">
        <ArrowRight aria-hidden="true" />
      </Button>
    </div>
    <div className="catalog-controls">
      <ChoiceSelect label="Kind" value={inputs.kind} options={filterKinds}
        onValueChange={(kind) => setInputs({ ...inputs, kind })} />
      {classificationEnabled && <ClassificationFilter value={filters.classification} triggerRef={filterTrigger}
        onApply={(classification) => {
          filterTrigger.current?.focus({ preventScroll: true });
          submit({ ...inputs, classification });
        }} />}
      {(inputs.kind || inputs.query || filters.kind || filters.query || classificationCount(filters.classification) > 0) &&
        <Button variant="ghost" size="icon" type="button" aria-label="Clear filters" title="Clear filters" onClick={() => {
          setInputs(emptyFilters);
          (filterTrigger.current ?? searchInput.current)?.focus({ preventScroll: true });
          onFilter(emptyFilters);
        }}><RotateCcw aria-hidden="true" /></Button>}
    </div>
    {classificationEnabled && <AppliedFilters value={filters.classification} onRemove={(facet, label) => {
      const current = filters.classification;
      const classification = { ...current, [facet]: (current?.[facet] ?? []).filter((entry) => entry !== label) };
      filterTrigger.current?.focus({ preventScroll: true });
      submit({ ...inputs, classification });
    }} />}
  </form>;
};

const Results = ({ firstPage, filters, activeKey, draftVersions }: {
  firstPage: ItemPage; filters: CatalogFilters; activeKey?: string; draftVersions: ReadonlyMap<string, number>;
}) => {
  const [page, setPage] = useState(firstPage);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const loadMore = async () => {
    if (page.next === null || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const more = await request<ItemPage>(listPath(filters, page.next), { signal: controller.signal });
      if (!controller.signal.aborted) {
        setPage((current) => ({
          items: [...new Map([...current.items, ...more.items].map((item) => [item.key, item])).values()],
          next: more.next,
        }));
      }
    } catch (error) {
      if (!controller.signal.aborted) setError(error);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  return <>
    {page.items.length === 0 ? <Empty>{catalogParams(filters).size
      ? "No items match these filters." : "No standards items yet."}</Empty> :
      <div className="catalog-records">
        <div className="catalog-table-heading" aria-hidden="true"><span>Configuration</span><span>Versions</span></div>
        <ul className="catalog-list" aria-label="Standards items">
          {page.items.map((item) => {
            const draftVersion = Math.max(item.draftVersion ?? 0, draftVersions.get(item.key) ?? 0);
            const statusId = `versions-${encodeURIComponent(item.key)}`;
            return <li key={item.key}>
              <a className="catalog-record" href={links.item(item.key, filters)}
                aria-current={activeKey === item.key ? "page" : undefined} aria-label={visibleText(item.id)}
                aria-describedby={statusId}>
                <span className="catalog-item">
                  <span className="catalog-icon">
                    {item.kind === "stack" ? <StackIcon value={item.id} size={16} /> : <FileText size={16} aria-hidden="true" />}
                  </span>
                  <span>
                    <strong title={visibleText(item.id)}>{visibleText(item.id)}</strong><small>{kindNames[item.kind]}</small>
                    <ClassificationChips value={item.classification} />
                  </span>
                </span>
                <span className="catalog-status" id={statusId}>
                  {!!draftVersion && draftVersion !== item.approvedVersion &&
                    <Badge variant="draft">Draft v{draftVersion}</Badge>}
                  {item.approvedVersion !== null && <Badge variant="approved">Approved v{item.approvedVersion}</Badge>}
                </span>
                <ChevronRight className="catalog-arrow" aria-hidden="true" size={16} />
              </a>
            </li>;
          })}
        </ul>
      </div>}
    {error !== undefined && <Failure error={error} />}
    {page.next !== null && <div><Button type="button" variant="outline" disabled={busy}
      onClick={() => void loadMore()}>{busy ? "Loading more…" : "Load more"}</Button></div>}
  </>;
};
