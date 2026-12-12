import { EntitySchema } from "typeorm";

type Session = { hash: string; email: string; expiresAt: Date; revokedAt: Date | null };

export const Sessions = new EntitySchema<Session>({
  name: "dev_session",
  columns: {
    hash: { type: "text", primary: true }, email: { type: "text" },
    expiresAt: { name: "expires_at", type: "timestamptz" },
    revokedAt: { name: "revoked_at", type: "timestamptz", nullable: true },
  },
});
