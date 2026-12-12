import { EntitySchema } from "typeorm";

export type ChangeItem = { changeId: string; itemKey: string; position: number; beforeVersion: number | null; toVersion: number };

export const ChangeItems = new EntitySchema<ChangeItem>({
  name: "change_item",
  columns: {
    changeId: { name: "change_id", type: "uuid", primary: true },
    itemKey: { name: "item_key", type: "text", primary: true },
    position: { type: "integer" },
    beforeVersion: { name: "before_version", type: "integer", nullable: true },
    toVersion: { name: "to_version", type: "integer" },
  },
});
