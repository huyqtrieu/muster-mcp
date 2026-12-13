import assert from "node:assert/strict";
import { test } from "node:test";
import { lintStandards } from "@std/core";
import { lintWorkflow, producedKind, resolveInput, workflowEdges, workflowOrder } from "../src/workflow-graph.ts";

const agent = (extra = {}) => ({ provider: "claude-code", ...extra });
const template = () => ({
  kind: "workflow",
  id: "team/feature-delivery",
  name: "Plan, Implement, Review",
  steps: [
    { id: "plan", label: "Plan", type: "agent", agent: agent({ output: "plan.md", produces: "plan" }) },
    { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
    { id: "implement", label: "Implement", type: "agent", inputs: ["plan"], agent: agent({ profile: "engineer", output: "patch", produces: "patch" }) },
    { id: "checks", label: "Checks", type: "check", inputs: ["patch"] },
    { id: "review", label: "Review", type: "agent", inputs: ["patch"], independent_of: "implement", agent: agent({ produces: "review" }) },
  ],
  edges: [
    { from: "plan", to: "approve-plan" },
    { from: "approve-plan", to: "implement", when: "approved" },
    { from: "implement", to: "checks" },
    { from: "checks", to: "review", when: "passed" },
    { from: "review", to: "implement", when: "changes_requested", max_rounds: 3 },
  ],
});
const lint = (item, agentProfiles = new Set(["engineer"])) => lintWorkflow(item, { agentProfiles });
const codes = (item, profiles) => lint(item, profiles).map(({ code }) => code);

test("lint accepts the Plan → Implement → Review template", () => {
  assert.deepEqual(lint(template()), []);
});

test("lint rejects an unbounded back edge", () => {
  const item = template();
  delete item.edges[4].max_rounds;
  const found = lint(item);
  assert.deepEqual(found.map(({ code }) => code), ["workflow_unbounded_loop"]);
  assert.ok(found[0].message.includes("review → implement"));
  const noWhen = template();
  delete noWhen.edges[4].when;
  assert.deepEqual(codes(noWhen), ["workflow_unbounded_loop", "workflow_unconditional_decision"]);
});

test("lint rejects a round limit of 11", () => {
  const item = template();
  item.edges[4].max_rounds = 11;
  const found = lint(item);
  assert.deepEqual(found.map(({ code, field }) => [code, field]), [["workflow_round_limit", "edges.4.max_rounds"]]);
  assert.ok(found[0].message.includes("from 1 to 10"));
});

// One root; a conditional forward edge plan → review sits next to the bounded review → implement loop.
const ordering = () => ({
  kind: "workflow",
  id: "team/ordering",
  name: "Ordering",
  steps: [
    { id: "plan", label: "Plan", type: "gate" },
    { id: "implement", label: "Implement", type: "gate" },
    { id: "review", label: "Review", type: "gate" },
  ],
  edges: [
    { from: "plan", to: "review", when: "approved" },
    { from: "plan", to: "implement", when: "approved" },
    { from: "implement", to: "review", when: "approved" },
    { from: "review", to: "implement", when: "changes_requested", max_rounds: 3 },
  ],
});

function permutations(list) {
  if (list.length <= 1) return [list];
  return list.flatMap((entry, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [entry, ...rest]));
}

test("back-edge classification does not depend on edge order", () => {
  const all = permutations(ordering().edges);
  assert.equal(all.length, 24);
  for (const edges of all) {
    const item = { ...ordering(), edges };
    const name = edges.map(({ from, to }) => `${from}>${to}`).join(",");
    assert.deepEqual(lint(item), [], name);
    assert.deepEqual(workflowOrder(item), ["plan", "implement", "review"], name);
  }
});

test("a loop made only of bounded edges closes on the edge that points up the step list", () => {
  const item = {
    kind: "workflow", id: "team/bounded", name: "Bounded",
    steps: [{ id: "start", label: "Start", type: "gate" }, { id: "a", label: "A", type: "gate" }, { id: "b", label: "B", type: "gate" }],
    edges: [
      { from: "start", to: "a", when: "approved" },
      { from: "a", to: "b", when: "approved", max_rounds: 2 },
      { from: "b", to: "a", when: "changes_requested", max_rounds: 2 },
    ],
  };
  for (const edges of permutations(item.edges)) {
    const found = lintWorkflow({ ...item, edges }, { agentProfiles: null });
    assert.deepEqual(found.map(({ code, message }) => [code, message.split(" does")[0]]),
      [["workflow_rounds_on_forward_edge", "Edge a → b"]]);
    assert.deepEqual(workflowOrder({ ...item, edges }), ["start", "a", "b"]);
  }
});

test("a cycle of unbounded edges is still an unbounded loop", () => {
  const item = ordering();
  delete item.edges[3].max_rounds;
  for (const edges of permutations(item.edges)) {
    assert.deepEqual(codes({ ...item, edges }), ["workflow_unbounded_loop"]);
  }
});

test("lint rejects a duplicate edge", () => {
  const item = template();
  item.edges.splice(2, 0, { from: "approve-plan", to: "implement", when: "approved" });
  const found = lint(item);
  assert.deepEqual(found.map(({ code, field }) => [code, field]), [["workflow_duplicate_edge", "edges.2"]]);
  assert.ok(found[0].message.includes("approve-plan → implement"));
});

test("lint warns about max_rounds on a forward edge", () => {
  const item = template();
  item.edges[0].max_rounds = 2;
  const found = lint(item);
  assert.deepEqual(found.map(({ code, severity, field }) => [code, severity, field]),
    [["workflow_rounds_on_forward_edge", "warning", "edges.0.max_rounds"]]);
});

test("lint warns about layout keys that are not steps", () => {
  const item = { ...template(), layout: { plan: { x: 0, y: 0 }, ghost: { x: 1, y: 1 } } };
  const found = lint(item);
  assert.deepEqual(found.map(({ code, severity, field }) => [code, severity, field]),
    [["workflow_layout_unknown_step", "warning", "layout.ghost"]]);
});

test("lint finds an unreachable step", () => {
  const item = template();
  item.steps.push({ id: "extra", label: "Extra", type: "gate" });
  item.edges.push({ from: "extra", to: "checks", when: "approved" });
  const found = lint(item);
  assert.deepEqual(found.map(({ code }) => code), ["workflow_start", "workflow_unreachable"]);
  assert.ok(found[1].message.includes('"extra"'));
  // The field points at the step itself, so editors can mark it without reading the message.
  assert.equal(found[1].field, `steps.${item.steps.length - 1}`);
  const cycle = template();
  cycle.steps.push({ id: "a", label: "A", type: "gate" }, { id: "b", label: "B", type: "gate" });
  cycle.edges.push({ from: "a", to: "b", when: "approved" }, { from: "b", to: "a", when: "changes_requested", max_rounds: 2 });
  assert.deepEqual(lint(cycle).map(({ code, message }) => [code, message.match(/"(\w+)"/)[1]]),
    [["workflow_start", "plan"], ["workflow_unreachable", "a"], ["workflow_unreachable", "b"]]);
});

const fork = () => ({
  kind: "workflow",
  id: "team/fork",
  name: "Fork",
  steps: [
    { id: "plan", label: "Plan", type: "agent", agent: agent({ output: "plan.md" }) },
    { id: "left", label: "Left", type: "agent", inputs: ["plan"], agent: agent({ output: "left.md" }) },
    { id: "right", label: "Right", type: "agent", inputs: ["plan"], agent: agent({ output: "right.md" }) },
  ],
  edges: [{ from: "plan", to: "left" }, { from: "plan", to: "right" }],
});

test("lint finds a branch that never joins", () => {
  assert.deepEqual(codes(fork()), ["workflow_unjoined_branch"]);
  const joined = fork();
  // One branch by output name, the other by step ID.
  joined.steps.push({ id: "merge", label: "Merge", type: "gate", inputs: ["left.md", "right"] });
  joined.edges.push({ from: "left", to: "merge" }, { from: "right", to: "merge" });
  assert.deepEqual(codes(joined), []);
  joined.steps[3].inputs = ["left.md"];
  const found = lint(joined);
  assert.deepEqual(found.map(({ code, field }) => [code, field]), [["workflow_join_inputs", "steps.3"]]);
  assert.ok(found[0].message.includes('"right"'));
  delete joined.steps[3].inputs;
  assert.deepEqual(codes(joined), ["workflow_join_inputs"]);
});

test("lint rejects an input nobody produces", () => {
  const item = template();
  item.steps[2].inputs = ["plan", "design"];
  const found = lint(item);
  assert.deepEqual(found.map(({ code, field }) => [code, field]), [["workflow_input", "steps.2.inputs"]]);
  assert.ok(found[0].message.includes('"design"'));
});

test("a patch step without a plan input is an error", () => {
  const item = template();
  item.steps[2].inputs = ["approve-plan"];
  const found = lint(item);
  assert.deepEqual(found.map(({ code, severity, field }) => [code, severity, field]), [["workflow_patch_needs_plan", "error", "steps.2"]]);
  delete item.steps[2].inputs;
  assert.deepEqual(codes(item), ["workflow_patch_needs_plan"]);
});

test("review and check steps must take a patch", () => {
  const item = template();
  item.steps[3].inputs = ["plan"];
  item.steps[4].inputs = ["plan"];
  const found = lint(item);
  assert.deepEqual(found.map(({ code, field }) => [code, field]),
    [["workflow_needs_patch", "steps.3"], ["workflow_needs_patch", "steps.4"]]);
});

test("a patch step whose plan no gate lists gets a warning", () => {
  const item = template();
  delete item.steps[1].inputs;
  const found = lint(item);
  assert.deepEqual(found.map(({ code, severity, field }) => [code, severity, field]), [["workflow_unapproved_plan", "warning", "steps.2"]]);
  // A gate that lists the plan after the patch step doesn't approve it.
  item.steps.push({ id: "late", label: "Late", type: "gate", inputs: ["plan"] });
  item.edges.push({ from: "review", to: "late", when: "approved" });
  assert.deepEqual(codes(item), ["workflow_unapproved_plan"]);
});

const parallel = (inputs) => ({
  kind: "workflow",
  id: "team/parallel",
  name: "Parallel",
  steps: [
    { id: "plan", label: "Plan", type: "agent", agent: agent({ output: "plan", produces: "plan" }) },
    { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
    { id: "implement-a", label: "A", type: "agent", inputs: ["plan"], agent: agent({ output: "patch-a", produces: "patch" }) },
    { id: "implement-b", label: "B", type: "agent", inputs: ["plan"], agent: agent({ output: "patch-b", produces: "patch" }) },
    { id: "compare", label: "Compare", type: "agent", inputs, agent: agent({ output: "patch", produces: "patch" }) },
  ],
  edges: [
    { from: "plan", to: "approve-plan" },
    // Both branches leave the gate on the same condition, so they run side by side.
    { from: "approve-plan", to: "implement-a", when: "approved" },
    { from: "approve-plan", to: "implement-b", when: "approved" },
    { from: "implement-a", to: "compare" },
    { from: "implement-b", to: "compare" },
  ],
});
const errors = (item) => lint(item).filter(({ severity }) => severity === "error");

test("a join must consume every branch output", () => {
  const found = errors(parallel(["plan"]));
  assert.deepEqual(found.map(({ code, field }) => [code, field]), [["workflow_join_inputs", "steps.4"]]);
  assert.ok(found[0].message.includes('"implement-a"') && found[0].message.includes('"implement-b"'));
  assert.deepEqual(errors(parallel(["plan", "patch-a", "patch-b"])), []);
  assert.deepEqual(lint(parallel(["plan", "patch-a", "patch-b"])), []);
  assert.deepEqual(errors(parallel(["plan", "patch-a"])).map(({ code }) => code), ["workflow_join_inputs"]);
});

test("changes_requested may only leave a review or a gate", () => {
  const item = template();
  item.edges[4] = { from: "checks", to: "implement", when: "changes_requested", max_rounds: 3 };
  const found = lint(item);
  assert.deepEqual(found.map(({ code, field }) => [code, field]), [["workflow_condition_source", "edges.4"]]);
  assert.ok(found[0].message.includes("checks → implement"));
  const notes = template();
  notes.steps[4].agent = agent({ produces: "notes" });
  notes.steps[4].inputs = ["patch"];
  assert.deepEqual(codes(notes), ["workflow_condition_source"]);
});

test("passed and failed may only leave a check", () => {
  const item = template();
  item.edges[3] = { from: "checks", to: "review", when: "passed" };
  assert.deepEqual(codes(item), []);
  item.edges[0] = { from: "plan", to: "approve-plan", when: "failed" };
  assert.deepEqual(lint(item).map(({ code, field }) => [code, field]), [["workflow_condition_source", "edges.0"]]);
});

test("an edge without a condition may not leave a gate, a check or a review", () => {
  const item = template();
  item.edges[1] = { from: "approve-plan", to: "implement" };
  item.edges[3] = { from: "checks", to: "review" };
  item.steps.push({ id: "docs", label: "Docs", type: "agent", inputs: ["patch"], agent: agent({ output: "docs" }) });
  item.edges.push({ from: "review", to: "docs" });
  const found = lint(item);
  assert.deepEqual(found.map(({ code, severity, field }) => [code, severity, field]), [
    ["workflow_unconditional_decision", "error", "edges.1"],
    ["workflow_unconditional_decision", "error", "edges.3"],
    ["workflow_unconditional_decision", "error", "edges.5"],
  ]);
  assert.ok(found[0].message.includes("approve-plan → implement") && found[0].message.includes("approved or changes_requested"));
  assert.ok(found[1].message.includes("passed or failed"));
  // Agent steps that produce anything but a review end done, so an unconditional edge carries no rejection on.
  assert.deepEqual(codes(template()), []);
});

test("a check or a review takes one patch", () => {
  const item = parallel(["plan", "patch-a", "patch-b"]);
  item.steps.push(
    { id: "checks", label: "Checks", type: "check", inputs: ["patch-a", "patch-b"] },
    { id: "review", label: "Review", type: "agent", inputs: ["patch-a", "patch-b", "patch"], agent: agent({ produces: "review" }) },
  );
  item.edges.push({ from: "compare", to: "checks" }, { from: "checks", to: "review", when: "passed" });
  const found = errors(item);
  assert.deepEqual(found.map(({ code, field }) => [code, field]), [["workflow_multiple_patches", "steps.5"], ["workflow_multiple_patches", "steps.6"]]);
  assert.ok(found[0].message.includes('"implement-a", "implement-b"'));
  assert.ok(found[1].message.includes("takes 3"));
  item.steps[5].inputs = ["patch"];
  item.steps[6].inputs = ["patch"];
  assert.deepEqual(errors(item), []);
});

test("workflowEdges splits forward and back edges in any order", () => {
  const loop = () => ({
    steps: [
      { id: "plan", label: "Plan", type: "agent", agent: agent({ produces: "plan" }) },
      { id: "implement", label: "Implement", type: "agent", inputs: ["plan"], agent: agent({ produces: "patch" }) },
      { id: "review", label: "Review", type: "agent", inputs: ["implement"], agent: agent({ produces: "review" }) },
    ],
    edges: [
      { from: "plan", to: "implement" },
      { from: "implement", to: "review" },
      { from: "review", to: "implement", when: "changes_requested", max_rounds: 3 },
    ],
  });
  const all = permutations(loop().edges);
  assert.equal(all.length, 6);
  for (const edges of all) {
    const split = workflowEdges({ ...loop(), edges });
    const name = edges.map(({ from, to }) => `${from}>${to}`).join(",");
    assert.deepEqual(split.back, [{ from: "review", to: "implement", when: "changes_requested", max_rounds: 3 }], name);
    assert.deepEqual(split.forward, edges.filter((edge) => edge.from !== "review"), name);
  }
});

test("resolveInput finds the producing upstream step and its kind", () => {
  const item = template();
  assert.deepEqual(resolveInput(item, "implement", "plan"), { step: "plan", kind: "plan" });
  assert.deepEqual(resolveInput(item, "review", "patch"), { step: "implement", kind: "patch" });
  assert.deepEqual(resolveInput(item, "review", "implement"), { step: "implement", kind: "patch" });
  assert.deepEqual(resolveInput(item, "implement", "approve-plan"), { step: "approve-plan", kind: null });
  // Only upstream steps count: review is downstream of implement, and a back edge doesn't make it upstream.
  assert.equal(resolveInput(item, "implement", "review"), null);
  assert.equal(resolveInput(item, "plan", "plan"), null);
  assert.equal(resolveInput(item, "review", "design"), null);
});

test("producedKind defaults agent steps to notes", () => {
  assert.equal(producedKind({ type: "agent", agent: agent() }), "notes");
  assert.equal(producedKind({ type: "agent", agent: agent({ produces: "review" }) }), "review");
  assert.equal(producedKind({ type: "gate" }), null);
  assert.equal(producedKind({ type: "check" }), null);
});

test("lint rejects review independent of a later step", () => {
  const item = template();
  item.steps[4].independent_of = "review";
  assert.deepEqual(codes(item), ["workflow_independence"]);
  item.steps[2].independent_of = "review";
  item.steps[4].independent_of = "implement";
  assert.deepEqual(codes(item), ["workflow_independence"]);
});

test("lint rejects Gemini 3.1 Pro at medium effort", () => {
  const item = template();
  item.steps[0].agent = agent({ provider: "antigravity", model: "Gemini 3.1 Pro", effort: "medium", output: "plan.md", produces: "plan" });
  const found = lint(item);
  assert.deepEqual(found.map(({ code, severity, field }) => [code, severity, field]),
    [["workflow_agent_choice", "error", "steps.0.agent.effort"]]);
});

test("lint warns about a missing Agent Profile", () => {
  const found = lint(template(), new Set(["other"]));
  assert.deepEqual(found.map(({ code, severity }) => [code, severity]), [["workflow_profile_missing", "warning"]]);
  assert.deepEqual(lint(template(), null), []);
});

test("lint reports duplicate steps and unknown endpoints", () => {
  const item = template();
  item.steps.push({ ...item.steps[1] });
  item.edges.push({ from: "implement", to: "nowhere" });
  assert.deepEqual(codes(item), ["workflow_duplicate_step", "workflow_unknown_step"]);
});

const profile = (id) => ({ kind: "agent", id, instructions: "Do the work.", done: [], rules: [], kits: [], brief_cap: 1000, skip: false });

test("lintStandards only warns for profiles missing from a set with agent items", () => {
  const item = { ...template(), classification: undefined };
  assert.deepEqual(lintStandards([item, profile("engineer")]).map(({ code }) => code), []);
  assert.deepEqual(lintStandards([item, profile("other")]).map(({ code, field }) => [code, field]),
    [["workflow_profile_missing", "steps.2.agent.profile"]]);
});

test("lintStandards skips the profile check without agent items", () => {
  const item = { ...template(), classification: undefined };
  assert.deepEqual(lintStandards([item]).map(({ code }) => code), []);
});

const withSkills = () => {
  const item = template();
  item.steps[2].agent = { ...item.steps[2].agent, skills: ["tdd", "create-pr"], templates: ["pr-description"] };
  return item;
};

test("a step naming a missing skill is an error even when no skills exist", () => {
  const item = withSkills();
  const found = lintWorkflow(item, { agentProfiles: null, skills: new Set(), templates: new Set() });
  assert.deepEqual(found.map(({ code, severity, field }) => [code, severity, field]), [
    ["workflow_unknown_skill", "error", "steps.2.agent.skills.0"],
    ["workflow_unknown_skill", "error", "steps.2.agent.skills.1"],
    ["workflow_unknown_template", "error", "steps.2.agent.templates.0"],
  ]);
  assert.ok(found[1].message.includes('"implement"') && found[1].message.includes('"create-pr"'));
  assert.ok(found[2].message.includes('"pr-description"'));
  const known = { agentProfiles: null, skills: new Set(["tdd", "create-pr"]), templates: new Set(["pr-description"]) };
  assert.deepEqual(lintWorkflow(item, known), []);
  assert.deepEqual(lintWorkflow(item, { ...known, skills: new Set(["tdd"]) }).map(({ field }) => field), ["steps.2.agent.skills.1"]);
  // Without a catalog (a lone draft in the console) the check is skipped.
  assert.deepEqual(lintWorkflow(item, { agentProfiles: null }), []);
  assert.deepEqual(lintWorkflow(item, { agentProfiles: null, skills: null, templates: null }), []);
});

test("lintStandards checks Skill and Template references only when it lints a whole catalog", () => {
  const item = { ...withSkills(), classification: undefined };
  assert.deepEqual(lintStandards([item]), []);
  assert.deepEqual(lintStandards([item], { catalog: true }).map(({ code, field }) => [code, field]), [
    ["workflow_unknown_skill", "steps.2.agent.skills.0"],
    ["workflow_unknown_skill", "steps.2.agent.skills.1"],
    ["workflow_unknown_template", "steps.2.agent.templates.0"],
  ]);
  const skill = (id) => ({ kind: "skill", id, name: id, description: "Sample.", body: "Sample." });
  const catalog = [item, skill("tdd"), skill("create-pr"), { ...skill("pr-description"), kind: "template" }];
  assert.deepEqual(lintStandards(catalog, { catalog: true }), []);
  // A Template with the Skill's ID is not that Skill.
  const swapped = [item, skill("tdd"), { ...skill("create-pr"), kind: "template" }, skill("pr-description")];
  assert.deepEqual(lintStandards(swapped, { catalog: true }).map(({ field }) => field),
    ["steps.2.agent.skills.1", "steps.2.agent.templates.0"]);
});

// Plan → approve → implement → checks → review, then the approved review opens the pull request.
const pullRequest = () => {
  const item = template();
  item.steps.push({ id: "open-pr", label: "Open pull request", type: "agent", inputs: ["patch"], agent: agent({ produces: "pull-request" }) });
  item.edges.push({ from: "review", to: "open-pr", when: "approved" });
  return item;
};

test("a pull request step after an approved review is clean", () => {
  assert.deepEqual(lint(pullRequest()), []);
  assert.equal(producedKind(pullRequest().steps[5]), "pull-request");
});

test("a pull request step needs the patch as an input", () => {
  for (const inputs of [undefined, ["plan"], ["review"]]) {
    const item = pullRequest();
    if (inputs) item.steps[5].inputs = inputs;
    else delete item.steps[5].inputs;
    const found = lint(item);
    assert.deepEqual(found.map(({ code, severity, field }) => [code, severity, field]),
      [["workflow_pull_request_needs_patch", "error", "steps.5"]], JSON.stringify(inputs));
    assert.ok(found[0].message.includes('"open-pr"'));
  }
  const byStep = pullRequest();
  byStep.steps[5].inputs = ["implement"];
  assert.deepEqual(lint(byStep), []);
});

test("a pull request step takes one patch", () => {
  const item = parallel(["plan", "patch-a", "patch-b"]);
  item.steps.push({ id: "open-pr", label: "Open pull request", type: "agent", inputs: ["patch-a", "patch"], agent: agent({ produces: "pull-request" }) });
  item.edges.push({ from: "compare", to: "open-pr" });
  assert.deepEqual(errors(item).map(({ code, field }) => [code, field]), [["workflow_multiple_patches", "steps.5"]]);
});

test("a workflow opens at most one pull request", () => {
  const item = pullRequest();
  item.steps.push({ id: "open-again", label: "Open again", type: "agent", inputs: ["patch"], agent: agent({ produces: "pull-request" }) });
  item.edges.push({ from: "open-pr", to: "open-again" });
  const found = lint(item);
  assert.deepEqual(found.map(({ code, severity, field }) => [code, severity, field]),
    [["workflow_multiple_pull_requests", "error", "steps.6"]]);
  assert.ok(found[0].message.includes('"open-again"') && found[0].message.includes('"open-pr"'));
});

test("a pull request reached without an approved review or gate after the patch gets a warning", () => {
  // Checks pass straight to the pull request; the plan's gate comes before the patch, so it does not count.
  const item = template();
  item.steps.splice(4, 1, { id: "open-pr", label: "Open pull request", type: "agent", inputs: ["patch"], agent: agent({ produces: "pull-request" }) });
  item.edges.splice(3, 2, { from: "checks", to: "open-pr", when: "passed" });
  const found = lint(item);
  assert.deepEqual(found.map(({ code, severity, field }) => [code, severity, field]),
    [["workflow_unreviewed_pull_request", "warning", "steps.4"]]);
  assert.ok(found[0].message.includes('"open-pr"'));
  // A person approving the patch at a gate counts.
  const gated = structuredClone(item);
  gated.steps.splice(4, 0, { id: "approve-patch", label: "Approve patch", type: "gate", inputs: ["patch"] });
  gated.edges.splice(3, 1, { from: "checks", to: "approve-patch", when: "passed" }, { from: "approve-patch", to: "open-pr", when: "approved" });
  assert.deepEqual(lint(gated), []);
  // One path through the approved review is not enough when another skips it.
  const bypass = pullRequest();
  bypass.edges.push({ from: "checks", to: "open-pr", when: "failed" });
  assert.deepEqual(lint(bypass).map(({ code, field }) => [code, field]), [["workflow_unreviewed_pull_request", "steps.5"]]);
});

test("workflowOrder ignores the review loop", () => {
  assert.deepEqual(workflowOrder(template()), ["plan", "approve-plan", "implement", "checks", "review"]);
});
