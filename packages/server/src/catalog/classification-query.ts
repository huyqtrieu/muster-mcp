import { classificationFacets, classificationSchema, type Classification } from "@std/core";
import { ApiError } from "@std/core/authoring";
import type { SelectQueryBuilder } from "typeorm";
import type { Item } from "./item.entity.ts";

export const classificationFromQuery = (query: URLSearchParams) => {
  const parsed = classificationSchema.safeParse(Object.fromEntries(
    classificationFacets.map((facet) => [facet, query.getAll(facet)]),
  ));
  if (!parsed.success) throw new ApiError(422, "invalid_query", "Use valid classification labels as filter values.");
  return parsed.data;
};

export const filterClassification = (query: SelectQueryBuilder<Item>, filters: Classification) => {
  for (const facet of classificationFacets) {
    const values = filters[facet];
    if (values?.length) query.andWhere(`(v.classification -> '${facet}') ?| CAST(:${facet} AS text[])`, { [facet]: values });
  }
};

export const omitEmptyClassification = <T extends { classification: Classification | null }>({ classification, ...summary }: T) =>
  classification ? { ...summary, classification } : summary;
