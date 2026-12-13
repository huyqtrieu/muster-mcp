import assert from "node:assert/strict";
import { test } from "node:test";
import { canonicalize } from "@std/core";
import {
  autoLayout, copySteps, createHistory, freeSpot, historyReducer, isDirty, newConnection, nextStepId, pasteClip, reduceGraph,
} from "../src/features/workflows/graph.ts";

const step = (id) => ({ id, label: id, type: "gate" });
const item = (extra = {}) => ({
  kind: "workflow", id: "team/flow", name: "Flow",
  steps: [step("plan"), step("build"), step("review")],
  edges: [{ from: "plan", to: "build" }, { from: "build", to: "review" }],
  ...extra,
});
const run = (history, ...actions) => actions.reduce(historyReducer, history);
const start = (value = item()) => createHistory(value);

test("deleting a step removes its edges and undo restores them", () => {
  const before = start();
  const after = run(before, { type: "remove", ids: { steps: ["build"], edges: [] } });
  assert.deepEqual(after.present.item.steps.map((s) => s.id), ["plan", "review"]);
  assert.deepEqual(after.present.item.edges, []);
  const undone = run(after, { type: "undo" });
  assert.deepEqual(undone.present.item, before.present.item);
  assert.deepEqual(run(undone, { type: "redo" }).present.item, after.present.item);
});

test("connect ignores a duplicate edge and a self-loop", () => {
  const state = { item: item(), selected: {} };
  assert.equal(reduceGraph(state, { type: "connect", from: "plan", to: "build" }), state);
  assert.equal(reduceGraph(state, { type: "connect", from: "plan", to: "plan" }), state);
  const added = reduceGraph(state, { type: "connect", from: "plan", to: "review" });
  assert.equal(added.item.edges.length, 3);
  assert.deepEqual(added.selected, { edge: "plan->review:always" });
  const conditional = reduceGraph(state, { type: "update-edge", id: "plan->build:always", patch: { when: "passed" } });
  assert.equal(conditional.item.edges[0].when, "passed");
  assert.equal(reduceGraph(conditional, { type: "connect", from: "plan", to: "build" }).item.edges.length, 3);
});

test("moves during one drag are a single undo step", () => {
  const at = (x) => ({ type: "move-step", id: "plan", to: { x, y: 0 }, dragging: true });
  const dragged = run(start(), at(10), at(20), at(30), { type: "end-drag" });
  assert.equal(dragged.past.length, 1);
  assert.deepEqual(dragged.present.item.layout.plan, { x: 30, y: 0 });
  const undone = run(dragged, { type: "undo" });
  assert.equal(undone.present.item.layout, undefined);
  assert.equal(undone.past.length, 0);
});

test("a drag that ends where it began leaves no undo step", () => {
  const origin = start(item({ layout: { plan: { x: 0, y: 0 } } }));
  const moves = [{ x: 5, y: 5 }, { x: 0, y: 0 }].map((to) => ({ type: "move-step", id: "plan", to, dragging: true }));
  assert.equal(run(origin, ...moves, { type: "end-drag" }).past.length, 0);
});

test("history keeps the latest 100 entries", () => {
  let history = start();
  for (let i = 0; i < 120; i++) history = historyReducer(history, { type: "move-step", id: "plan", to: { x: i, y: 0 } });
  assert.equal(history.past.length, 100);
});

test("auto-layout puts parallel branches in the same column", () => {
  const fork = item({
    steps: [step("plan"), step("api"), step("ui"), step("merge")],
    edges: [
      { from: "plan", to: "api" }, { from: "plan", to: "ui" },
      { from: "api", to: "merge" }, { from: "ui", to: "merge" },
    ],
  });
  const layout = autoLayout(fork);
  assert.deepEqual(layout.plan, { x: 0, y: 0 });
  assert.equal(layout.api.x, 240);
  assert.equal(layout.ui.x, 240);
  assert.deepEqual([layout.api.y, layout.ui.y], [0, 120]);
  assert.deepEqual(layout.merge, { x: 480, y: 0 });
});

test("auto-layout ignores a bounded back edge", () => {
  const loop = item({ edges: [
    { from: "plan", to: "build" }, { from: "build", to: "review" },
    { from: "review", to: "build", when: "changes_requested", max_rounds: 3 },
  ] });
  assert.deepEqual(Object.values(autoLayout(loop)).map((p) => p.x), [0, 240, 480]);
});

