import type { MigrationInterface, QueryRunner } from "typeorm";
import { selectSchema } from "./initial-authoring.ts";

export class ClassificationLabels1797087000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await selectSchema(runner);
    await runner.query(`
      CREATE TABLE classification_label (
        facet text NOT NULL CHECK (facet IN ('stacks', 'roles', 'tags')),
        value text NOT NULL CHECK (char_length(value) BETWEEN 1 AND 64),
        PRIMARY KEY (facet, value)
      );
      ALTER TABLE item_version ADD COLUMN classification jsonb
    `);
  }

  async down(runner: QueryRunner) {
    await selectSchema(runner);
    await runner.query("ALTER TABLE item_version DROP COLUMN classification; DROP TABLE classification_label");
  }
}
