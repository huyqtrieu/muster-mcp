import { EntitySchema } from "typeorm";

type Audit = {
  id: string; ts: Date; actor: string; object: string; detail: object;
  action: "change_reviewed" | "member_updated" | "mcp_token_issued" | "mcp_token_revoked" | "classification_label_added";
};

export const Audits = new EntitySchema<Audit>({
  name: "audit",
  columns: {
    id: { type: "bigint", primary: true, generated: "increment" }, ts: { type: "timestamptz" },
    actor: { type: "text" }, action: { type: "text" }, object: { type: "text" }, detail: { type: "jsonb" },
  },
});
