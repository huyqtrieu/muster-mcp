import { classificationFacets, type Classification } from "@std/core/classification";
import { kindNames } from "../shared/api/authoring.ts";
import type { ChangeStatus, Kind } from "../shared/api/authoring.ts";
import { readStatus, type StatusFilter } from "../shared/standards/review-status.ts";

/** `page` (1-based, absent for the first) is a position in the address only; the item API never receives it. */
export type CatalogFilters = { kind: Kind | ""; query: string; classification?: Classification; status?: StatusFilter; page?: number };
export const emptyFilters: CatalogFilters = { kind: "", query: "" };

export const catalogParams = ({ kind, query, classification }: CatalogFilters = emptyFilters) => {
  const search = new URLSearchParams();
  if (kind) search.set("kind", kind);
  if (query) search.set("q", query);
  for (const facet of classificationFacets) {
    for (const value of classification?.[facet] ?? []) search.append(facet, value);
  }
  return search;
};

const pageParam = (search: URLSearchParams, page?: number) => {
  if (page !== undefined && page > 1) search.set("page", String(page));
  return search;
};
const readPage = (search: URLSearchParams) => {
  const page = Number(search.get("page"));
  return Number.isSafeInteger(page) && page > 1 ? page : undefined;
};

const suffix = (filters?: CatalogFilters) => {
  const search = catalogParams(filters);
  // The review state filters the list in the console; the item API never receives it.
  if (filters?.status) search.set("status", filters.status);
  pageParam(search, filters?.page);
  return search.size ? `?${search}` : "";
};

const changesPath = "#/changes";
const workflowPath = (key: string) => `#/workflows/items/${encodeURIComponent(key)}`;
export const changeStatuses = ["open", "approved", "rejected"] as const satisfies readonly ChangeStatus[];
/**
 * "" is the unchosen default; "all" is the All tab chosen on purpose, which reviewers keep instead of landing on Open;
 * "yours" is the caller's own Changes in every status.
 */
export type QueueStatus = ChangeStatus | "" | "all" | "yours";
const changeSuffix = (status?: QueueStatus, page?: number) => {
  const search = pageParam(new URLSearchParams(status ? { status } : {}), page);
  return search.size ? `?${search}` : "";
};

export type PreviewParams = { role: string; project: string; path: string; task: string; stacks: string[]; with: string };

const previewPath = (params: Partial<PreviewParams> = {}) => {
  const search = new URLSearchParams();
  for (const name of ["role", "project", "path", "task", "with"] as const) {
    const value = params[name];
    if (value) search.set(name, value);
  }
  for (const stack of params.stacks ?? []) search.append("stack", stack);
  return search.size ? `#/preview?${search}` : "#/preview";
};

export const links = {
  dashboard: "#/dashboard",
  library: "#/library",
  catalog: (filters?: CatalogFilters) => `#/library${suffix(filters)}`,
  newDraft: "#/library/new",
  preview: previewPath,
  workflows: "#/workflows",
  workflowList: (page?: number, status?: StatusFilter) => {
    const search = pageParam(new URLSearchParams(status ? { status } : {}), page);
    return search.size ? `#/workflows?${search}` : "#/workflows";
  },
  workflow: workflowPath,
  newWorkflow: "#/workflows/new",
  importWorkflow: "#/workflows/new?import=browser",
  duplicateWorkflow: (key: string) => `#/workflows/new?duplicate=${encodeURIComponent(key)}`,
  // Workflows are edited on their own screen, so every link to one lands there.
  item: (key: string, filters?: CatalogFilters) => key.startsWith("workflow:") ? workflowPath(key)
    : `#/library/items/${encodeURIComponent(key)}${suffix(filters)}`,
  version: (key: string, version: number, filters?: CatalogFilters) =>
    `#/library/items/${encodeURIComponent(key)}/versions/${version}${suffix(filters)}`,
  changes: changesPath,
  submitDrafts: `${changesPath}/new`,
  changeList: (status?: QueueStatus, page?: number) => `${changesPath}${changeSuffix(status, page)}`,
  change: (id: string, status?: QueueStatus, page?: number) => `${changesPath}/${encodeURIComponent(id)}${changeSuffix(status, page)}`,
  members: "#/members",
  classification: "#/classification",
  connectMcp: "#/connect-mcp",
};

