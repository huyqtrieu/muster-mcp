import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { renderDelivered } from "@std/core";
import { command, rule, skill, template, workflow } from "../../worker/test-support/items.mjs";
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

const agent = (fields = {}) => ({
  kind: "agent", id: "reviewer", rules: ["team/**"], kits: [], brief_cap: 5000, done: ["List the findings."], skip: false,
  instructions: "Review the change.\n", ...fields,
});

test("get_standard returns a Skill, Command or Agent Profile with its approved links and the delivered text", async (t) => {
  // team/draft-only and skill:draft-only are not approved, so they are absent here and listed as missing.
  const size = rule("team/pr-size", "Keep a pull request under 400 lines.");
  const commits = { ...rule("team/commits", "Write commit subjects in the imperative."), level: "should" };
  const pr = template("pr-description");
  const notes = { ...template("review-notes", "## Blocking\n\n## Suggestions\n"), name: "Review notes" };
  const createPr = { ...skill("create-pr"), rules: ["team/pr-size", "team/draft-only", "team/commits"], templates: ["pr-description"] };
  const reviewPr = { ...command("review-pr"), rules: ["team/commits"], templates: ["review-notes"] };
  const reviewer = agent({ skills: ["create-pr", "draft-only"], templates: ["review-notes"] });
  const entries = [size, commits, pr, notes, createPr, reviewPr, reviewer].map((item, n) => ({ ...entry(item, n), version: n + 1 }));
  const items = entries.map(({ item }) => item);
  const client = await connect(t, { items: entries });
  const get = async (key) => {
    const response = await client.callTool({ name: "get_standard", arguments: { key } });
    assert.ok(!response.isError, JSON.stringify(response.content));
    assert.deepEqual(JSON.parse(response.content[0].text), response.structuredContent);
    return response.structuredContent;
  };
  const ref = (key) => entries.find((found) => found.key === key);
  const linkedRule = (key) => ({ key, version: ref(key).version, level: ref(key).item.level, body: ref(key).item.body });
  const linkedTemplate = (key) => ({ key, version: ref(key).version, name: ref(key).item.name, body: ref(key).item.body });

  const skillDetail = await get("skill:create-pr");
  assert.deepEqual(skillDetail, {
    ...ref("skill:create-pr"),
    linked: {
      rules: [linkedRule("rule:team/pr-size"), linkedRule("rule:team/commits")],
      templates: [linkedTemplate("template:pr-description")],
      missing: ["rule:team/draft-only"],
    },
    delivered: renderDelivered(createPr, items),
  });
  assert.ok(skillDetail.delivered.startsWith(`${createPr.body.trimEnd()}\n\n## Rules to follow first\nFollow these approved Rules before you start.\n### team/pr-size (must)\n`),
    skillDetail.delivered);
  assert.ok(skillDetail.delivered.endsWith("\n\nNot yet approved, so not included: rule:team/draft-only."), skillDetail.delivered);

  assert.deepEqual(await get("command:review-pr"), {
    ...ref("command:review-pr"),
    linked: { rules: [linkedRule("rule:team/commits")], templates: [linkedTemplate("template:review-notes")], missing: [] },
    delivered: renderDelivered(reviewPr, items),
  });

  const agentDetail = await get("agent:reviewer");
  assert.deepEqual(agentDetail, {
    ...ref("agent:reviewer"),
    linked: {
      rules: [],
      templates: [linkedTemplate("template:review-notes")],
      skills: [{
        key: "skill:create-pr", version: ref("skill:create-pr").version, name: createPr.name, description: createPr.description,
        body: createPr.body, rules: [linkedRule("rule:team/pr-size"), linkedRule("rule:team/commits")],
        templates: [linkedTemplate("template:pr-description")],
      }],
      missing: ["skill:draft-only", "rule:team/draft-only"],
    },
    delivered: renderDelivered(reviewer, items),
  });
  assert.match(agentDetail.delivered, /^Review the change\.\n\n## Skills\n/u);

  // Other kinds keep exactly the shape they had.
  assert.deepEqual(await get("rule:team/pr-size"), ref("rule:team/pr-size"));
  assert.deepEqual(await get("template:pr-description"), ref("template:pr-description"));
  // An item without links still says what it delivers: its own text.
  const plain = await connect(t, { items: [entry(skill("plain"), 1)] });
  const { structuredContent } = await plain.callTool({ name: "get_standard", arguments: { key: "skill:plain" } });
  assert.deepEqual(structuredContent.linked, { rules: [], templates: [], missing: [] });
  assert.equal(structuredContent.delivered, skill("plain").body);

  const { tools } = await client.listTools();
  const getTool = tools.find(({ name }) => name === "get_standard");
  assert.match(getTool.description, /linked lists the approved Rules and Templates it links/u);
  assert.deepEqual([...getTool.outputSchema.required].sort(), ["digest", "item", "key", "version"]);
  assert.ok(getTool.outputSchema.properties.linked && getTool.outputSchema.properties.delivered);
});
