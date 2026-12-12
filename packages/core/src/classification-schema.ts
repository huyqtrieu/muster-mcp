import { z } from "zod";
import { classificationFacets, classificationSelectionLimit, type Classification } from "./classification.ts";

export const classificationValue = z.string().max(128)
  .transform((value) => value.trim().toLowerCase().replace(/\s+/gu, "-").normalize("NFC"))
  .pipe(z.string().regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N}_.+#-]{0,63}$/u));

const selection = z.array(classificationValue).max(classificationSelectionLimit)
  .transform((values) => [...new Set(values)].sort()).optional();
export const classificationFields = { stacks: selection, roles: selection, tags: selection };
export const classificationSchema = z.strictObject(classificationFields)
  .transform((value): Classification => Object.fromEntries(classificationFacets.flatMap((facet) => {
    const values = value[facet];
    return values?.length ? [[facet, values]] : [];
  })));
