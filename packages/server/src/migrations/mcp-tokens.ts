import type { MigrationInterface, QueryRunner } from "typeorm";
import { selectSchema } from "./initial-authoring.ts";

export class McpTokens1797058050000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await selectSchema(runner);
    await runner.query(`
      CREATE TABLE mcp_token (
        id uuid PRIMARY KEY,
        email text NOT NULL REFERENCES member(email),
        name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 64),
        hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
        created_at timestamptz NOT NULL,
        expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
        revoked_at timestamptz
      );
      CREATE INDEX mcp_token_active_owner ON mcp_token(email, expires_at) WHERE revoked_at IS NULL;
    `);
  }

  async down(runner: QueryRunner) {
    await selectSchema(runner);
    await runner.query("DROP TABLE mcp_token");
  }
}