export type CatalogRoute =
  | { view: "library"; filters: CatalogFilters }
  | { view: "item"; key: string; filters: CatalogFilters }
  | { view: "version"; key: string; version: number; filters: CatalogFilters };

export type Route = CatalogRoute | { view: "workflows"; page: number; status: StatusFilter } | { view: "dashboard" | "new-draft" | "members" | "classification" | "connect-mcp" | "not-found" }
  | { view: "preview"; params: PreviewParams } | { view: "workflow"; key: string } | { view: "new-workflow"; importBrowser: boolean; duplicate?: string }
  | { view: "changes"; queueStatus: QueueStatus; page: number } | { view: "submit-drafts" }
  | { view: "change"; id: string; queueStatus: QueueStatus; page: number };

export { legacyLibraryHash } from "./legacy-hash.ts";

export const routePath = (hash: string) => {
  const path = hash.split("?", 1)[0];
  // An empty hash, "#" and "#/" all mean the workspace home.
  return !path || path === "#" || path === "#/" ? links.dashboard : path;
};

export const readRoute = (hash: string): Route => {
  const [, query] = hash.split("?", 2);
  const path = routePath(hash);
  if (path === links.dashboard) return { view: "dashboard" };
  const search = new URLSearchParams(query);
  const kind = search.get("kind") ?? "";
  const classification: Classification = Object.fromEntries(classificationFacets.flatMap((facet) => {
    const values = search.getAll(facet);
    return values.length ? [[facet, values]] : [];
  }));
  const filters: CatalogFilters = {
    kind: Object.hasOwn(kindNames, kind) ? kind as Kind : "", query: search.get("q") ?? "", classification,
    ...(readStatus(search.get("status")) ? { status: readStatus(search.get("status")) } : {}),
    ...(readPage(search) ? { page: readPage(search) } : {}),
  };
  if (path === links.library) return { view: "library", filters };
  if (path === links.newDraft) return { view: "new-draft" };
  if (path === "#/preview") return { view: "preview", params: {
    role: search.get("role") ?? "", project: search.get("project") ?? "", path: search.get("path") ?? "",
    task: search.get("task") ?? "", stacks: [...new Set([...search.getAll("stack"), ...search.getAll("stacks")])], with: search.get("with") ?? "",
  } };
  if (path === links.workflows) return { view: "workflows", page: readPage(search) ?? 1, status: readStatus(search.get("status")) };
  if (path === links.newWorkflow) {
    const duplicate = search.get("duplicate");
    return { view: "new-workflow", importBrowser: search.get("import") === "browser", ...(duplicate ? { duplicate } : {}) };
  }
  if (path === links.members) return { view: "members" };
  if (path === links.classification) return { view: "classification" };
  if (path === links.connectMcp) return { view: "connect-mcp" };
  if (path === links.submitDrafts) return { view: "submit-drafts" };
  const [, encodedKey, number] = /^#\/library\/items\/([^/]+)(?:\/versions\/([1-9]\d*))?$/u.exec(path) ?? [];
  const [, encodedWorkflow] = /^#\/workflows\/items\/([^/]+)$/u.exec(path) ?? [];
  const [, encodedChange] = /^#\/changes\/([^/]+)$/u.exec(path) ?? [];
  try {
    if (path === changesPath || encodedChange) {
      const status = search.get("status");
      const queueStatus = status === "all" || status === "yours" ? status : changeStatuses.find((known) => known === status) ?? "";
      const page = readPage(search) ?? 1;
      return encodedChange ? { view: "change", id: decodeURIComponent(encodedChange), queueStatus, page } : { view: "changes", queueStatus, page };
    }
    if (encodedWorkflow) return { view: "workflow", key: decodeURIComponent(encodedWorkflow) };
    if (encodedKey) {
      const key = decodeURIComponent(encodedKey);
      if (!number) return { view: "item", key, filters };
      const version = Number(number);
      if (Number.isSafeInteger(version)) return { view: "version", key, version, filters };
    }
  } catch { /* malformed link */ }
  return { view: "not-found" };
};