test("layout-only edits keep the content digest", () => {
  const initial = item();
  const moved = run(start(initial), { type: "move-step", id: "plan", to: { x: 40, y: 80 } }).present.item;
  assert.equal(canonicalize(moved), canonicalize(initial));
  assert.equal(isDirty(initial, moved), true);
  assert.equal(isDirty(initial, run(start(initial), { type: "move-step", id: "plan", to: { x: 40, y: 80 } }, { type: "undo" }).present.item), false);
  const renamed = reduceGraph({ item: initial, selected: {} }, { type: "update-step", id: "plan", patch: { label: "Plan it" } }).item;
  assert.notEqual(canonicalize(renamed), canonicalize(initial));
});

test("renaming a step rewrites its edges, layout and selection", () => {
  const state = { item: item({ layout: { plan: { x: 1, y: 2 } } }), selected: { step: "plan", edge: "plan->build:always" } };
  const next = reduceGraph(state, { type: "update-step", id: "plan", patch: { id: "scope" } });
  assert.equal(next.item.edges[0].from, "scope");
  assert.deepEqual(next.item.layout, { scope: { x: 1, y: 2 } });
  assert.deepEqual(next.selected, { step: "scope", edge: "scope->build:always" });
});

test("add-step places and selects the step; nextStepId finds a free ID", () => {
  const added = reduceGraph({ item: item(), selected: {} }, { type: "add-step", step: step("deploy"), at: { x: 9, y: 9 } });
  assert.deepEqual(added.item.layout, { deploy: { x: 9, y: 9 } });
  assert.deepEqual(added.selected, { step: "deploy" });
  assert.equal(nextStepId(item(), "implement"), "implement");
  const taken = item({ steps: [step("implement"), step("implement-2")] });
  assert.equal(nextStepId(taken, "implement"), "implement-3");
});

test("saving moves the dirty baseline without an undo step", () => {
  const moved = run(start(), { type: "move-step", id: "plan", to: { x: 40, y: 80 } });
  assert.equal(isDirty(moved.saved, moved.present.item), true);
  const saved = run(moved, { type: "mark-saved", item: moved.present.item });
  assert.equal(isDirty(saved.saved, saved.present.item), false);
  assert.equal(saved.past.length, 1);
  const undone = run(saved, { type: "undo" });
  assert.equal(undone.saved, saved.saved);
  assert.equal(isDirty(undone.saved, undone.present.item), true);
  assert.equal(isDirty(run(undone, { type: "redo" }).saved, saved.present.item), false);
});

test("edits that change nothing record no undo step", () => {
  const laidOut = item({ layout: autoLayout(item()) });
  const history = start(laidOut);
  const id = "plan->build:always";
  for (const action of [
    { type: "remove", ids: { steps: [], edges: [] } },
    { type: "remove", ids: { steps: ["missing"], edges: ["missing->plan:always"] } },
    { type: "auto-layout" },
    { type: "move-step", id: "plan", to: laidOut.layout.plan },
    { type: "update-step", id: "plan", patch: { label: "plan" } },
    { type: "update-edge", id, patch: { from: "plan" } },
  ]) {
    assert.equal(historyReducer(history, action), history, action.type);
  }
});

test("adding or renaming onto a taken ID is refused", () => {
  const state = { item: item({ edges: [{ from: "plan", to: "build" }, { from: "plan", to: "build", when: "passed" }] }), selected: {} };
  assert.equal(reduceGraph(state, { type: "add-step", step: step("build"), at: { x: 0, y: 0 } }), state);
  assert.equal(reduceGraph(state, { type: "update-step", id: "plan", patch: { id: "review" } }), state);
  assert.equal(reduceGraph(state, { type: "update-edge", id: "plan->build:passed", patch: { when: undefined } }), state);
});

test("selection changes are not undo steps and undo drops a stale selection", () => {
  const added = run(start(), { type: "add-step", step: step("deploy"), at: { x: 0, y: 0 } }, { type: "select", step: "plan" });
  assert.equal(added.past.length, 1);
  assert.deepEqual(run(added, { type: "undo" }).present.selected, {});
});

