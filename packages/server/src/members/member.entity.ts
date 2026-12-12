import { EntitySchema } from "typeorm";

export type Role = "member" | "maintainer" | "admin";
export type Identity = { email: string; role: Role };
export type Member = Identity & { disabled: boolean };

export const Members = new EntitySchema<Member>({
  name: "member",
  columns: { email: { type: "text", primary: true }, role: { type: "text" }, disabled: { type: "boolean" } },
});
