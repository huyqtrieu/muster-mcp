import type { AuthoredItem } from "./schema.ts";

export const classificationFacets = ["stacks", "roles", "tags"] as const;
export type ClassificationFacet = typeof classificationFacets[number];
export type ClassificationLabel = { facet: ClassificationFacet; value: string };
export type Classification = Partial<Record<ClassificationFacet, string[]>>;

export const classificationSelectionLimit = 20;
type ClassifiableItem = Extract<AuthoredItem, { kind: "rule" | "project" | "agent" | "workflow" | "skill" | "template" | "command" }>;
export const isClassifiable = (item: AuthoredItem): item is ClassifiableItem =>
  item.kind === "rule" || item.kind === "project" || item.kind === "agent" || item.kind === "workflow"
  || item.kind === "skill" || item.kind === "template" || item.kind === "command";
