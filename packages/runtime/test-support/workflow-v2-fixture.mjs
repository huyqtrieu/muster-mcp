import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkSubmissionV2 } from "../src/workflow-checks-v2.ts";
import { acceptStep, initialRun } from "../src/workflow-graph-run.ts";
import { submissionV2 } from "../src/workflow-records-v2.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const startedIn = process.cwd();
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function git(cwd, ...args) {
  const result = spawnSync("git", ["--no-pager", "-c", `core.hooksPath=${devNull}`, ...args], {
    cwd, encoding: "utf8", env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

export const target = "app/api/orders.py";
export const other = "app/api/other.py";
export const capabilities = {
  plan: ["read-repository", "write-plan"],
  patch: ["read-repository", "edit-in-scope"],
  review: ["read-handoff", "separate-session", "read-only-review"],
};
export const requiredChecks = [{ id: "unit", command: "npm test" }, { id: "lint", command: "npm run lint" }];

export const agent = (fields) => ({ provider: "claude-code", ...fields });
/** Plan, approve the plan, implement, run checks, then an independent review that can send the patch back. */
export function feature({ independent = true } = {}) {
  return {
    steps: [
      { id: "plan", label: "Plan", type: "agent", agent: agent({ assets: ["planning"], output: "plan", produces: "plan" }) },
      { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
      { id: "implement", label: "Implement", type: "agent", inputs: ["plan"],
        agent: agent({ assets: ["tdd", "verification"], output: "patch", produces: "patch" }) },
      { id: "checks", label: "Checks", type: "check", inputs: ["patch"] },
      { id: "review", label: "Review", type: "agent", inputs: ["patch"], ...(independent ? { independent_of: "implement" } : {}),
        agent: agent({ provider: "codex-cli", assets: ["review"], produces: "review" }) },
    ],
    edges: [
      { from: "plan", to: "approve-plan" },
      { from: "approve-plan", to: "implement", when: "approved" },
      { from: "implement", to: "checks" },
      { from: "checks", to: "review", when: "passed" },
      { from: "review", to: "implement", when: "changes_requested", max_rounds: 2 },
    ],
  };
}

export const diff = (path, before, after) => [
  `diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, "@@ -1 +1 @@", `-${before}`, `+${after}`, "",
].join("\n");

/**
 * A Git checkout with one commit, a run directory and reviewed assets, with helpers that write submissions and check
 * them in-process against a graph: feature() unless another is given.
 */
export function fixture(t, graph = feature()) {
  const cwd = join(root, "node_modules", `.std-v2-checks-${randomUUID()}`);
  const repo = join(cwd, "repo");
  const run = join(cwd, "run");
  const assets = join(cwd, "assets");
  mkdirSync(join(repo, "app/api"), { recursive: true });
  mkdirSync(run);
  mkdirSync(assets);
  writeFileSync(join(repo, target), "orders = []\n");
  writeFileSync(join(repo, other), "plain fixture\n");
  git(repo, "init", "-q", "--template=");
  git(repo, "add", ".");
  git(repo, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture base");
  const baseRevision = git(repo, "rev-parse", "HEAD").trim();
  // Base and patch checks read the object store of the checkout the command runs from.
  process.chdir(repo);
  t.after(() => {
    process.chdir(startedIn);
    rmSync(cwd, { recursive: true, force: true });
  });

  const pins = Object.fromEntries(["planning", "tdd", "verification", "reviewer"].map((slot) => {
    const text = `Synthetic ${slot} instructions.\n`;
    writeFileSync(join(assets, `${slot}.md`), text);
    return [slot, { source: "reviewed offline fixture", mode: "manual", entrypoint: { path: `${slot}.md`, sha256: sha256(text) }, companions: [] }];
  }));
  const runId = randomUUID();
  const identity = { format: 2, runId, bundleSha256: sha256("bundle"), runbookRevision: 1 };
  const handoff = { runId, bundleSha256: identity.bundleSha256, runbookRevision: 1,
    assignment: { project: "acme", role: "coder", task: "add paging", paths: [target] } };

  function artifact(path, value) {
    writeFileSync(join(run, path), typeof value === "string" ? value : JSON.stringify(value));
    return { path, sha256: sha256(readFileSync(join(run, path))) };
  }
  const pin = (slot) => pins[slot].entrypoint.sha256;
  function session(id, kind, slots, fields = {}) {
    return { id, provenance: "client", provider: "claude-code", capabilities: capabilities[kind],
      assets: Object.fromEntries(slots.map((slot) => [slot, pin(slot)])), ...fields };
  }

  let count = 0;
  /** Writes a submission for the step and checks it against the run so far. */
  async function check(state, step, kind, fields) {
    const path = `${step}-${++count}.json`;
    const record = artifact(path, { ...identity, round: state.round, step, kind, ...fields });
    const input = submissionV2.parse(JSON.parse(readFileSync(join(run, path), "utf8")));
    return checkSubmissionV2({ run, assets, pins, handoff, record }, graph, state, input);
  }
  async function accept(state, step, kind, fields) {
    const result = acceptStep(graph, state, step, await check(state, step, kind, fields));
    assert.equal(result.pause, undefined);
    return result.state;
  }

  const plan = (state = initialRun()) => accept(state, "plan", "plan", {
    session: session("planner", "plan", ["planning"]),
    plan: artifact("plan.json", { baseRevision, body: "Add paging.", requiredChecks }),
  });
  const approve = (state) => accept(state, "approve-plan", "gate", {
    approval: { by: "Task owner", decision: "approved", inputs: { plan: state.accepted.plan.artifact.sha256 } },
  });
  /** Patch fields for an agent session; after is the patched line of the target, which differs by round by default. */
  const patchFields = (state, id, path = target, after = `orders = [${state.round}]`) => ({
    session: session(id, "patch", ["tdd", "verification"]), baseRevision, planSha256: state.accepted.plan.artifact.sha256,
    patch: artifact(`patch-${count}.diff`, path === target
      ? diff(target, "orders = []", after) : diff(other, "plain fixture", "changed")),
  });
  const implement = (state, id = "implementer") => accept(state, "implement", "patch", patchFields(state, id));
  /** Verification fields for the patch the from step handed on. */
  function verificationFields(state, results, from = "implement") {
    return {
      verification: artifact(`verification-${count}.json`, {
        format: 1, runId, round: state.round, patchSha256: state.accepted[from].artifact.sha256,
        checks: results.map(([id, result]) => ({
          id, command: requiredChecks.find((entry) => entry.id === id).command, result,
          ...(result === "not-run" ? {} : { log: artifact(`${id}-${count}.log`, `${id} ${result}\n`) }),
        })),
      }),
    };
  }
  const checks = (state, results = [["unit", "passed"], ["lint", "passed"]]) => accept(state, "checks", "check", verificationFields(state, results));
  /** Review fields for the patch the from step handed on. */
  const reviewFields = (state, id, verdict = "approved", from = "implement") => ({
    session: session(id, "review", ["reviewer"], { provider: "codex-cli" }), mode: "manual",
    patchSha256: state.accepted[from].artifact.sha256, findings: artifact(`findings-${count}.md`, "No findings.\n"), verdict,
  });
  const toReview = async (implementer = "implementer") => checks(await implement(await approve(await plan()), implementer));
  return { run, baseRevision, graph, artifact, session, check, accept, plan, approve, patchFields, implement, verificationFields, checks, reviewFields, toReview };
}
