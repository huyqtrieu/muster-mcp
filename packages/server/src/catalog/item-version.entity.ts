import type { Classification } from "@std/core";
import { EntitySchema } from "typeorm";

export type Version = {
  itemKey: string; version: number; etag: string; body: string; digest: string; author: string; createdAt: Date;
  classification: Classification | null;
};

export const Versions = new EntitySchema<Version>({
  name: "item_version",
  columns: {
    itemKey: { name: "item_key", type: "text", primary: true },
    version: { type: "integer", primary: true }, etag: { type: "text" }, body: { type: "text" },
    digest: { type: "text" }, author: { type: "text" }, createdAt: { name: "created_at", type: "timestamptz" },
    classification: { type: "jsonb", nullable: true },
  },
});