test("keystrokes in one text field are a single undo step", () => {
  const type = (id, label, typing = "label") => ({ type: "update-step", id, patch: { label }, typing });
  const typed = run(start(), type("plan", "P"), type("plan", "Pl"), type("plan", "Pla"));
  assert.equal(typed.past.length, 1);
  assert.equal(typed.present.item.steps[0].label, "Pla");
  const undone = run(typed, { type: "undo" });
  assert.equal(undone.present.item.steps[0].label, "plan");
  assert.equal(undone.past.length, 0);

  // Another step, another field, or any other edit in between starts a new entry.
  assert.equal(run(typed, type("build", "B"), type("plan", "Plan")).past.length, 3);
  assert.equal(run(typed, { type: "update-step", id: "plan", patch: { label: "Plan" }, typing: "output" }).past.length, 2);
  assert.equal(run(typed, { type: "connect", from: "plan", to: "review" }, type("plan", "Plan")).past.length, 3);
  // After an undo or a new selection, typing again is a new step too.
  assert.equal(run(typed, { type: "undo" }, type("plan", "Pl")).past.length, 1);
  assert.equal(run(typed, { type: "select", step: "build" }, { type: "select", step: "plan" }, type("plan", "Plan")).past.length, 2);
  // Edits that aren't typing, such as picks from a menu, each stay their own step.
  const picks = run(start(), { type: "update-step", id: "plan", patch: { type: "check" } }, { type: "update-step", id: "plan", patch: { type: "gate" } });
  assert.equal(picks.past.length, 2);
});

test("workflow details edit in place and typing in one field is one undo step", () => {
  const typed = run(start(),
    { type: "update-item", patch: { name: "F" }, typing: "name" },
    { type: "update-item", patch: { name: "Fl" }, typing: "name" },
    { type: "update-item", patch: { name: "Fleet" }, typing: "name" });
  assert.equal(typed.present.item.name, "Fleet");
  assert.equal(typed.past.length, 1);
  const described = run(typed, { type: "update-item", patch: { description: "Ships it" }, typing: "description" });
  assert.equal(described.past.length, 2, "another field starts another entry");
  const role = run(described, { type: "update-item", patch: { assignment_defaults: { role: "coder" } } });
  assert.deepEqual(role.present.item.assignment_defaults, { role: "coder" });
  const cleared = run(role, { type: "update-item", patch: { description: undefined, assignment_defaults: undefined } });
  assert.equal("description" in cleared.present.item, false);
  assert.equal("assignment_defaults" in cleared.present.item, false);
  assert.equal(cleared.present.item.id, "team/flow");
  assert.equal(run(cleared, { type: "undo" }, { type: "undo" }, { type: "undo" }, { type: "undo" }).present.item.name, "Flow");
  // A step keystroke and a workflow keystroke never share an entry.
  const mixed = run(start(), { type: "update-item", patch: { name: "A" }, typing: "name" },
    { type: "update-step", id: "plan", patch: { label: "P" }, typing: "name" });
  assert.equal(mixed.past.length, 2);
  const state = { item: item(), selected: {} };
  assert.equal(reduceGraph(state, { type: "update-item", patch: { name: "Flow" } }), state, "an unchanged field is no edit");
});

test("a step that stops being an agent drops its own and others' independence", () => {
  const agent = (id, extra = {}) => ({ id, label: id, type: "agent", agent: { provider: "claude-code" }, ...extra });
  const value = item({ steps: [agent("plan"), agent("build", { independent_of: "plan" }), agent("review", { independent_of: "build" })] });
  const history = run(start(value), { type: "update-step", id: "build", patch: { type: "gate", agent: undefined } });
  const [plan, build, review] = history.present.item.steps;
  assert.deepEqual(build, { id: "build", label: "build", type: "gate" });
  assert.equal("independent_of" in review, false);
  assert.deepEqual(plan, value.steps[0]);
  assert.equal(history.past.length, 1, "one undo step restores both");
  assert.deepEqual(run(history, { type: "undo" }).present.item, value);
  // Staying an agent keeps independence untouched.
  const relabelled = run(start(value), { type: "update-step", id: "build", patch: { label: "Build" } });
  assert.equal(relabelled.present.item.steps[2].independent_of, "build");
});

