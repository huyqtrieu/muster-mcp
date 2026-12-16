import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/client/validators/ajv";
import { renderDelivered } from "@std/core";
import { backend } from "../test-support/harness.mjs";
import { review, submit } from "../../worker/test-support/changes.mjs";
import { read } from "../../worker/test-support/http.mjs";
import { command, keyFor, rule, save, skill, template, workflow } from "../../worker/test-support/items.mjs";

const enabled = { skip: process.env.STD_AUTHORING_BACKEND !== "postgres" };
const path = "/api/mcp/tokens";
const recipientEmail = "member@example.test";
const issue = (api, issuer, name = "My laptop", recipient = recipientEmail) =>
  api.request(path, { ...issuer, method: "POST", json: { name, recipientEmail: recipient } });

function mcp(api, token, headers = {}) {
  return api.request("/mcp", {
    method: "POST", origin: headers.Origin ?? api.url.origin,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      Accept: "application/json, text/event-stream", ...headers,
    },
    json: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });
}

test("the local MCP feature is opt-in and its token routes require a demo session", enabled, async (t) => {
  const off = await backend(t);
  const user = await off.signIn("member");
  assert.equal((await read(await off.request("/api/me", user))).mcpConnect, undefined);
  assert.equal((await issue(off, user)).status, 404);
  assert.equal((await mcp(off)).status, 404);

  const api = await backend(t, { mcp: true });
  assert.equal((await issue(api)).status, 401);
  const member = await api.signIn("member");
  assert.equal((await read(await api.request("/api/me", member))).mcpConnect, true);
  assert.equal((await issue(api, member)).status, 403);
  const admin = await api.signIn("admin");
  assert.equal((await api.request(path, { ...admin, method: "POST", origin: "https://example.test", json: { name: "Laptop", recipientEmail } })).status, 403);
  await read(await mcp(api), 401);
});

test("admin issuance and revocation are per recipient; members see only their own metadata", enabled, async (t) => {
  const api = await backend(t, { mcp: true });
  const [member, other, admin] = await Promise.all(["member", "maintainer", "admin"].map(api.signIn));
  assert.equal((await issue(api, other)).status, 403);
  assert.equal((await issue(api, admin, "Unknown", "unknown@example.test")).status, 404);
  const responses = await Promise.all(["Laptop", "Home", "Work", "Extra"].map(name => issue(api, admin, name)));
  assert.deepEqual(responses.map(r => r.status).sort(), [201, 201, 201, 409]);
  const created = await Promise.all(responses.filter(r => r.status === 201).map(r => read(r, 201)));
  assert.equal(new Set(created.map(({ secret }) => secret)).size, 3);
  const [{ secret, token }] = created;
  assert.equal(token.recipientEmail, recipientEmail);
  assert.ok(secret.startsWith("std_mcp_") && secret.length > 50);
  const list = await read(await api.request(path, member));
  assert.equal(list.tokens.length, 3);
  assert.equal((await read(await api.request(path, admin))).tokens.length, 3);
  assert.ok(!JSON.stringify(list).includes(secret));
  assert.ok(!JSON.stringify(await api.storedMcpToken(token.id)).includes(secret));
  assert.ok(!JSON.stringify(api.logs).includes(secret));
  assert.deepEqual(await read(await api.request(path, other)), { tokens: [] });
  assert.equal((await api.request(`${path}/${token.id}`, { ...member, method: "DELETE" })).status, 403);
  assert.equal((await api.request(`${path}/${token.id}`, { ...admin, method: "DELETE" })).status, 204);
  assert.equal((await mcp(api, secret)).status, 401);
  assert.equal((await issue(api, admin, "Replacement")).status, 201);
});

