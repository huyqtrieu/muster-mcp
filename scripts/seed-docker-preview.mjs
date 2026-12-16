import { access, writeFile } from "node:fs/promises";
import fixtures from "../fixtures/authoring-preview.json" with { type: "json" };

const origin = "http://127.0.0.1:8787";
const marker = "/preview-state/.authoring-demo-seeded";
const keyFor = ({ kind, id }) => `${kind}:${id}`;

async function request(path, { cookie, method = "GET", json, headers = {} } = {}) {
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
  if (!response.ok) {
    const problem = await response.json();
    throw new Error(`${method} ${path}: HTTP ${response.status} ${problem.detail ?? problem.error ?? ""}`);
  }
  return response;
}

async function signIn(persona) {
  const response = await request("/api/dev/session", { method: "POST", json: { persona } });
  const cookie = response.headers.get("set-cookie")?.split(";", 1)[0];
  if (!cookie) throw new Error(`Missing session for ${persona}.`);
  return cookie;
}

async function alreadySeeded() {
  try {
    await access(marker);
    return true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return false;
  }
}

async function main() {
  if (process.env.STD_DOCKER_PREVIEW !== "1") {
    throw new Error("Run the seeder inside the Docker preview container only.");
  }
  if (await alreadySeeded()) {
    console.log("The Docker preview is already seeded; existing drafts are unchanged.");
    return;
  }

  const member = await signIn("member");
  let reviewer;
  try {
    const [catalog, changes] = await Promise.all([
      request("/api/items", { cookie: member }).then((response) => response.json()),
      request("/api/changes", { cookie: member }).then((response) => response.json()),
    ]);
    if (catalog.items.length || changes.changes.length) {
      throw new Error("Preview already contains authoring data. The seeder only writes to an empty preview.");
    }
    reviewer = await signIn("maintainer");
    await seed(member, reviewer);
    await writeFile(marker, "seeded\n", { flag: "wx" });
    const changesCount = fixtures.actions.filter(({ type }) => type === "change").length;
    console.log(`Seeded ${fixtures.items.length} items and ${changesCount} changes.`);
  } finally {
    for (const cookie of reviewer ? [member, reviewer] : [member]) {
      await request("/api/dev/session", { method: "DELETE", cookie });
    }
  }
}

async function seed(member, reviewer) {
  async function save(item, etag = "*") {
    const key = keyFor(item);
    const response = await request(`/api/items/${encodeURIComponent(key)}/draft`, {
      method: "PUT", cookie: member, headers: { "If-Match": etag }, json: item,
    });
    const { draft } = await response.json();
    return { key, etag: draft.etag };
  }

  async function submit(title, items, decision, note) {
    const response = await request("/api/changes", { method: "POST", cookie: member, json: { title, items } });
    const change = await response.json();
    if (decision) {
      await request(`/api/changes/${change.id}/review`, { method: "POST", cookie: reviewer, json: { decision, note } });
    }
  }

  // The Worker preview has no Classification, so labels and the classification on items belong to the Nest preview only.
  const examples = new Map(fixtures.items.map(({ classification: _classification, ...item }) => [keyFor(item), item]));
  const drafts = new Map();
  for (const item of examples.values()) {
    const draft = await save(item);
    drafts.set(draft.key, draft);
  }
  for (const action of fixtures.actions) {
    if (action.type === "revise-rule") {
      const { key, body } = action;
      const item = { ...examples.get(key), body };
      drafts.set(key, await save(item, drafts.get(key).etag));
      examples.set(key, item);
    } else {
      const decision = { approved: "approve", rejected: "reject" }[action.status];
      await submit(action.title, action.keys.map((key) => drafts.get(key)), decision, action.note);
    }
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