test("a drop moves several steps as one undo step", () => {
  const moved = run(start(), { type: "move-steps", to: { plan: { x: 40, y: 0 }, build: { x: 280, y: 20 } } });
  assert.equal(moved.past.length, 1);
  assert.deepEqual(moved.present.item.layout, { plan: { x: 40, y: 0 }, build: { x: 280, y: 20 } });
  assert.equal(run(moved, { type: "undo" }).present.item.layout, undefined);
  // Moving steps to where they already are records nothing.
  assert.equal(run(moved, { type: "move-steps", to: { plan: { x: 40, y: 0 } } }).past.length, 1);
});

test("a step added after another is connected in the same undo step", () => {
  const added = run(start(), { type: "add-step", step: step("check"), at: { x: 0, y: 0 }, from: { id: "review", when: "approved" } });
  assert.deepEqual(added.present.item.edges.at(-1), { from: "review", to: "check", when: "approved" });
  assert.deepEqual(added.present.selected, { step: "check" });
  const undone = run(added, { type: "undo" });
  assert.deepEqual(undone.present.item, start().present.item);
});

test("a new connection starts with the condition its source needs", () => {
  const flow = item({ steps: [step("plan"), { id: "run", label: "Run", type: "check" }, { id: "fix", label: "Fix", type: "agent", agent: { provider: "claude-code" } }] });
  // A gate decides with approved, then changes requested once approved is taken.
  assert.deepEqual(newConnection(flow, "plan", "fix"), { when: "approved" });
  assert.deepEqual(newConnection({ ...flow, edges: [{ from: "plan", to: "fix", when: "approved" }] }, "plan", "run"), { when: "changes_requested" });
  assert.deepEqual(newConnection(flow, "run", "fix"), { when: "passed" });
  // A plain agent step needs no condition.
  assert.deepEqual(newConnection(flow, "fix", "run"), {});
  // A loop back runs on the second outcome and is bounded.
  const looped = { ...flow, edges: [{ from: "fix", to: "run" }] };
  assert.deepEqual(newConnection(looped, "run", "fix"), { when: "failed", max_rounds: 3 });
});

test("pasted steps get free IDs, keep their connections among themselves and select together", () => {
  const value = item({ layout: { plan: { x: 0, y: 0 }, build: { x: 240, y: 0 }, review: { x: 480, y: 0 } } });
  const clip = copySteps(value, ["plan", "build"]);
  assert.deepEqual(clip.edges, [{ from: "plan", to: "build" }]);
  const action = pasteClip(value, clip, { offset: { x: 40, y: 40 } });
  assert.deepEqual(action.steps.map((entry) => [entry.id, entry.label]), [["plan-2", "plan copy"], ["build-2", "build copy"]]);
  assert.deepEqual(action.edges, [{ from: "plan-2", to: "build-2" }]);
  assert.deepEqual(action.layout, { "plan-2": { x: 40, y: 40 }, "build-2": { x: 280, y: 40 } });
  const pasted = run(createHistory(value), action);
  assert.deepEqual(pasted.present.selected, { steps: ["plan-2", "build-2"] });
  assert.equal(pasted.past.length, 1);
  // Placed at a point, the copy's top left corner lands there.
  assert.deepEqual(pasteClip(value, clip, { at: { x: 100, y: 200 } }).layout, { "plan-2": { x: 100, y: 200 }, "build-2": { x: 340, y: 200 } });
});

test("a group selection keeps only steps that exist, and a group of one is a single step", () => {
  const state = { item: item(), selected: {} };
  assert.deepEqual(reduceGraph(state, { type: "select", steps: ["plan", "build"] }).selected, { steps: ["plan", "build"] });
  assert.deepEqual(reduceGraph(state, { type: "select", steps: ["plan", "gone"] }).selected, { step: "plan" });
  const removed = reduceGraph({ ...state, selected: { steps: ["plan", "build"] } }, { type: "remove", ids: { steps: ["build"], edges: [] } });
  assert.deepEqual(removed.selected, { step: "plan" });
});

test("a step added without a point lands clear of the others", () => {
  const value = item({ layout: { plan: { x: 0, y: 0 } } });
  assert.deepEqual(freeSpot(value, { x: 7, y: 3 }), { x: 0, y: 120 });
  assert.deepEqual(freeSpot(value, { x: 400, y: 0 }), { x: 400, y: 0 });
});
