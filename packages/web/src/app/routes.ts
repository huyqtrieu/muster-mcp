import { classificationFacets, type Classification } from "@std/core/classification";
import { kindNames } from "../shared/api/authoring.ts";
import type { Kind } from "../shared/api/authoring.ts";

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

export const links = {
  standards: "#/standards",
  catalog: (filters?: CatalogFilters) => `#/standards${suffix(filters)}`,
  newDraft: "#/standards/new",
  item: (key: string, filters?: CatalogFilters) => `#/standards/items/${encodeURIComponent(key)}${suffix(filters)}`,
  version: (key: string, version: number, filters?: CatalogFilters) =>
    `#/standards/items/${encodeURIComponent(key)}/versions/${version}${suffix(filters)}`,
  changes: "#/changes",
  change: (id: string) => `#/changes/${encodeURIComponent(id)}`,
  members: "#/members",
  classification: "#/classification",
  connectMcp: "#/connect-mcp",
};

export type CatalogRoute =
  | { view: "standards"; filters: CatalogFilters }
  | { view: "item"; key: string; filters: CatalogFilters }
  | { view: "version"; key: string; version: number; filters: CatalogFilters };

export type Route = CatalogRoute | { view: "new-draft" | "changes" | "members" | "classification" | "connect-mcp" | "not-found" }
  | { view: "change"; id: string };

export const routePath = (hash: string) => hash.split("?", 1)[0] || links.standards;

export const readRoute = (hash: string): Route => {
  const [, query] = hash.split("?", 2);
  const path = routePath(hash);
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
  if (path === links.changes) return { view: "changes" };
  if (path === links.members) return { view: "members" };
  if (path === links.classification) return { view: "classification" };
  if (path === links.connectMcp) return { view: "connect-mcp" };
  const [, encodedKey, number] = /^#\/standards\/items\/([^/]+)(?:\/versions\/([1-9]\d*))?$/u.exec(path) ?? [];
  const [, encodedChange] = /^#\/changes\/([^/]+)$/u.exec(path) ?? [];
  try {
    if (encodedChange) return { view: "change", id: decodeURIComponent(encodedChange) };
    if (encodedKey) {
      const key = decodeURIComponent(encodedKey);
      if (!number) return { view: "item", key, filters };
      const version = Number(number);
      if (Number.isSafeInteger(version)) return { view: "version", key, version, filters };
    }
  } catch { /* malformed link */ }
  return { view: "not-found" };
};