test("MCP rejects expired tokens, foreign origins, and tokens of disabled or later re-enabled members", enabled, async (t) => {
  const api = await backend(t, { mcp: true });
  const admin = await api.signIn("admin");
  const expiring = await read(await issue(api, admin), 201);
  await api.expireMcpToken(expiring.token.id);
  assert.equal((await mcp(api, expiring.secret)).status, 401);
  const { secret } = await read(await issue(api, admin), 201);
  assert.equal((await mcp(api, secret, { Origin: "https://example.test" })).status, 403);
  const patch = disabled => api.request("/api/members/member@example.test", { ...admin, method: "PATCH", json: { role: "member", disabled } });
  await read(await patch(true));
  assert.equal((await mcp(api, secret)).status, 401);
  assert.equal((await issue(api, admin)).status, 404);
  await read(await patch(false));
  assert.equal((await mcp(api, secret)).status, 401);
});

test("the one-time admin cutover revokes previously active tokens without deleting their records", enabled, async (t) => {
  const id = randomUUID();
  const secret = `std_mcp_${id}_${randomBytes(32).toString("base64url")}`;
  const api = await backend(t, {
    mcp: true,
    prepareLegacyTokens: async (db, schema) => {
      await db.query(`INSERT INTO "${schema}".member (email, role) VALUES ($1, 'member')`, [recipientEmail]);
      await db.query(`
        INSERT INTO "${schema}".mcp_token (id, email, name, hash, created_at, expires_at)
        VALUES ($1, $2, 'Legacy token', $3, now(), now() + interval '1 day')
      `, [id, recipientEmail, createHash("sha256").update(secret).digest("hex")]);
    },
  });
  const [row] = await api.storedMcpToken(id);
  assert.ok(row?.revoked_at);
  assert.equal((await mcp(api, secret)).status, 401);
  const admin = await api.signIn("admin");
  assert.deepEqual(await read(await api.request(path, admin)), { tokens: [] });
  const current = await read(await issue(api, admin), 201);
  await api.seedPreview();
  assert.equal((await mcp(api, current.secret)).status, 200);
});

