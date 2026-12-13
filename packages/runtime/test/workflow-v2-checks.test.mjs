import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { initialRun } from "../src/workflow-graph-run.ts";
import { feature, fixture, other } from "../test-support/workflow-v2-fixture.mjs";

test("a review from an implementer session is rejected", async (t) => {
  const f = fixture(t);
  let state = await f.toReview("Impl-A");
  for (const id of ["Impl-A", "impl-a", "IMPL-A"]) {
    await assert.rejects(f.check(state, "review", "review", f.reviewFields(state, id)),
      /review-\d+\.json: step "review" needs a session independent of "implement"; "impl-a" was used there\./i);
  }
  state = await f.accept(state, "review", "review", f.reviewFields(state, "reviewer-1", "changes-requested"));
  assert.equal(state.round, 2);
  assert.deepEqual(state.history.find(({ step }) => step === "implement").sessions, ["impl-a"]);

  // Round 2: a new implementer, but the round 1 implementer still may not review.
  state = await f.checks(await f.implement(state, "impl-b"));
  for (const id of ["IMPL-A", "impl-B"]) {
    await assert.rejects(f.check(state, "review", "review", f.reviewFields(state, id)), /needs a session independent of "implement"/);
  }
  const accepted = await f.check(state, "review", "review", f.reviewFields(state, "reviewer-2"));
  assert.equal(accepted.outcome, "approved");
  assert.equal(accepted.round, 2);
  assert.deepEqual(accepted.sessions, ["reviewer-2"]);

  // A review step without independent_of still rejects the sessions that produced the patch it reviews.
  const plain = fixture(t, feature({ independent: false }));
  const ready = await plain.toReview("Impl-A");
  await assert.rejects(plain.check(ready, "review", "review", plain.reviewFields(ready, "impl-A")),
    /needs a session independent of "implement"/);
});

test("a patch outside the target paths is rejected", async (t) => {
  const f = fixture(t);
  const state = await f.approve(await f.plan());
  await assert.rejects(f.check(state, "implement", "patch", f.patchFields(state, "implementer", other)),
    /patch-\d+\.diff: outside approved target paths: "app\/api\/other\.py"\./);
  await assert.rejects(f.check(state, "implement", "patch", { ...f.patchFields(state, "implementer"), baseRevision: "f".repeat(40) }),
    /implement-\d+\.json: baseRevision differs from the accepted plan "plan"\./);
  const accepted = await f.check(state, "implement", "patch", f.patchFields(state, "Implementer"));
  assert.equal(accepted.outcome, "done");
  assert.match(accepted.artifact.path, /^patch-\d+\.diff$/);
  assert.deepEqual(accepted.sessions, ["implementer"]);
});

test("a gate must approve the exact plan digest", async (t) => {
  const f = fixture(t);
  const state = await f.plan();
  const plan = state.accepted.plan.artifact.sha256;
  const gate = (inputs, decision = "approved") => f.check(state, "approve-plan", "gate", { approval: { by: "Task owner", decision, inputs } });
  await assert.rejects(gate({ plan: "0".repeat(64) }), /approve-plan-\d+\.json: approval must name the accepted digest of "plan"\./);
  await assert.rejects(gate({}), /approval must name the accepted digest of "plan"/);
  await assert.rejects(gate({ plan, extra: plan }), /approval names "extra", which is not an input of "approve-plan"\./);
  const approved = await gate({ plan });
  assert.equal(approved.outcome, "approved");
  assert.deepEqual(approved.sessions, []);
  assert.equal((await gate({ plan }, "changes-requested")).outcome, "changes-requested");
});

test("a check missing a required check fails, and one not-run check fails", async (t) => {
  const f = fixture(t);
  const state = await f.implement(await f.approve(await f.plan()));
  const outcome = async (results) => (await f.check(state, "checks", "check", f.verificationFields(state, results))).outcome;
  assert.equal(await outcome([["unit", "passed"]]), "failed");
  assert.equal(await outcome([["unit", "passed"], ["lint", "not-run"]]), "failed");
  assert.equal(await outcome([["unit", "failed"], ["lint", "passed"]]), "failed");
  assert.equal(await outcome([["lint", "passed"], ["unit", "passed"]]), "passed");
  await assert.rejects(outcome([["unit", "passed"], ["unit", "passed"], ["lint", "passed"]]), /unexpected, duplicate or changed check "unit"/);

  const fields = f.verificationFields(state, [["unit", "passed"], ["lint", "passed"]]);
  const stale = f.artifact("stale.json", { ...JSON.parse(readFileSync(join(f.run, fields.verification.path), "utf8")),
    patchSha256: "0".repeat(64) });
  await assert.rejects(f.check(state, "checks", "check", { verification: stale }), /patchSha256 must name the accepted patch input/);
});

test("a session from the wrong provider is rejected", async (t) => {
  const f = fixture(t);
  const plan = f.artifact("plan.json", { baseRevision: f.baseRevision, body: "Plan.", requiredChecks: [] });
  const session = f.session("planner", "plan", ["planning"], { provider: "codex-cli", model: "gpt-5.5" });
  await assert.rejects(f.check(initialRun(), "plan", "plan", { session, plan }),
    /plan-\d+\.json: session provider "codex-cli" differs from the step's provider "claude-code"\./);
});

test("a submission must match its step's kind, capabilities and pinned assets", async (t) => {
  const f = fixture(t);
  const plan = f.artifact("plan.json", { baseRevision: f.baseRevision, body: "Plan.", requiredChecks: [] });
  await assert.rejects(f.check(initialRun(), "plan", "notes", { session: f.session("planner", "plan", ["planning"]), notes: plan }),
    /step "plan" takes a plan submission, not notes\./);
  await assert.rejects(f.check(initialRun(), "plan", "plan", { session: f.session("planner", "plan", ["planning"], { capabilities: ["read-repository"] }), plan }),
    /missing required capability: write-plan/i);
  await assert.rejects(f.check(initialRun(), "plan", "plan", { session: f.session("planner", "plan", ["tdd"]), plan }),
    /did not attest the pinned planning asset/);
  await assert.rejects(f.check(initialRun(), "nope", "plan", { session: f.session("planner", "plan", ["planning"]), plan }),
    /"nope" is not a step of this workflow/);
});
