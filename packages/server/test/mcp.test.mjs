import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { backend } from "../test-support/harness.mjs";
import { review, submit } from "../../worker/test-support/changes.mjs";
import { read } from "../../worker/test-support/http.mjs";
import { keyFor, rule, save } from "../../worker/test-support/items.mjs";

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

test("a real MCP SDK client reads approved versions without seeing later drafts or writing", enabled, async (t) => {
  const api = await backend(t, { mcp: true });
  const [member, maintainer, admin] = await Promise.all(["member", "maintainer", "admin"].map(api.signIn));
  const baseline = rule("demo/approved", "Approved snapshot example.");
  const { key, draft } = await read(await save(api, member, baseline));
  const change = await read(await submit(api, member, [{ key, etag: draft.etag }]), 201);
  await read(await review(api, maintainer, change.id, "approve"));
  await read(await save(api, member, { ...baseline, body: "A private draft change." }, draft.etag));
  const privateRule = rule("demo/draft-only", "Not approved.");
  await read(await save(api, member, privateRule));
  const { token, secret } = await read(await issue(api, admin), 201);

  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const client = new Client({ name: "synthetic-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("/mcp", api.url), {
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  });
  t.after(() => client.close());
  await client.connect(transport);
  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map(({ name }) => name).sort(), ["get_standard", "list_standards"]);
  const list = await client.callTool({ name: "list_standards", arguments: { kind: "rule" } });
  assert.deepEqual(list.structuredContent.items.map(({ key, version }) => ({ key, version })), [{ key, version: 1 }]);
  const detail = await client.callTool({ name: "get_standard", arguments: { key } });
  assert.deepEqual(detail.structuredContent.item, baseline);
  const blocked = await client.callTool({ name: "get_standard", arguments: { key: keyFor(privateRule) } });
  assert.equal(blocked.isError, true);
  assert.equal((await api.request("/api/items", { headers: { Authorization: `Bearer ${secret}` } })).status, 401);
  await api.blockMcpReads();
  const unavailable = await client.callTool({ name: "get_standard", arguments: { key } });
  assert.deepEqual(unavailable.content, [{ type: "text", text: "Approved Standards could not be read." }]);
  assert.equal(unavailable.isError, true);
  assert.ok(api.logs.some(({ event, tool }) => event === "mcp.tool_failed" && tool === "get_standard"));
  assert.equal((await api.request(`${path}/${token.id}`, { ...admin, method: "DELETE" })).status, 204);
  assert.equal((await mcp(api, secret)).status, 401);
});