test("2025 and pinned 2026 MCP clients read only approved versions on the same endpoint", enabled, async (t) => {
  const api = await backend(t, { mcp: true });
  const [member, maintainer, admin] = await Promise.all(["member", "maintainer", "admin"].map(api.signIn));
  const baseline = rule("demo/café-approved", "Approved snapshot example.");
  const { key, draft } = await read(await save(api, member, baseline));
  const change = await read(await submit(api, member, [{ key, etag: draft.etag }]), 201);
  await read(await review(api, maintainer, change.id, "approve"));
  await read(await save(api, member, { ...baseline, body: "A private draft change." }, draft.etag));
  const privateRule = rule("demo/draft-only", "Not approved.");
  await read(await save(api, member, privateRule));
  const fixtures = JSON.parse(await readFile(new URL("../../../fixtures/golden/authored.json", import.meta.url)));
  const extra = [];
  // Settings supply the vocabulary for the Agent Profile; Kit files carry their exact content.
  for (const kind of ["settings", "stack", "kit", "agent", "project", "fixture"]) {
    const item = fixtures.find((entry) => entry.kind === kind);
    if (kind === "agent") item.native.effort = "xhigh";
    if (kind === "kit") {
      const body = "A sample file.\n";
      item.files = [{
        path: "example.txt", body, bytes: Buffer.byteLength(body), sha256: createHash("sha256").update(body).digest("hex"),
      }];
    }
    const saved = await read(await save(api, member, item));
    const pending = await read(await submit(api, member, [{ key: saved.key, etag: saved.draft.etag }]), 201);
    await read(await review(api, maintainer, pending.id, "approve"));
    extra.push({ key: saved.key, version: 1, digest: saved.draft.digest, item });
  }
  const { token, secret } = await read(await issue(api, admin), 201);

  const { Client, StreamableHTTPClientTransport } = await import("@modelcontextprotocol/client");
  const replies = new Map();
  const clients = await Promise.all([false, true].map(async (pinned) => {
    const client = new Client(
      { name: "synthetic-test", version: "1.0.0" },
      pinned ? { versionNegotiation: { mode: { pin: "2026-07-28" } } } : {},
    );
    const responses = [];
    replies.set(client, responses);
    t.after(() => client.close());
    await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", api.url), {
      requestInit: { headers: { Authorization: `Bearer ${secret}` } },
      fetch: async (url, init) => {
        const response = await fetch(url, init);
        if (init?.method === "POST" && response.status === 200) {
          responses.push(response.headers.get("cache-control"));
        }
        return response;
      },
    }));
    assert.match(client.getNegotiatedProtocolVersion(), pinned ? /^2026-07-28$/u : /^2025-/u);
    return client;
  }));
  for (const client of clients) {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(({ name }) => name).sort(), ["export_standards", "get_standard", "list_standards", "list_workflows"]);
    const getTool = tools.find(({ name }) => name === "get_standard");
    const listTool = tools.find(({ name }) => name === "list_standards");
    assert.equal(getTool.title, "Get standard");
    assert.equal(listTool.title, "List standards");
    for (const tool of tools) {
      assert.equal(tool.annotations.readOnlyHint, true);
      assert.equal(tool.inputSchema.type, "object");
      assert.equal(tool.outputSchema.type, "object");
    }
    assert.deepEqual(getTool.inputSchema.required, ["key"]);
    assert.deepEqual(Object.keys(listTool.inputSchema.properties).sort(), ["after", "kind", "roles", "stacks", "tags"]);
    assert.deepEqual([...getTool.outputSchema.required].sort(), ["digest", "item", "key", "version"]);
    assert.deepEqual([...listTool.outputSchema.required].sort(), ["items", "next"]);

    const list = await client.callTool({ name: "list_standards", arguments: { kind: "rule" } });
    assert.deepEqual(list.structuredContent, {
      items: [{ key, kind: "rule", id: baseline.id, version: 1 }],
      next: null,
    });
    const detail = await client.callTool({ name: "get_standard", arguments: { key: key.normalize("NFD") } });
    assert.deepEqual(detail.structuredContent, { key, version: 1, digest: draft.digest, item: baseline });
    const validator = new AjvJsonSchemaValidator();
    const validateDetail = validator.getValidator(getTool.outputSchema);
    const validateKey = validator.getValidator(getTool.inputSchema);
    const validateCursor = validator.getValidator(listTool.inputSchema);
    const requiredFields = {
      rule: "body", agent: "instructions", stack: "detect", kit: "files",
      project: "log_paths", settings: "tasks", fixture: "expect",
    };
    for (const payload of [detail.structuredContent, ...extra]) {
      const { [requiredFields[payload.item.kind]]: _omitted, ...incomplete } = payload.item;
      assert.equal(validateDetail({ ...payload, item: incomplete }).valid, false, `missing ${payload.item.kind} content`);
      assert.equal(validateDetail(payload).valid, true, `valid ${payload.item.kind} detail`);
    }
    assert.equal(validateKey({ key }).valid, true);
    assert.equal(validateCursor({ after: key }).valid, true);
    for (const invalid of ["café-approved", "rule:", "other:sample", "rule:two:colons"]) {
      assert.equal(validateKey({ key: invalid }).valid, false, `invalid key: ${invalid}`);
      assert.equal(validateCursor({ after: invalid }).valid, false, `invalid cursor: ${invalid}`);
    }
    assert.equal(validateDetail({ ...detail.structuredContent, key: "missing-kind" }).valid, false);
    for (const stored of extra) {
      // An Agent Profile also says what it delivers; without links, that is its own instructions.
      const expected = stored.item.kind === "agent" ? {
        ...stored, linked: { rules: [], templates: [], skills: [], missing: [] }, delivered: stored.item.instructions,
      } : stored;
      const response = await client.callTool({ name: "get_standard", arguments: { key: expected.key } });
      assert.deepEqual(response.structuredContent, expected);
      assert.deepEqual(JSON.parse(response.content[0].text), expected);
    }
    for (const response of [list, detail]) {
      assert.ok(!response.isError);
      const [text] = response.content;
      assert.equal(text.type, "text");
      assert.deepEqual(JSON.parse(text.text), response.structuredContent);
    }
    const blocked = await client.callTool({ name: "get_standard", arguments: { key: keyFor(privateRule) } });
    assert.equal(blocked.isError, true);
    assert.deepEqual(blocked.content, [{ type: "text", text: "No approved Standard matches that key." }]);
  }
  for (const responses of replies.values()) {
    assert.ok(responses.length > 0);
    for (const cacheControl of responses) assert.equal(cacheControl, "no-store");
  }
  assert.equal((await api.request("/api/items", { headers: { Authorization: `Bearer ${secret}` } })).status, 401);
  await api.blockMcpReads();
  for (const client of clients) {
    const unavailable = await client.callTool({ name: "get_standard", arguments: { key } });
    assert.deepEqual(unavailable.content, [{ type: "text", text: "Approved Standards could not be read." }]);
    assert.equal(unavailable.isError, true);
  }
  assert.ok(api.logs.some(({ event, tool }) => event === "mcp.tool_failed" && tool === "get_standard"));
  assert.equal((await api.request(`${path}/${token.id}`, { ...admin, method: "DELETE" })).status, 204);
  const revoked = await mcp(api, secret);
  assert.equal(revoked.status, 401);
  assert.equal(revoked.headers.get("www-authenticate"), "Bearer");
  for (const client of clients) {
    await assert.rejects(client.listTools(), { status: 401 });
  }
});

