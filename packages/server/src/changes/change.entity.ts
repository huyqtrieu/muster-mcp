import { EntitySchema } from "typeorm";

type ChangeStatus = "open" | "approved" | "rejected";
export type Change = {
  id: string; title: string; status: ChangeStatus; author: string; reviewer: string | null;
  note: string | null; createdAt: Date; reviewedAt: Date | null;
};

export const Changes = new EntitySchema<Change>({
  name: "change_record",
  columns: {
    id: { type: "uuid", primary: true }, title: { type: "text" }, status: { type: "text" },
    author: { type: "text" }, reviewer: { type: "text", nullable: true }, note: { type: "text", nullable: true },
    createdAt: { name: "created_at", type: "timestamptz" },
    reviewedAt: { name: "reviewed_at", type: "timestamptz", nullable: true },
  },
});
