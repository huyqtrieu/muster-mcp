import { classificationFacets, type Classification } from "@std/core";
import { ApiError } from "@std/core/authoring";
import { In, type EntityManager } from "typeorm";
import { ClassificationLabels } from "./classification-label.entity.ts";

export const checkRegisteredLabels = async (tx: EntityManager, classification: Classification) => {
  const filters = classificationFacets.flatMap((facet) => {
    const values = classification[facet];
    return values?.length ? [{ facet, value: In(values) }] : [];
  });
  if (!filters.length) return;
  const count = classificationFacets.reduce((total, facet) => total + (classification[facet]?.length ?? 0), 0);
  if (await tx.countBy(ClassificationLabels, filters) !== count) {
    throw new ApiError(422, "unknown_classification_label", "Choose labels from the shared vocabulary. An admin can add missing labels.");
  }
};