test("MCP lists and reads an approved workflow", enabled, async (t) => {
  const api = await backend(t, { mcp: true });
  const [member, maintainer, admin] = await Promise.all(["member", "maintainer", "admin"].map(api.signIn));
  const flow = workflow("team/delivery");
  const { key, draft } = await read(await save(api, member, flow));
  const change = await read(await submit(api, member, [{ key, etag: draft.etag }]), 201);
  await read(await review(api, maintainer, change.id, "approve"));
  const { secret } = await read(await issue(api, admin), 201);

  const { Client, StreamableHTTPClientTransport } = await import("@modelcontextprotocol/client");
  const client = new Client({ name: "synthetic-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", api.url), {
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  }));
  const list = await client.callTool({ name: "list_standards", arguments: { kind: "workflow" } });
  assert.deepEqual(list.structuredContent, {
    items: [{ key, kind: "workflow", id: flow.id, version: 1 }],
    next: null,
  });
  const detail = await client.callTool({ name: "get_standard", arguments: { key } });
  assert.ok(!detail.isError, JSON.stringify(detail.content));
  assert.deepEqual(detail.structuredContent, { key, version: 1, digest: draft.digest, item: flow });
  assert.deepEqual(detail.structuredContent.item.steps, flow.steps);
});

test("MCP lists and exports an approved Skill and Template and never a draft", enabled, async (t) => {
  const api = await backend(t, { mcp: true });
  const [member, maintainer, admin] = await Promise.all(["member", "maintainer", "admin"].map(api.signIn));
  const approvedSkill = skill("create-pr");
  const approvedTemplate = template("pr-description");
  const saved = [];
  for (const item of [approvedSkill, approvedTemplate]) saved.push(await read(await save(api, member, item)));
  const change = await read(await submit(api, member, saved.map(({ key, draft }) => ({ key, etag: draft.etag }))), 201);
  await read(await review(api, maintainer, change.id, "approve"));
  const draftOnly = skill("draft-only");
  await read(await save(api, member, draftOnly));
  const { secret } = await read(await issue(api, admin), 201);
  const { Client, StreamableHTTPClientTransport } = await import("@modelcontextprotocol/client");
  const client = new Client({ name: "synthetic-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", api.url), {
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  }));
  const skills = await client.callTool({ name: "list_standards", arguments: { kind: "skill" } });
  assert.deepEqual(skills.structuredContent, {
    items: [{ key: "skill:create-pr", kind: "skill", id: "create-pr", version: 1 }], next: null,
  });
  const templates = await client.callTool({ name: "list_standards", arguments: { kind: "template" } });
  assert.deepEqual(templates.structuredContent.items.map(({ key }) => key), ["template:pr-description"]);
  const detail = await client.callTool({ name: "get_standard", arguments: { key: "skill:create-pr" } });
  assert.ok(!detail.isError, JSON.stringify(detail.content));
  assert.deepEqual(detail.structuredContent.item, approvedSkill);
  const { structuredContent } = await client.callTool({ name: "export_standards", arguments: {} });
  assert.deepEqual(structuredContent.items.map(({ key, item }) => [key, item]), [
    ["skill:create-pr", approvedSkill], ["template:pr-description", approvedTemplate],
  ]);
});

