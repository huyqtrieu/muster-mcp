import type { MigrationInterface, QueryRunner } from "typeorm";
import { selectSchema } from "./initial-authoring.ts";

const kinds = (...extra: string[]) => ["rule", "stack", "kit", "agent", "project", "settings", "fixture", ...extra]
  .map((kind) => `'${kind}'`).join(", ");

export class WorkflowKind1797200000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await selectSchema(runner);
    await runner.query(`
      ALTER TABLE item DROP CONSTRAINT item_kind_check,
        ADD CONSTRAINT item_kind_check CHECK (kind IN (${kinds("workflow")}))
    `);
  }

  async down(runner: QueryRunner) {
    await selectSchema(runner);
    // Version history is immutable, so workflow items cannot be removed to make room for the old check.
    const [{ count }] = await runner.query("SELECT count(*)::int AS count FROM item WHERE kind = 'workflow'");
    if (count > 0) throw new Error(`Cannot remove the workflow kind while ${count} workflow item(s) exist.`);
    await runner.query(`
      ALTER TABLE item DROP CONSTRAINT item_kind_check,
        ADD CONSTRAINT item_kind_check CHECK (kind IN (${kinds()}))
    `);
  }
}
