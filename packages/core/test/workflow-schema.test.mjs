import assert from "node:assert/strict";
import { test } from "node:test";
import { authoredItemSchema } from "@std/core";
import { anyWorkflowConfiguration, toWorkflowConfiguration, workflowConfiguration, workflowConfigurationV2 } from "@std/core/workflow";

const template = () => ({
  kind: "workflow",
  id: "team/feature-delivery",
  name: "Plan, Implement, Review",
  description: "Default delivery loop",
  classification: { tags: ["delivery"] },
  assignment_defaults: { role: "engineer" },
  steps: [
    { id: "plan", label: "Plan", type: "agent", agent: { provider: "claude-code", model: "claude-opus-5-5", effort: "high", instructions: "Write the plan.", output: "plan.md" } },
    { id: "implement", label: "Implement", type: "agent", inputs: ["plan"], agent: { provider: "codex", assets: ["rule:a", "kit:b"], produces: "patch" } },
    { id: "review", label: "Review", type: "gate", independent_of: "implement" },
  ],
  edges: [
    { from: "plan", to: "implement" },
    { from: "implement", to: "review" },
    { from: "review", to: "implement", when: "changes_requested", max_rounds: 3 },
  ],
  layout: { plan: { x: 0, y: 0 }, implement: { x: 200, y: 0 } },
});

test("accepts the Plan → Implement → Review template", () => {
  const parsed = authoredItemSchema.safeParse(template());
  assert.ok(parsed.success, parsed.error?.message);
  assert.equal(parsed.data.kind, "workflow");
});

test("rejects an agent step without agent settings", () => {
  const item = template();
  delete item.steps[0].agent;
  const parsed = authoredItemSchema.safeParse(item);
  assert.equal(parsed.success, false);
  assert.ok(parsed.error.issues.some((issue) => issue.path[0] === "steps" && issue.path[1] === 0
    && (issue.path.includes("agent") || /agent/u.test(issue.message))));
});

test("rejects agent settings on a gate step", () => {
  const item = template();
  item.steps[2].agent = { provider: "codex" };
  assert.equal(authoredItemSchema.safeParse(item).success, false);
});

test("rejects bad step ids and non-positive max_rounds", () => {
  const badId = template();
  badId.steps[0].id = "Plan";
  assert.equal(authoredItemSchema.safeParse(badId).success, false);
  for (const max_rounds of [0, -1, 1.5]) {
    const item = template();
    item.edges[2].max_rounds = max_rounds;
    assert.equal(authoredItemSchema.safeParse(item).success, false, String(max_rounds));
  }
});

test("leaves the 1 to 10 round limit to lint", () => {
  const item = template();
  item.edges[2].max_rounds = 11;
  assert.ok(authoredItemSchema.safeParse(item).success);
});

test("rejects blank agent model, profile and output and a blank step input", () => {
  const cases = [
    (item) => { item.steps[0].agent.model = ""; },
    (item) => { item.steps[0].agent.model = "  "; },
    (item) => { item.steps[1].agent.profile = ""; },
    (item) => { item.steps[0].agent.output = " "; },
    (item) => { item.steps[1].inputs = [""]; },
    (item) => { delete item.steps[1].inputs; item.steps[1].input = " "; },
  ];
  for (const [i, change] of cases.entries()) {
    const item = template();
    change(item);
    assert.equal(authoredItemSchema.safeParse(item).success, false, String(i));
  }
});

test("a legacy input parses as inputs", () => {
  const item = template();
  delete item.steps[1].inputs;
  item.steps[1].input = "plan";
  const parsed = authoredItemSchema.safeParse(item);
  assert.ok(parsed.success, parsed.error?.message);
  assert.deepEqual(parsed.data.steps[1].inputs, ["plan"]);
  assert.equal("input" in parsed.data.steps[1], false);

  item.steps[1].inputs = ["plan"];
  const both = authoredItemSchema.safeParse(item);
  assert.equal(both.success, false);
  assert.deepEqual(both.error.issues.map(({ path }) => path), [["steps", 1, "input"]]);
});

test("a format 2 configuration with a legacy input parses as inputs", () => {
  const item = authoredItemSchema.parse(template());
  const config = toWorkflowConfiguration(item, { key: "workflow:team/feature-delivery", version: 2, digest: "0123456789ab" },
    { role: "engineer", task: "ship it", paths: ["src/a.ts"] });
  const { inputs: _inputs, ...rest } = config.steps[1];
  config.steps[1] = { ...rest, input: "plan" };
  const parsed = anyWorkflowConfiguration.safeParse(config);
  assert.ok(parsed.success, parsed.error?.message);
  assert.deepEqual(parsed.data.steps[1].inputs, ["plan"]);
});

test("inputs are unique, nonblank and at most 10", () => {
  const cases = [
    [["plan", "plan"], false],
    [["plan", " "], false],
    [Array.from({ length: 11 }, (_, i) => `in-${i}`), false],
    [Array.from({ length: 10 }, (_, i) => `in-${i}`), true],
  ];
  for (const [inputs, ok] of cases) {
    const item = template();
    item.steps[1].inputs = inputs;
    assert.equal(authoredItemSchema.safeParse(item).success, ok, JSON.stringify(inputs));
  }
});