test("MCP lists, reads and exports an approved Command and never a draft", enabled, async (t) => {
  const api = await backend(t, { mcp: true });
  const [member, maintainer, admin] = await Promise.all(["member", "maintainer", "admin"].map(api.signIn));
  const approved = command("review-pr");
  const saved = await read(await save(api, member, approved));
  const change = await read(await submit(api, member, [{ key: saved.key, etag: saved.draft.etag }]), 201);
  await read(await review(api, maintainer, change.id, "approve"));
  await read(await save(api, member, command("draft-only")));
  const { secret } = await read(await issue(api, admin), 201);
  const { Client, StreamableHTTPClientTransport } = await import("@modelcontextprotocol/client");
  const client = new Client({ name: "synthetic-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", api.url), {
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  }));
  const list = await client.callTool({ name: "list_standards", arguments: { kind: "command" } });
  assert.deepEqual(list.structuredContent, {
    items: [{ key: "command:review-pr", kind: "command", id: "review-pr", version: 1 }], next: null,
  });
  const detail = await client.callTool({ name: "get_standard", arguments: { key: "command:review-pr" } });
  assert.ok(!detail.isError, JSON.stringify(detail.content));
  assert.deepEqual(detail.structuredContent.item, approved);
  assert.equal(detail.structuredContent.item.body, approved.body);
  const { structuredContent } = await client.callTool({ name: "export_standards", arguments: {} });
  assert.deepEqual(structuredContent.items.map(({ key, item }) => [key, item]), [["command:review-pr", approved]]);
});

