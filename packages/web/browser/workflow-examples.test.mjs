import assert from "node:assert/strict";
import { test } from "node:test";
import { authoredItemSchema, lintWorkflow, producedKind, resolveInput, workflowOrder } from "@std/core";
import { browserDraftKey, importBrowserDraft, workflowExamples } from "../src/features/workflows/examples.ts";

const example = (id) => workflowExamples.find((entry) => entry.id === id).build("member@example.test");
const stepOf = (item, id) => item.steps.find((step) => step.id === id);
const findings = (item) => lintWorkflow(item, { agentProfiles: null }).map(({ severity, message }) => `${severity}: ${message}`);

test("every example is valid", () => {
  assert.deepEqual(workflowExamples.map(({ id }) => id), ["blank", "plan-implement-review", "parallel-compare", "research-build-review"]);
  for (const { id, label, description, build } of workflowExamples) {
    assert.ok(label && description, `${id} has a label and a description`);
    const item = build("member@example.test");
    assert.equal(authoredItemSchema.safeParse(item).success, true, `${id} matches the workflow schema`);
    assert.deepEqual(findings(item), [], `${id} has no lint findings`);
    for (const step of item.steps.filter((entry) => producedKind(entry) === "patch")) {
      assert.ok(step.inputs?.some((name) => resolveInput(item, step.id, name)?.kind === "plan"), `${id}: ${step.id} builds from a plan`);
    }
  }
  const compare = stepOf(example("parallel-compare"), "compare");
  assert.ok(["patch-claude", "patch-codex"].every((patch) => compare.inputs.includes(patch)), "compare lists both patches");
  assert.equal(example("blank").steps[0].agent.produces, "notes", "the blank step produces notes");
});

test("every input in every example is an output an upstream step produces", () => {
  for (const { id, build } of workflowExamples) {
    const item = build("member@example.test");
    const order = workflowOrder(item);
    const forward = item.edges.filter((edge) => order.indexOf(edge.from) < order.indexOf(edge.to));
    const upstream = (stepId) => {
      const seen = new Set();
      const stack = [stepId];
      while (stack.length) {
        const current = stack.pop();
        for (const edge of forward) if (edge.to === current && !seen.has(edge.from)) stack.push((seen.add(edge.from), edge.from));
      }
      return item.steps.filter((step) => seen.has(step.id));
    };
    for (const step of item.steps) {
      for (const input of step.inputs ?? []) {
        assert.ok(upstream(step.id).some((other) => other.agent?.output === input),
          `${id}: ${step.id} takes "${input}", which an upstream agent names as its output`);
      }
    }
    // Gates and checks in the guided examples look at what the step before them produced.
    if (id !== "blank") assert.ok(item.steps.filter((step) => step.type !== "agent").every((step) => step.inputs?.length), `${id}: every gate and check has an input`);
  }
});

test("each build returns a fresh item", () => {
  const first = example("plan-implement-review");
  first.steps[0].label = "Changed";
  assert.equal(example("plan-implement-review").steps[0].label, "Plan");
});

test("plan, implement, review mirrors the format 1 flow", () => {
  const item = example("plan-implement-review");
  assert.deepEqual(item.steps.map(({ id, type }) => [id, type]),
    [["plan", "agent"], ["approve-plan", "gate"], ["implement", "agent"], ["checks", "check"], ["review", "agent"]]);
  assert.deepEqual(stepOf(item, "plan").agent, { provider: "copilot-cli", model: "claude-sonnet-5.5", output: "plan", produces: "plan" });
  assert.deepEqual(stepOf(item, "implement").agent, { provider: "claude-code", model: "sonnet", output: "patch", produces: "patch" });
  assert.deepEqual(stepOf(item, "review").agent, { provider: "codex", model: "gpt-6.2-sol", output: "review", produces: "review" });
  assert.deepEqual(stepOf(item, "approve-plan").inputs, ["plan"]);
  assert.deepEqual(stepOf(item, "checks").inputs, ["patch"]);
  assert.equal(stepOf(item, "review").independent_of, "implement");
  assert.deepEqual(item.edges.filter((edge) => edge.max_rounds !== undefined),
    [{ from: "review", to: "implement", when: "changes_requested", max_rounds: 3 }]);
});

test("parallel compare fans out to two providers and joins before review", () => {
  const item = example("parallel-compare");
  // The branches start once the plan is approved.
  const branches = item.edges.filter((edge) => edge.from === "approve-plan").map((edge) => stepOf(item, edge.to));
  assert.equal(branches.length, 2);
  assert.ok(branches.every((step) => step.type === "agent"));
  assert.notEqual(branches[0].agent.provider, branches[1].agent.provider);
  for (const branch of branches) assert.ok(item.edges.some((edge) => edge.from === branch.id && edge.to === "compare"));
  const compare = stepOf(item, "compare");
  assert.equal(compare.type, "agent");
  assert.ok(compare.inputs?.length);
  assert.ok(item.edges.some((edge) => edge.from === "compare" && edge.to === "checks"));
  assert.ok(item.edges.some((edge) => edge.from === "checks" && edge.to === "review"));
});

test("a format 1 browser draft imports into plan, implement, review with its clients", () => {
  assert.equal(browserDraftKey("member@example.test"), "muster.workflow-draft.v1:member@example.test");
  const item = importBrowserDraft(JSON.stringify({
    name: "Portable code review", role: "reviewer", task: "Fix the bug", paths: "src/app.ts",
    clients: { plan: "claude-code", implement: "codex", review: "copilot-cli" },
  }));
  assert.equal(item.name, "Portable code review");
  assert.deepEqual(item.assignment_defaults, { role: "reviewer" });
  // A client that differs from the example's keeps no model, so the provider's default applies; the output stays.
  assert.deepEqual(stepOf(item, "plan").agent, { provider: "claude-code", output: "plan", produces: "plan" });
  assert.deepEqual(stepOf(item, "implement").agent, { provider: "codex", output: "patch", produces: "patch" });
  assert.deepEqual(stepOf(item, "review").agent, { provider: "copilot-cli", output: "review", produces: "review" });
  assert.deepEqual(findings(item), []);

  const same = importBrowserDraft(JSON.stringify({ name: "Same", role: "coder", task: "", paths: "",
    clients: { plan: "copilot-cli", implement: "claude-code", review: "codex" } }));
  assert.deepEqual(stepOf(same, "implement").agent, { provider: "claude-code", model: "sonnet", output: "patch", produces: "patch" });
});

test("research, build, review plans from the research and approves the plan before building", () => {
  const item = example("research-build-review");
  assert.equal(workflowExamples.find((entry) => entry.id === "research-build-review").label, "Research, build, review");
  assert.deepEqual(item.steps.map((step) => [step.id, step.type, producedKind(step), step.inputs ?? []]), [
    ["research", "agent", "notes", []], ["plan", "agent", "plan", ["research"]], ["approve-plan", "gate", null, ["plan"]],
    ["build", "agent", "patch", ["plan"]], ["checks", "check", null, ["patch"]], ["review", "agent", "review", ["patch"]],
  ]);
});

test("an unreadable browser draft still imports the example", () => {
  for (const raw of ["{not json", JSON.stringify({ name: 3, clients: { plan: "vim" } }), "null"]) {
    const item = importBrowserDraft(raw);
    assert.deepEqual(item.steps, example("plan-implement-review").steps);
    assert.ok(item.name.length > 0);
    assert.deepEqual(findings(item), []);
  }
});
