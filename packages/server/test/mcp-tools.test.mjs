import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { rule, workflow } from "../../worker/test-support/items.mjs";
import { startStubMcp } from "../test-support/mcp-stub.mjs";

const token = "stub-token";
const digestOf = (n) => n.toString(16).padStart(12, "0");

async function connect(t, options) {
  const stub = await startStubMcp({ token, ...options });
  t.after(() => stub.close());
  const client = new Client({ name: "stub-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(new URL(stub.url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }));
  return client;
}

const entry = (item, n) => ({ key: `${item.kind}:${item.id}`, version: 1, digest: digestOf(n), item });
const rules = (count) => Array.from({ length: count }, (_, n) => entry(rule(`r${String(n).padStart(3, "0")}`), n));

test("lists four read-only tools", async (t) => {
  const client = await connect(t, { items: rules(1) });
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), ["export_standards", "get_standard", "list_standards", "list_workflows"]);
  for (const tool of tools) assert.equal(tool.annotations.readOnlyHint, true);
});

test("export pages through every approved item with a stable catalog", async (t) => {
  const items = rules(60);
  const client = await connect(t, { items });
  const first = (await client.callTool({ name: "export_standards", arguments: {} })).structuredContent;
  assert.equal(first.items.length, 50);
  assert.equal(first.next, first.items[49].key);
  const second = (await client.callTool({ name: "export_standards", arguments: { after: first.next } })).structuredContent;
  assert.equal(second.items.length, 10);
  assert.equal(second.next, null);
  assert.equal(first.catalog, second.catalog);
  const lines = items.map(({ key, version, digest }) => `${key}@${version}:${digest}`).sort();
  assert.equal(first.catalog, createHash("sha256").update(lines.join("\n"), "utf8").digest("hex"));
});

test("list_workflows returns only workflows with their step count", async (t) => {
  const client = await connect(t, { items: [...rules(2), entry(workflow("flow"), 7)] });
  const { items, next } = (await client.callTool({ name: "list_workflows", arguments: {} })).structuredContent;
  assert.deepEqual(items, [{ key: "workflow:flow", name: "Plan, Implement, Review", version: 1, digest: digestOf(7), steps: 3 }]);
  assert.equal(next, null);
});
