import type { AuthoredItem } from "@std/core";
import { EntitySchema } from "typeorm";

export type Item = { key: string; kind: AuthoredItem["kind"]; id: string; draftVersion: number | null; approvedVersion: number | null };

export const Items = new EntitySchema<Item>({
  name: "item",
  columns: {
    key: { type: "text", primary: true }, kind: { type: "text" }, id: { type: "text" },
    draftVersion: { name: "draft_version", type: "integer", nullable: true },
    approvedVersion: { name: "approved_version", type: "integer", nullable: true },
  },
});
