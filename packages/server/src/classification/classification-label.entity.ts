import type { ClassificationLabel } from "@std/core";
import { EntitySchema } from "typeorm";

export const ClassificationLabels = new EntitySchema<ClassificationLabel>({
  name: "classification_label",
  columns: {
    facet: { type: "text", primary: true },
    value: { type: "text", primary: true },
  },
});
