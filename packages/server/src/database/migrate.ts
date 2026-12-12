import { demoRoles } from "../auth/demo-personas.ts";
import { Members } from "../members/member.entity.ts";
import { createDataSource } from "./data-source.ts";
import { seedPreview } from "./preview-seed.ts";

export const migrate = async (databaseUrl: string, {
  schema, demo = false, seedDemo = false,
}: { schema?: string; demo?: boolean; seedDemo?: boolean } = {}) => {
  if (seedDemo && !demo) throw new Error("Preview fixtures require local demo mode.");
  const db = await createDataSource(databaseUrl, schema).initialize();
  try {
    const migrations = await db.runMigrations({ transaction: "all" });
    if (demo) {
      await db.createQueryBuilder().insert().into(Members).values(
        demoRoles.map((role) => ({ email: `${role}@example.test`, role, disabled: false })),
      ).orIgnore().execute();
    }
    const seeded = seedDemo ? await seedPreview(db) : undefined;
    return { applied: migrations.length, seeded };
  } finally {
    await db.destroy();
  }
};
