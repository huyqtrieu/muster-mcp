import { createContext } from "react";
import type { ClassificationFacet } from "@std/core";

export const ClassificationEnabled = createContext(false);
export const labelsPath = "/classification/labels";
export const facetNames = { stacks: "Tech stack", roles: "Role", tags: "Tags" } satisfies Record<ClassificationFacet, string>;
