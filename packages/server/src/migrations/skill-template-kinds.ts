import type { MigrationInterface, QueryRunner } from "typeorm";
import { selectSchema } from "./initial-authoring.ts";

const kinds = (...extra: string[]) => ["rule", "stack", "kit", "agent", "project", "settings", "fixture", "workflow", ...extra]
  .map((kind) => `'${kind}'`).join(", ");

export class SkillTemplateKinds1797300000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await selectSchema(runner);
    await runner.query(`
      ALTER TABLE item DROP CONSTRAINT item_kind_check,
        ADD CONSTRAINT item_kind_check CHECK (kind IN (${kinds("skill", "template")}))
    `);
  }

  async down(runner: QueryRunner) {
    await selectSchema(runner);
    // Version history is immutable, so Skill and Template items cannot be removed to make room for the old check.
    const [{ count }] = await runner.query("SELECT count(*)::int AS count FROM item WHERE kind IN ('skill', 'template')");
    if (count > 0) throw new Error(`Cannot remove the skill and template kinds while ${count} such item(s) exist.`);
    await runner.query(`
      ALTER TABLE item DROP CONSTRAINT item_kind_check,
        ADD CONSTRAINT item_kind_check CHECK (kind IN (${kinds()}))
    `);
  }
}