test("MCP get_standard delivers a Skill, Command or Agent Profile with the approved versions it links", enabled, async (t) => {
  const api = await backend(t, { mcp: true });
  const [member, maintainer, admin] = await Promise.all(["member", "maintainer", "admin"].map(api.signIn));
  // Saved as drafts and never approved, so delivery lists them as not included.
  for (const item of [rule("team/draft-only", "Not approved."), skill("draft-only")]) await read(await save(api, member, item));
  const size = rule("team/pr-size", "Keep a pull request under 400 lines.");
  const pr = template("pr-description");
  const createPr = { ...skill("create-pr"), rules: ["team/pr-size", "team/draft-only"], templates: ["pr-description"] };
  const reviewPr = { ...command("review-pr"), rules: ["team/pr-size"], templates: ["pr-description"] };
  const reviewer = {
    kind: "agent", id: "reviewer", rules: ["team/**"], kits: [], brief_cap: 5000, done: ["List the findings."], skip: false,
    instructions: "Review the change.\n", skills: ["create-pr", "draft-only"], templates: ["pr-description"],
  };
  const saved = new Map();
  for (const item of [size, pr, createPr, reviewPr, reviewer]) {
    const { key, draft } = await read(await save(api, member, item));
    saved.set(key, draft);
  }
  const change = await read(await submit(api, member, [...saved].map(([key, draft]) => ({ key, etag: draft.etag }))), 201);
  await read(await review(api, maintainer, change.id, "approve"));
  // A newer draft of a linked Rule is not what agents get.
  await read(await save(api, member, { ...size, body: "A private draft change." }, saved.get("rule:team/pr-size").etag));
  const { secret } = await read(await issue(api, admin), 201);
  const { Client, StreamableHTTPClientTransport } = await import("@modelcontextprotocol/client");
  const client = new Client({ name: "synthetic-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", api.url), {
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  }));
  const get = async (key) => {
    const response = await client.callTool({ name: "get_standard", arguments: { key } });
    assert.ok(!response.isError, JSON.stringify(response.content));
    return response.structuredContent;
  };
  const approved = [size, pr, createPr];
  const sizeLink = { key: "rule:team/pr-size", version: 1, level: "must", body: size.body };
  const prLink = { key: "template:pr-description", version: 1, name: pr.name, body: pr.body };
  const base = (item) => {
    const key = `${item.kind}:${item.id}`;
    return { key, version: 1, digest: saved.get(key).digest, item };
  };

  const skillDetail = await get("skill:create-pr");
  assert.deepEqual(skillDetail, {
    ...base(createPr),
    linked: { rules: [sizeLink], templates: [prLink], missing: ["rule:team/draft-only"] },
    delivered: renderDelivered(createPr, approved),
  });
  assert.ok(skillDetail.delivered.includes(`### team/pr-size (must)\n${size.body}`), skillDetail.delivered);
  assert.ok(!skillDetail.delivered.includes("A private draft change."));
  assert.ok(skillDetail.delivered.endsWith("Not yet approved, so not included: rule:team/draft-only."), skillDetail.delivered);

  assert.deepEqual(await get("command:review-pr"), {
    ...base(reviewPr),
    linked: { rules: [sizeLink], templates: [prLink], missing: [] },
    delivered: renderDelivered(reviewPr, approved),
  });
  assert.deepEqual(await get("agent:reviewer"), {
    ...base(reviewer),
    linked: {
      rules: [],
      templates: [prLink],
      skills: [{
        key: "skill:create-pr", version: 1, name: createPr.name, description: createPr.description, body: createPr.body,
        rules: [sizeLink], templates: [prLink],
      }],
      missing: ["skill:draft-only", "rule:team/draft-only"],
    },
    delivered: renderDelivered(reviewer, approved),
  });
  // A Rule keeps exactly the shape it had, at its approved version.
  assert.deepEqual(await get("rule:team/pr-size"), base(size));
  const blocked = await client.callTool({ name: "get_standard", arguments: { key: "skill:draft-only" } });
  assert.equal(blocked.isError, true);
});

test("export_standards never returns drafts", enabled, async (t) => {
  const api = await backend(t, { mcp: true });
  const [member, maintainer, admin] = await Promise.all(["member", "maintainer", "admin"].map(api.signIn));
  const baseline = rule("demo/export-approved", "Approved text.");
  const { key, draft } = await read(await save(api, member, baseline));
  const change = await read(await submit(api, member, [{ key, etag: draft.etag }]), 201);
  await read(await review(api, maintainer, change.id, "approve"));
  await read(await save(api, member, { ...baseline, body: "A private draft change." }, draft.etag));
  const { secret } = await read(await issue(api, admin), 201);
  const { Client, StreamableHTTPClientTransport } = await import("@modelcontextprotocol/client");
  const client = new Client({ name: "synthetic-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", api.url), {
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  }));
  const { structuredContent } = await client.callTool({ name: "export_standards", arguments: {} });
  assert.deepEqual(structuredContent.items, [{ key, version: 1, digest: draft.digest, item: baseline }]);
  assert.equal(structuredContent.next, null);
  assert.match(structuredContent.catalog, /^[0-9a-f]{64}$/u);
});
