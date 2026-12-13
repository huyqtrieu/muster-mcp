import assert from "node:assert/strict";
import test from "node:test";
import { backend } from "../test-support/harness.mjs";
import { review, submit } from "../../worker/test-support/changes.mjs";
import { read } from "../../worker/test-support/http.mjs";
import { itemPath, rule, save } from "../../worker/test-support/items.mjs";

const enabled = { skip: process.env.STD_AUTHORING_BACKEND !== "postgres" };
const labelsPath = "/api/classification/labels";
const addLabel = (api, actor, facet, value) =>
  api.request(labelsPath, { ...actor, method: "POST", json: { facet, value } });

test("only an admin can extend the shared classification vocabulary", enabled, async (t) => {
  const api = await backend(t);
  const [member, maintainer, admin] = await Promise.all(["member", "maintainer", "admin"].map(api.signIn));
  await read(await api.request(labelsPath), 401);
  await read(await addLabel(api, member, "stacks", "NestJS"), 403);
  await read(await addLabel(api, maintainer, "stacks", "NestJS"), 403);
  await read(await addLabel(api, admin, "category", "backend"), 422);
  await read(await addLabel(api, admin, "stacks", "  "), 422);

  const stack = { facet: "stacks", value: "nestjs" };
  assert.deepEqual(await read(await addLabel(api, admin, "stacks", " NestJS "), 201), stack);
  await read(await addLabel(api, admin, "stacks", "NESTJS"), 409);
  const role = { facet: "roles", value: "code-reviewer" };
  assert.deepEqual(await read(await addLabel(api, admin, "roles", "Code Reviewer"), 201), role);
  assert.deepEqual(await read(await api.request(labelsPath, member)), { labels: [role, stack] });
});

