import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptStep, initialRun, isComplete, readySteps, reopen, waitingFor } from "../src/workflow-graph-run.ts";

const agent = (extra = {}) => ({ provider: "claude-code", ...extra });
const feature = (maxRounds = 3) => ({
  steps: [
    { id: "plan", label: "Plan", type: "agent", agent: agent({ output: "plan.md", produces: "plan" }) },
    { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
    { id: "implement", label: "Implement", type: "agent", inputs: ["plan"], agent: agent({ output: "patch", produces: "patch" }) },
    { id: "checks", label: "Checks", type: "check", inputs: ["patch"] },
    { id: "review", label: "Review", type: "agent", inputs: ["patch"], independent_of: "implement", agent: agent({ produces: "review" }) },
  ],
  edges: [
    { from: "plan", to: "approve-plan" },
    { from: "approve-plan", to: "implement", when: "approved" },
    { from: "implement", to: "checks" },
    { from: "checks", to: "review", when: "passed" },
    { from: "review", to: "implement", when: "changes_requested", max_rounds: maxRounds },
  ],
});
const parallel = () => ({
  steps: [
    { id: "plan", label: "Plan", type: "agent", agent: agent({ output: "plan.md", produces: "plan" }) },
    { id: "implement-claude", label: "Claude", type: "agent", inputs: ["plan"], agent: agent({ output: "patch-claude", produces: "patch" }) },
    { id: "implement-codex", label: "Codex", type: "agent", inputs: ["plan"], agent: agent({ provider: "codex-cli", output: "patch-codex", produces: "patch" }) },
    { id: "compare", label: "Compare", type: "agent", inputs: ["plan", "patch-claude", "patch-codex"], agent: agent({ produces: "patch" }) },
  ],
  edges: [
    { from: "plan", to: "implement-claude" },
    { from: "plan", to: "implement-codex" },
    { from: "implement-claude", to: "compare" },
    { from: "implement-codex", to: "compare" },
  ],
});

const digest = (step, n) => `${step}-${n}`.padEnd(64, "0").replace(/[^0-9a-f]/gu, "a").slice(0, 64);
const entry = (step, outcome, n = 1) => ({
  record: { path: `records/${step}-${n}.json`, sha256: digest(step, n) },
  outcome,
  round: 1,
  sessions: [`session-${step}-${n}`],
});

/** Accepts each [step, outcome] in turn and returns the final state and the last pause. */
function run(graph, steps, state = initialRun()) {
  let pause;
  steps.forEach(([step, outcome], n) => {
    assert.equal(pause, undefined, `paused before ${step}: ${pause}`);
    ({ state, pause } = acceptStep(graph, state, step, entry(step, outcome, n)));
  });
  return { state, pause };
}
const toImplement = [["plan", "done"], ["approve-plan", "approved"]];
const roundOne = [...toImplement, ["implement", "done"], ["checks", "passed"]];

test("the start step is the only ready step", () => {
  const state = initialRun();
  assert.deepEqual(state, { round: 1, accepted: {}, rounds: {}, history: [] });
  assert.deepEqual(readySteps(feature(), state), ["plan"]);
  assert.deepEqual(readySteps(parallel(), state), ["plan"]);
  assert.deepEqual(readySteps(feature(), run(feature(), [["plan", "done"]]).state), ["approve-plan"]);
});

test("parallel branches are ready together, in workflow order", () => {
  const { state } = run(parallel(), [["plan", "done"]]);
  assert.deepEqual(readySteps(parallel(), state), ["implement-claude", "implement-codex"]);
});

test("a join waits for both branches", () => {
  const graph = parallel();
  const { state } = run(graph, [["plan", "done"], ["implement-claude", "done"]]);
  assert.deepEqual(readySteps(graph, state), ["implement-codex"]);
  assert.deepEqual(waitingFor(graph, state, "compare"), ["implement-codex"]);
  const before = structuredClone(state);
  assert.throws(() => acceptStep(graph, state, "compare", entry("compare", "done")),
    { message: "compare is not ready; waiting for: implement-codex" });
  assert.deepEqual(state, before);
  const done = run(graph, [["implement-codex", "done"]], state).state;
  assert.deepEqual(readySteps(graph, done), ["compare"]);
  assert.deepEqual(waitingFor(graph, done, "compare"), []);
});

test("a step waits for an edge whose condition its source did not meet", () => {
  const graph = feature();
  const { state } = run(graph, [["plan", "done"]]);
  const declined = { ...state, accepted: { ...state.accepted, "approve-plan": { ...entry("approve-plan", "changes-requested"), round: 1 } } };
  assert.deepEqual(readySteps(graph, declined), []);
  assert.deepEqual(waitingFor(graph, declined, "implement"), ["approve-plan"]);
  assert.deepEqual(waitingFor(graph, declined, "review"), ["checks"]);
});

test("an outcome with no edge pauses and leaves the step unaccepted", () => {
  const graph = feature();
  const { state } = run(graph, [["plan", "done"]]);
  const result = acceptStep(graph, state, "approve-plan", entry("approve-plan", "changes-requested"));
  assert.equal(result.pause, "approve-plan ended changes-requested, and no edge continues from it");
  assert.equal(result.state, state);
  assert.deepEqual(readySteps(graph, result.state), ["approve-plan"]);
  const retried = acceptStep(graph, result.state, "approve-plan", entry("approve-plan", "approved", 2));
  assert.equal(retried.pause, undefined);
  assert.deepEqual(readySteps(graph, retried.state), ["implement"]);
});

test("changes requested reopens implement and everything after it", () => {
  const graph = feature();
  const { state, pause } = run(graph, [...roundOne, ["review", "changes-requested"]]);
  assert.equal(pause, undefined);
  assert.equal(state.round, 2);
  assert.deepEqual(state.rounds, { "review->implement:changes_requested": 1 });
  assert.deepEqual(Object.keys(state.accepted), ["plan", "approve-plan"]);
  assert.deepEqual(state.history.map(({ step, round }) => [step, round]), [["implement", 1], ["checks", 1], ["review", 1]]);
  assert.deepEqual(state.history[2], {
    step: "review", round: 1, record: entry("review", "", 4).record, sessions: ["session-review-4"],
    reopenedBy: "review->implement:changes_requested",
  });
  assert.deepEqual(readySteps(graph, state), ["implement"]);

  const next = run(graph, [["implement", "done"]], state).state;
  assert.equal(next.accepted.implement.round, 2);
});

test("a back edge reopens a side branch that consumed the old output", () => {
  // Docs summarizes the patch on a side branch; review sends the patch back, so the summary is stale too.
  const graph = {
    steps: [
      { id: "plan", label: "Plan", type: "agent", agent: agent({ output: "plan.md", produces: "plan" }) },
      { id: "implement", label: "Implement", type: "agent", inputs: ["plan"], agent: agent({ output: "patch", produces: "patch" }) },
      { id: "docs", label: "Docs", type: "agent", inputs: ["patch"], agent: agent({ output: "summary" }) },
      { id: "review", label: "Review", type: "agent", inputs: ["patch"], agent: agent({ produces: "review" }) },
    ],
    edges: [
      { from: "plan", to: "implement" },
      { from: "implement", to: "docs" },
      { from: "implement", to: "review" },
      { from: "review", to: "implement", when: "changes_requested", max_rounds: 2 },
    ],
  };
  const { state, pause } = run(graph, [["plan", "done"], ["implement", "done"], ["docs", "done"], ["review", "changes-requested"]]);
  assert.equal(pause, undefined);
  assert.deepEqual(Object.keys(state.accepted), ["plan"]);
  assert.deepEqual(state.history.map(({ step }) => step), ["implement", "docs", "review"]);
  assert.deepEqual(readySteps(graph, state), ["implement"]);
});

test("reopen starts a new round from a step and everything downstream of it", () => {
  const graph = feature();
  const { state } = run(graph, roundOne);
  const next = reopen(graph, state, "implement");
  assert.equal(next.round, 2);
  assert.deepEqual(Object.keys(next.accepted), ["plan", "approve-plan"]);
  assert.deepEqual(next.history.map(({ step, round }) => [step, round]), [["implement", 1], ["checks", 1]]);
  assert.deepEqual(next.rounds, state.rounds);
  assert.deepEqual(readySteps(graph, next), ["implement"]);
});

test("the round limit pauses instead of looping", () => {
  const graph = feature(2);
  const loop = [["implement", "done"], ["checks", "passed"], ["review", "changes-requested"]];
  const { state } = run(graph, [...roundOne, ["review", "changes-requested"], ...loop]);
  assert.equal(state.round, 3);
  assert.deepEqual(state.rounds, { "review->implement:changes_requested": 2 });

  const before = run(graph, loop.slice(0, 2), state).state;
  const result = acceptStep(graph, before, "review", entry("review", "changes-requested", 9));
  assert.equal(result.pause, "round limit reached; hand to a human");
  assert.equal(result.state, before);
  assert.deepEqual(readySteps(graph, result.state), ["review"]);
  assert.equal(result.state.accepted.implement.round, 3, "implement was not reopened");
});

test("a failed check with no failed edge pauses", () => {
  const graph = feature();
  const { state, pause } = run(graph, [...toImplement, ["implement", "done"], ["checks", "failed"]]);
  assert.equal(pause, "checks ended failed, and no edge continues from it");
  assert.equal(state.accepted.checks, undefined);
  assert.deepEqual(readySteps(graph, state), ["checks"]);
  assert.equal(isComplete(graph, state), false);
});

test("complete after the end step", () => {
  const graph = feature();
  const { state } = run(graph, roundOne);
  assert.equal(isComplete(graph, state), false);
  const { state: done, pause } = acceptStep(graph, state, "review", entry("review", "approved"));
  assert.equal(pause, undefined);
  assert.equal(isComplete(graph, done), true);
  assert.deepEqual(readySteps(graph, done), []);
  assert.equal(isComplete(graph, initialRun()), false);
});

test("an accepted step cannot be accepted again in the same round", () => {
  const graph = feature();
  const { state } = run(graph, [["plan", "done"]]);
  assert.throws(() => acceptStep(graph, state, "plan", entry("plan", "done")), { message: "plan is not ready; it is already accepted" });
  assert.throws(() => acceptStep(graph, state, "deploy", entry("deploy", "done")), { message: "deploy is not a step of this workflow" });
});

test("acceptStep leaves the state it was given untouched", () => {
  const graph = feature();
  const { state } = run(graph, roundOne);
  const before = structuredClone(state);
  acceptStep(graph, state, "review", entry("review", "changes-requested"));
  assert.deepEqual(state, before);
});