test("an agent step declares what it produces", () => {
  for (const produces of ["plan", "patch", "review", "notes"]) {
    const item = template();
    item.steps[0].agent.produces = produces;
    assert.ok(authoredItemSchema.safeParse(item).success, produces);
  }
  const item = template();
  item.steps[0].agent.produces = "diff";
  assert.equal(authoredItemSchema.safeParse(item).success, false);
});

test("an agent step names up to 5 unique Skills and Templates by ID", () => {
  for (const field of ["skills", "templates"]) {
    const ids = Array.from({ length: 5 }, (_, i) => `item-${i}`);
    const cases = [
      [[], true],
      [ids, true],
      [[...ids, "item-5"], false],
      [["create-pr", "create-pr"], false],
      [["skill:create-pr"], false],
      [["Create-PR"], false],
      [[""], false],
    ];
    for (const [value, ok] of cases) {
      const item = template();
      item.steps[1].agent[field] = value;
      const parsed = authoredItemSchema.safeParse(item);
      assert.equal(parsed.success, ok, `${field} ${JSON.stringify(value)}`);
      if (!ok) assert.ok(parsed.error.issues.every(({ path }) => path.slice(0, 4).join(".") === `steps.1.agent.${field}`), JSON.stringify(value));
    }
    const duplicate = template();
    duplicate.steps[1].agent[field] = ["create-pr", "tdd", "create-pr"];
    const parsed = authoredItemSchema.safeParse(duplicate);
    assert.deepEqual(parsed.error.issues.map(({ path, message }) => [path.join("."), message]),
      [[`steps.1.agent.${field}.2`, `"create-pr" is listed more than once.`]]);
  }
});

test("a pull request is an output kind", () => {
  const item = template();
  item.steps[1].agent.produces = "pull-request";
  assert.ok(authoredItemSchema.safeParse(item).success);
});

test("caps edges at 200 and layout at 50 entries", () => {
  const edges = template();
  edges.edges = Array.from({ length: 201 }, () => ({ from: "plan", to: "implement" }));
  assert.equal(authoredItemSchema.safeParse(edges).success, false);
  edges.edges.length = 200;
  assert.ok(authoredItemSchema.safeParse(edges).success);
  const layout = template();
  layout.layout = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`s${i}`, { x: i, y: 0 }]));
  assert.equal(authoredItemSchema.safeParse(layout).success, false);
  delete layout.layout.s50;
  assert.ok(authoredItemSchema.safeParse(layout).success);
});

test("toWorkflowConfiguration drops layout and classification", () => {
  const item = authoredItemSchema.parse(template());
  const config = toWorkflowConfiguration(item, { key: "workflow:team/feature-delivery", version: 2, digest: "0123456789ab" },
    { role: "engineer", task: "ship it", paths: ["src/a.ts"] });
  assert.equal(config.format, 2);
  assert.equal("layout" in config, false);
  assert.equal("classification" in config, false);
  assert.equal(config.name, item.name);
  assert.ok(anyWorkflowConfiguration.safeParse(config).success);
});

test("toWorkflowConfiguration copies steps and edges", () => {
  const item = authoredItemSchema.parse(template());
  const config = toWorkflowConfiguration(item, { key: "workflow:team/feature-delivery", version: 2, digest: "0123456789ab" },
    { role: "engineer", task: "ship it", paths: ["src/a.ts"] });
  assert.deepEqual(config.steps, item.steps);
  assert.deepEqual(config.edges, item.edges);
  config.steps[0].agent.model = "changed";
  config.edges[0].to = "review";
  config.edges.push({ from: "plan", to: "review" });
  assert.equal(item.steps[0].agent.model, "claude-opus-5-5");
  assert.equal(item.edges[0].to, "implement");
  assert.equal(item.edges.length, 3);
});

test("the package exports the workflow graph helpers", async () => {
  const core = await import("@std/core");
  const graph = await import("@std/core/workflow-graph");
  for (const name of ["lintWorkflow", "workflowOrder", "workflowEdges", "resolveInput", "producedKind"]) {
    assert.equal(typeof core[name], "function", name);
    assert.equal(graph[name], core[name], name);
  }
});

test("format 1 configurations still parse through the union", () => {
  const v1 = { format: 1, name: "x", assignment: { role: "r", task: "t", paths: ["a"] },
    clients: { plan: "codex", implement: "codex", review: "codex" } };
  assert.ok(workflowConfiguration.safeParse(v1).success);
  assert.ok(anyWorkflowConfiguration.safeParse(v1).success);
});

test("format 2 configuration accepts no target paths", () => {
  const item = authoredItemSchema.parse(template());
  const config = toWorkflowConfiguration(item, { key: "workflow:team/feature-delivery", version: 2, digest: "0123456789ab" },
    { role: "engineer", task: "ship it", paths: [] });
  const parsed = workflowConfigurationV2.safeParse(config);
  assert.ok(parsed.success, parsed.error?.message);
  assert.deepEqual(parsed.data.assignment.paths, []);
  const v1 = { format: 1, name: "x", assignment: { role: "r", task: "t", paths: [] },
    clients: { plan: "codex", implement: "codex", review: "codex" } };
  assert.equal(workflowConfiguration.safeParse(v1).success, false);
});