test("classification searches use the chosen facets of the draft or approved version", enabled, async (t) => {
  const api = await backend(t, { mcp: true });
  const [member, maintainer, admin] = await Promise.all(["member", "maintainer", "admin"].map(api.signIn));
  const ruleContent = rule("team/café-logging");
  const classification = { stacks: ["nestjs"], roles: ["reviewer"], tags: ["logging"] };
  const item = { ...ruleContent, classification };
  await read(await save(api, member, item), 422);
  for (const [facet, value] of [
    ["stacks", "nestjs"], ["stacks", "go"], ["roles", "reviewer"], ["tags", "logging"], ["tags", "testing"],
  ]) await read(await addLabel(api, admin, facet, value), 201);

  const { key, draft } = await read(await save(api, member, {
    ...item, classification: { ...classification, stacks: ["NestJS", "nestjs"] },
  }));
  assert.deepEqual(draft.item, item);
  await read(await save(api, member, {
    ...rule("team/other-stack"), classification: { ...classification, stacks: ["go"], tags: ["testing"] },
  }));
  await read(await save(api, member, {
    ...rule("team/no-role"), classification: { stacks: ["nestjs"], tags: ["logging"] },
  }));
  const project = await read(await save(api, member, {
    kind: "project", id: "team-api", match: { remotes: [], roots: ["team-api"] }, mode: "observe",
    ungated: [], stack_overrides: {}, log_paths: false, classification,
  }));
  const agent = await read(await save(api, member, {
    kind: "agent", id: "reviewer", instructions: "Review the proposed change.", done: ["Findings reported."],
    rules: [], kits: [], brief_cap: 6000, skip: false, classification,
  }));
  const excluded = await read(await save(api, member, {
    ...rule("team/zz-go-only"), classification: { stacks: ["go"], roles: ["reviewer"] },
  }));
  const change = await read(await submit(api, member, [draft, project.draft, agent.draft, excluded.draft]
    .map((version) => ({ key: `${version.item.kind}:${version.item.id}`, etag: version.etag }))), 201);
  await read(await review(api, maintainer, change.id, "approve"));

  // Fill the first page with Rules that match the stack and Role filters but lack Discovery Tags.
  const archive = await Promise.all(Array.from({ length: 50 }, async (_, index) => {
    const saved = await read(await save(api, member, {
      ...rule(`archive/untagged-${String(index).padStart(2, "0")}`),
      classification: { stacks: ["nestjs"], roles: ["reviewer"] },
    }));
    return { key: saved.key, etag: saved.draft.etag };
  }));
  const archiveChange = await read(await submit(api, member, archive), 201);
  await read(await review(api, maintainer, archiveChange.id, "approve"));

  const listCatalog = async (filters) => (await read(await api.request(`/api/items?kind=rule&${filters}`, member))).items;
  assert.deepEqual((await listCatalog("stacks=NestJS&roles=reviewer&tags=testing&tags=logging"))
    .map(({ key, classification }) => ({ key, classification })), [{ key, classification }]);
  const next = await read(await save(api, member, { ...item, classification: { ...classification, tags: ["testing"] } }, draft.etag));
  assert.equal(next.draft.digest, draft.digest, "discovery-only edits do not change the runtime content digest");
  assert.deepEqual(await listCatalog("stacks=nestjs&roles=reviewer&tags=logging"), []);
  assert.deepEqual((await listCatalog("stacks=nestjs&roles=reviewer&tags=testing")).map((entry) => entry.key), [key]);
  assert.deepEqual((await read(await api.request(`${itemPath(key)}/versions/1`, member))).item, item);

  const { secret } = await read(await api.request("/api/mcp/tokens", {
    ...admin, method: "POST", json: { name: "Synthetic test", recipientEmail: member.identity.email },
  }), 201);
  const { Client, StreamableHTTPClientTransport } = await import("@modelcontextprotocol/client");
  const clients = await Promise.all([{}, { versionNegotiation: { mode: { pin: "2026-07-28" } } }].map(async (options) => {
    const client = new Client({ name: "synthetic-classification-test", version: "1.0.0" }, options);
    t.after(() => client.close());
    await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", api.url), {
      requestInit: { headers: { Authorization: `Bearer ${secret}` } },
    }));
    return client;
  }));
  const listApproved = async (client, filters) => {
    const result = await client.callTool({ name: "list_standards", arguments: { kind: "rule", ...filters } });
    assert.ok(!result.isError);
    return result.structuredContent;
  };
  for (const client of clients) {
    const list = (filters) => listApproved(client, filters);
    const summary = { key, kind: "rule", id: item.id, version: 1, classification };
    assert.deepEqual((await list({ stacks: ["nestjs", "go"], roles: ["reviewer"], tags: ["logging"] })).items, [summary]);
    assert.deepEqual((await list({ after: key.normalize("NFD"), tags: ["logging"] })).items, []);
    assert.deepEqual((await list({ kind: "project", stacks: ["nestjs"] })).items.map((entry) => entry.key), [project.key]);
    assert.deepEqual((await list({ kind: "agent", roles: ["reviewer"] })).items.map((entry) => entry.key), [agent.key]);
    assert.deepEqual((await list({ tags: ["testing"] })).items, []);
    const approved = await client.callTool({ name: "get_standard", arguments: { key } });
    assert.deepEqual(approved.structuredContent.item, item);

    const filters = { stacks: ["NestJS"], roles: ["reviewer"] };
    const page = await list(filters);
    assert.deepEqual(page.items.map(({ key }) => key), archive.map(({ key }) => key));
    assert.equal(page.next, archive.at(-1).key);
    assert.deepEqual(await list({ ...filters, after: page.next }), { items: [summary], next: null });
  }
  const pending = await read(await submit(api, member, [{ key, etag: next.draft.etag }]), 201);
  await read(await review(api, maintainer, pending.id, "approve"));
  for (const client of clients) {
    assert.deepEqual((await listApproved(client, { tags: ["testing"] })).items.map(({ key, version }) => ({ key, version })),
      [{ key, version: 2 }]);
    assert.deepEqual((await listApproved(client, { tags: ["logging"] })).items, []);
  }
});
