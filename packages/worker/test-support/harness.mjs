import { mkdirSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createClient } from "./http.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = fileURLToPath(new URL("../.wrangler/test-tmp/", import.meta.url));
mkdirSync(scratch, { recursive: true });
process.env.TMPDIR = scratch;
process.env.CLOUDFLARE_SEND_METRICS = "false";
process.env.WRANGLER_SEND_METRICS = "false";
const { createTestHarness, experimental_readRawConfig } = await import("wrangler");

// Pretends the named migration and every later one already ran, so a test can
// seed data on the earlier schema and then apply them through wrangler.
async function withhold(db, fragment) {
  const names = readdirSync(`${root}migrations`).filter((name) => name.endsWith(".sql")).sort();
  const first = names.findIndex((name) => name.includes(fragment));
  if (first === -1) throw new Error(`No migration matches ${fragment}.`);
  const withheld = names.slice(first);
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS d1_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE,
      applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )`),
    ...withheld.map((name) => db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").bind(name)),
  ]);
  return withheld;
}

export async function backend(t, { enabled = true, migrate = true, withheldMigration } = {}) {
  const { rawConfig } = experimental_readRawConfig({ config: `${root}wrangler.jsonc` });
  // Backend tests do not depend on a built SPA.
  const server = createTestHarness({
    root,
    workers: [{
      config: {
        ...rawConfig,
        main: fileURLToPath(new URL("../src/index.ts", import.meta.url)),
        assets: undefined,
        vars: { ...rawConfig.vars, ...(enabled ? { LOCAL_DEMO_AUTH: "enabled" } : {}) },
      },
    }],
  });
  t.after(() => server.close());
  const { url } = await server.listen();
  const worker = server.getWorker();
  const withheld = withheldMigration === undefined ? [] : await withhold((await worker.getEnv()).DB, withheldMigration);
  if (migrate) await worker.applyD1Migrations("DB");

  const origin = new URL("http://127.0.0.1:8787");
  return {
    ...createClient(origin, (path, base, init) => worker.fetch(`${base.origin}${path}`, init)),
    url,
    applyWithheldMigration: async () => {
      const { DB: db } = await worker.getEnv();
      await db.batch(withheld.map((name) => db.prepare("DELETE FROM d1_migrations WHERE name = ?").bind(name)));
      await worker.applyD1Migrations("DB");
    },
    seedOpenChanges: async (author, changes) => {
      const { DB: db } = await worker.getEnv();
      await db.batch(changes.flatMap(({ id, title, createdAt, items }) => [
        db.prepare("INSERT INTO change_record (id, title, author, created_at) VALUES (?, ?, ?, ?)")
          .bind(id, title, author, createdAt),
        ...items.map(({ key, version }, position) =>
          db.prepare("INSERT INTO change_item (change_id, item_key, position, to_version) VALUES (?, ?, ?, ?)")
            .bind(id, key, position, version)),
      ]));
    },
    audit: async () => (await (await worker.getEnv()).DB.prepare("SELECT actor, object FROM audit ORDER BY id").all()).results,
    deleteAudit: async (id) => (await worker.getEnv()).DB.prepare("DELETE FROM audit WHERE object = ?").bind(id).run(),
    deleteVersion: async (key) => (await worker.getEnv()).DB.prepare("DELETE FROM item_version WHERE item_key = ?").bind(key).run(),
  };
}
