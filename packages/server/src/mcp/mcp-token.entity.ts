import { EntitySchema } from "typeorm";

export type McpToken = {
  id: string; email: string; name: string; hash: string; createdAt: Date; expiresAt: Date; revokedAt: Date | null;
};

export const McpCredentials = new EntitySchema<McpToken>({
  name: "mcp_token",
  columns: {
    id: { type: "uuid", primary: true }, email: { type: "text" }, name: { type: "text" }, hash: { type: "text" },
    createdAt: { name: "created_at", type: "timestamptz" },
    expiresAt: { name: "expires_at", type: "timestamptz" },
    revokedAt: { name: "revoked_at", type: "timestamptz", nullable: true },
  },
});
