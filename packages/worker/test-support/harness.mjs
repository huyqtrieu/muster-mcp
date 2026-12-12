import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createClient } from "./http.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = fileURLToPath(new URL("../.wrangler/test-tmp/", import.meta.url));
mkdirSync(scratch, { recursive: true });
process.env.TMPDIR = scratch;
process.env.CLOUDFLARE_SEND_METRICS = "false";
process.env.WRANGLER_SEND_METRICS = "false";
const { createTestHarness, experimental_readRawConfig } = await import("wrangler");

export async function backend(t, { enabled = true, migrate = true } = {}) {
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
  if (migrate) await worker.applyD1Migrations("DB");

  const origin = new URL("http://127.0.0.1:8787");
  return {
    ...createClient(origin, (path, base, init) => worker.fetch(`${base.origin}${path}`, init)),
    url,
    audit: async () => (await (await worker.getEnv()).DB.prepare("SELECT actor, object FROM audit ORDER BY id").all()).results,
    deleteAudit: async (id) => (await worker.getEnv()).DB.prepare("DELETE FROM audit WHERE object = ?").bind(id).run(),
    deleteVersion: async (key) => (await worker.getEnv()).DB.prepare("DELETE FROM item_version WHERE item_key = ?").bind(key).run(),
  };
}
