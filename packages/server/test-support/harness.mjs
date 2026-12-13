import { randomUUID } from "node:crypto";
import { request } from "node:http";
import { createClient } from "../../worker/test-support/http.mjs";

function sendTo(url, { method, headers, body }) {
  return new Promise((resolve, reject) => {
    const req = request(url, { method, headers: {
      ...headers, ...(body == null ? {} : { "Content-Length": Buffer.byteLength(body) }),
    } }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(res.headers)) {
          for (const entry of Array.isArray(value) ? value : [value]) {
            if (entry !== undefined) headers.append(name, entry);
          }
        }
        resolve(new Response(chunks.length ? Buffer.concat(chunks) : null, { status: res.statusCode, headers }));
      });
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error("Authoring request timed out.")));
    req.end(body);
  });
}

// Applies every migration before the named one and adds the demo members, so a
// test can seed data on the earlier schema and then apply the rest with migrate().
async function migrateBefore(databaseUrl, schema, name) {
  const { createDataSource, databaseOptions } = await import("../dist/database/data-source.js");
  const { demoRoles } = await import("../dist/auth/demo-personas.js");
  const { migrations } = databaseOptions(databaseUrl, schema);
  const first = migrations.findIndex((migration) => migration.name === name);
  if (first === -1) throw new Error(`No migration is named ${name}.`);
  const earlier = createDataSource(databaseUrl, schema).setOptions({ migrations: migrations.slice(0, first) });
  await earlier.initialize();
  try {
    await earlier.runMigrations({ transaction: "all" });
    for (const role of demoRoles) {
      await earlier.query(`INSERT INTO "${schema}".member (email, role) VALUES ($1, $2)`, [`${role}@example.test`, role]);
    }
  } finally {
    await earlier.destroy();
  }
}

export async function backend(t, { enabled = true, mcp = false, prepareLegacyTokens, webDirectory, withheldMigration } = {}) {
  const { createApplication } = await import("../dist/app.js");
  const { createDataSource } = await import("../dist/database/data-source.js");
  const { migrate } = await import("../dist/database/migrate.js");
  const databaseUrl = process.env.STD_AUTHORING_TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error("Set STD_AUTHORING_TEST_DATABASE_URL to a disposable PostgreSQL test database.");
  const schema = `authoring_test_${randomUUID().replaceAll("-", "")}`;
  const admin = await createDataSource(databaseUrl).initialize();
  let app;
  let created = false;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      try {
        if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        await admin.destroy();
      }
    }
  });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  created = true;
  if (prepareLegacyTokens) {
    const { InitialAuthoring1797033600000 } = await import("../dist/migrations/initial-authoring.js");
    const { McpTokens1797058050000 } = await import("../dist/migrations/mcp-tokens.js");
    const legacy = createDataSource(databaseUrl, schema).setOptions({
      migrations: [InitialAuthoring1797033600000, McpTokens1797058050000],
    });
    await legacy.initialize();
    try {
      await legacy.runMigrations();
      await prepareLegacyTokens(legacy, schema);
    } finally {
      await legacy.destroy();
    }
  }
  if (withheldMigration === undefined) await migrate(databaseUrl, { schema, demo: true });
  else await migrateBefore(databaseUrl, schema, withheldMigration);

  const logs = [];
  app = await createApplication({ databaseUrl, schema, demo: enabled, mcp, webDirectory }, {
    log: (message) => logs.push(message),
    error: (message) => logs.push(message),
    warn: (message) => logs.push(message),
  });
  await app.listen(0, "127.0.0.1");
  const url = new URL(await app.getUrl());
  return {
    ...createClient(url, (path, base, { headers, ...init }) => sendTo(`${url.origin}${path}`, {
      ...init,
      headers: { ...headers, Host: base.host },
    })),
    logs,
    storedMcpToken: (id) => admin.query(`SELECT * FROM "${schema}".mcp_token WHERE id = $1`, [id]),
    expireMcpToken: (id) => admin.query(`UPDATE "${schema}".mcp_token SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE id = $1`, [id]),
    blockMcpReads: () => admin.query(`ALTER TABLE "${schema}".item_version RENAME TO inaccessible_version`),
    applyWithheldMigration: () => migrate(databaseUrl, { schema, demo: true }),
    seedPreview: () => migrate(databaseUrl, { schema, demo: true, seedDemo: true }),
    seedOpenChanges: (author, changes) => admin.transaction(async (tx) => {
      for (const { id, title, createdAt, items } of changes) {
        await tx.query(`INSERT INTO "${schema}".change_record (id, title, author, created_at) VALUES ($1, $2, $3, $4)`,
          [id, title, author, createdAt]);
        for (const [position, { key, version }] of items.entries()) {
          await tx.query(`INSERT INTO "${schema}".change_item (change_id, item_key, position, to_version) VALUES ($1, $2, $3, $4)`,
            [id, key, position, version]);
        }
      }
    }),
    blockChangeInserts: () => admin.query(`ALTER TABLE "${schema}".change_record ADD CHECK (false)`),
    audit: () => admin.query(`SELECT actor, object FROM "${schema}".audit ORDER BY id`),
    deleteAudit: (id) => admin.query(`DELETE FROM "${schema}".audit WHERE object = $1`, [id]),
    deleteVersion: (key) => admin.query(`DELETE FROM "${schema}".item_version WHERE item_key = $1`, [key]),
  };
}
