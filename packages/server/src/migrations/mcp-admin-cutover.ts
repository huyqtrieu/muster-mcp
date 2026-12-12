import type { MigrationInterface, QueryRunner } from "typeorm";
import { selectSchema } from "./initial-authoring.ts";

export class McpAdminCutover1797086040000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await selectSchema(runner);
    await runner.query(`
      UPDATE mcp_token
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP
    `);
  }

  async down() {
    // Rolling back the policy must not reactivate credentials that were revoked at cutover.
  }
}
