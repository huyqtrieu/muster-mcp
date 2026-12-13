import { classificationFacets, type Classification } from "@std/core/classification";
import { kindNames } from "../shared/api/authoring.ts";
import type { ChangeStatus, Kind } from "../shared/api/authoring.ts";

export type CatalogFilters = { kind: Kind | ""; query: string; classification?: Classification };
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

const suffix = (filters?: CatalogFilters) => {
  const search = catalogParams(filters);
  return search.size ? `?${search}` : "";
};

const changesPath = "#/changes";
const workflowPath = (key: string) => `#/workflows/items/${encodeURIComponent(key)}`;
export const changeStatuses = ["open", "approved", "rejected"] as const satisfies readonly ChangeStatus[];
export type QueueStatus = ChangeStatus | "";
const changeSuffix = (status?: QueueStatus) => status ? `?status=${status}` : "";

export const links = {
  dashboard: "#/dashboard",
  standards: "#/standards",
  catalog: (filters?: CatalogFilters) => `#/standards${suffix(filters)}`,
  newDraft: "#/standards/new",
  workflows: "#/workflows",
  workflow: workflowPath,
  newWorkflow: "#/workflows/new",
  importWorkflow: "#/workflows/new?import=browser",
  duplicateWorkflow: (key: string) => `#/workflows/new?duplicate=${encodeURIComponent(key)}`,
  // Workflows are edited on their own screen, so every link to one lands there.
  item: (key: string, filters?: CatalogFilters) => key.startsWith("workflow:") ? workflowPath(key)
    : `#/standards/items/${encodeURIComponent(key)}${suffix(filters)}`,
  version: (key: string, version: number, filters?: CatalogFilters) =>
    `#/standards/items/${encodeURIComponent(key)}/versions/${version}${suffix(filters)}`,
  changes: changesPath,
  changeList: (status?: QueueStatus) => `${changesPath}${changeSuffix(status)}`,
  change: (id: string, status?: QueueStatus) => `${changesPath}/${encodeURIComponent(id)}${changeSuffix(status)}`,
  members: "#/members",
  classification: "#/classification",
  connectMcp: "#/connect-mcp",
};

export type CatalogRoute =
  | { view: "standards"; filters: CatalogFilters }
  | { view: "item"; key: string; filters: CatalogFilters }
  | { view: "version"; key: string; version: number; filters: CatalogFilters };

export type Route = CatalogRoute | { view: "dashboard" | "new-draft" | "workflows" | "members" | "classification" | "connect-mcp" | "not-found" }
  | { view: "workflow"; key: string } | { view: "new-workflow"; importBrowser: boolean; duplicate?: string }
  | { view: "changes"; queueStatus: QueueStatus }
  | { view: "change"; id: string; queueStatus: QueueStatus };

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
  };
  if (path === links.standards) return { view: "standards", filters };
  if (path === links.newDraft) return { view: "new-draft" };
  if (path === links.workflows) return { view: "workflows" };
  if (path === links.newWorkflow) {
    const duplicate = search.get("duplicate");
    return { view: "new-workflow", importBrowser: search.get("import") === "browser", ...(duplicate ? { duplicate } : {}) };
  }
  if (path === links.members) return { view: "members" };
  if (path === links.classification) return { view: "classification" };
  if (path === links.connectMcp) return { view: "connect-mcp" };
  const [, encodedKey, number] = /^#\/standards\/items\/([^/]+)(?:\/versions\/([1-9]\d*))?$/u.exec(path) ?? [];
  const [, encodedWorkflow] = /^#\/workflows\/items\/([^/]+)$/u.exec(path) ?? [];
  const [, encodedChange] = /^#\/changes\/([^/]+)$/u.exec(path) ?? [];
  try {
    if (path === changesPath || encodedChange) {
      const status = search.get("status");
      const queueStatus = changeStatuses.find((known) => known === status) ?? "";
      return encodedChange ? { view: "change", id: decodeURIComponent(encodedChange), queueStatus } : { view: "changes", queueStatus };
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
