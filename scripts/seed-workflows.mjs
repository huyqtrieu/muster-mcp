import { parseArgs } from "node:util";
import fixtures from "../fixtures/authoring-preview.json" with { type: "json" };

// Adds the sample Skills, Templates, Commands and workflows from fixtures/authoring-preview.json to a running local console,
// with the Rules those Skills and Commands link, through its HTTP API and the demo personas: the member authors and
// submits, the maintainer reviews. Linked Rules and Templates come first, because a draft save refuses a link to an item
// the workspace doesn't have, and the workflows that use Skills and Templates are approved after them. Keys that already
// exist are skipped, so running it again changes nothing.
const usage = "Usage: node scripts/seed-workflows.mjs [--origin http://127.0.0.1:8787]";
const keyFor = ({ kind, id }) => `${kind}:${id}`;
const itemPath = (key) => `/api/items/${encodeURIComponent(key)}`;
const isLoopback = (hostname) => hostname === "localhost" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/u.test(hostname);

function readOrigin(argv) {
  const { values } = parseArgs({ args: argv, options: { origin: { type: "string", default: "http://127.0.0.1:8787" } } });
  let url;
  try {
    url = new URL(values.origin);
  } catch {
    throw new Error(`"${values.origin}" isn't a URL. ${usage}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`Use an http origin. ${usage}`);
  if (!isLoopback(url.hostname)) {
    throw new Error(`Refusing to seed ${url.origin}: the seeder only writes to a local console on a loopback host (127.0.0.1, localhost or [::1]).`);
  }
  return url.origin;
}

function client(origin) {
  return async function request(path, { cookie, method = "GET", json, headers = {}, allow = [] } = {}) {
    const response = await fetch(new URL(path, origin), {
      method,
      headers: {
        Accept: "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
        ...(method !== "GET" ? { Origin: origin, "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: json === undefined ? undefined : JSON.stringify(json),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok && !allow.includes(response.status)) {
      const problem = await response.json().catch(() => ({}));
      const found = (problem.diagnostics ?? []).map(({ field, message }) => `\n  ${field}: ${message}`).join("");
      throw new Error(`${method} ${path}: HTTP ${response.status} ${problem.detail ?? problem.error ?? ""}${found}`);
    }
    return response;
  };
}

async function seed(origin) {
  const request = client(origin);
  const signIn = async (persona) => {
    const response = await request("/api/dev/session", { method: "POST", json: { persona } });
    const cookie = response.headers.get("set-cookie")?.split(";", 1)[0];
    if (!cookie) throw new Error(`Demo sign-in gave no session for ${persona}. Is demo sign-in enabled on ${origin}?`);
    return cookie;
  };

  const order = ["rule", "template", "skill", "command", "workflow"];
  // Only the Rules a seeded Skill or Command links; the rest of the preview's Rules aren't part of this sample.
  const linkedRules = new Set(fixtures.items.flatMap((item) => item.kind === "skill" || item.kind === "command" ? item.rules ?? [] : []));
  // The Worker has no Classification, so the sample items go in without their stack labels.
  const seeded = fixtures.items.filter(({ kind, id }) => order.includes(kind) && (kind !== "rule" || linkedRules.has(id)))
    .map(({ classification: _classification, ...item }) => item)
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const keys = new Set(seeded.map(keyFor));
  // A Change is submitted with the seeded items it selects, so a Rule approved beside a Skill comes too.
  const changes = fixtures.actions.filter(({ type, keys: listed }) => type === "change" && listed.some((key) => keys.has(key)));
  const sessions = [];
  try {
    const member = await signIn("member");
    sessions.push(member);
    const created = new Map();
    const skipped = [];
    for (const item of seeded) {
      const key = keyFor(item);
      const existing = await request(itemPath(key), { cookie: member, allow: [404] });
      if (existing.status !== 404) {
        skipped.push(key);
        continue;
      }
      const saved = await request(`${itemPath(key)}/draft`, {
        method: "PUT", cookie: member, headers: { "If-Match": "*" }, json: item, allow: [412],
      });
      // 412: someone saved the key since it was checked, so it counts as existing.
      if (saved.status === 412) skipped.push(key);
      else created.set(key, { key, etag: (await saved.json()).draft.etag, status: "draft" });
    }

    let reviewer;
    for (const change of changes) {
      const items = change.keys.flatMap((key) => created.has(key) ? [created.get(key)] : []);
      if (!items.length) continue;
      const response = await request("/api/changes", {
        method: "POST", cookie: member, json: { title: change.title, items: items.map(({ key, etag }) => ({ key, etag })) },
      });
      const { id } = await response.json();
      const decision = { approved: "approve", rejected: "reject" }[change.status];
      if (decision) {
        if (!reviewer) sessions.push(reviewer = await signIn("maintainer"));
        await request(`/api/changes/${id}/review`, { method: "POST", cookie: reviewer, json: { decision, note: change.note } });
      }
      for (const item of items) item.status = { approved: "approved", rejected: "rejected", open: "in review" }[change.status];
    }

    for (const { key, status } of created.values()) console.log(`Created ${key} (${status})`);
    for (const key of skipped) console.log(`Skipped ${key} (already exists)`);
    console.log(`Created ${created.size} and skipped ${skipped.length} of ${seeded.length} items on ${origin}.`);
  } finally {
    for (const cookie of sessions) await request("/api/dev/session", { method: "DELETE", cookie }).catch(() => {});
  }
}

try {
  await seed(readOrigin(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
