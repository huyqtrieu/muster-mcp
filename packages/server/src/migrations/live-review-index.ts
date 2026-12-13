import type { MigrationInterface, QueryRunner } from "typeorm";
import { selectSchema } from "./initial-authoring.ts";

export class LiveReviewIndex1797087060000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await selectSchema(runner);
    await runner.query("CREATE INDEX change_item_by_version ON change_item (item_key, to_version)");
  }

  async down(runner: QueryRunner) {
    await selectSchema(runner);
    await runner.query("DROP INDEX change_item_by_version");
  }
}
