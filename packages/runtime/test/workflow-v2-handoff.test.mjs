import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  capabilities, fixture, gitFlow, gitFlowPinned, json, parallelCompare, planImplementReview, planImplementReviewPullRequest, readJson,
  rejected, requiredChecks, sha256, success,
} from "../test-support/workflow-v2-cli-fixture.mjs";
import { renderGraphRunbook } from "../src/workflow-runbook-v2.ts";

test("plan, gate, implement, checks and review run to complete", (t) => {
  const f = fixture(t, planImplementReview());
  assert.equal(success(f.start()), "Next step: plan (brief: steps/plan/BRIEF.md)\n");
  const started = f.state();
  assert.deepEqual({ format: started.format, round: started.round, ready: started.ready, accepted: started.accepted },
    { format: 2, round: 1, ready: ["plan"], accepted: {} });
  assert.deepEqual(started.workflow, { key: "workflow:feature", version: 1, digest: "0123456789ab" });

  assert.equal(success(f.plan()), "Next step: approve-plan\n");
  assert.equal(success(f.approvePlan()), "Next step: implement (brief: steps/implement/BRIEF.md)\n");
  assert.equal(success(f.patch("implement", "impl-1", "claude-code")), "Next step: checks\n");
  assert.equal(success(f.checks("implement")), "Next step: review (brief: steps/review/BRIEF.md)\n");
  rejected(f.review("IMPL-1", "approved"), /needs a session independent of "implement"/);
  assert.equal(success(f.review("reviewer-1", "changes-requested")), "Next step: implement (brief: steps/implement/BRIEF.md)\n");
  const reopened = f.state();
  assert.equal(reopened.round, 2);
  assert.deepEqual(Object.keys(reopened.accepted), ["plan", "approve-plan"]);
  assert.deepEqual(reopened.history.map(({ step, round }) => [step, round]), [["implement", 1], ["checks", 1], ["review", 1]]);

  assert.equal(success(f.patch("implement", "impl-2", "claude-code")), "Next step: checks\n");
  assert.equal(success(f.checks("implement")), "Next step: review (brief: steps/review/BRIEF.md)\n");
  rejected(f.review("impl-1", "approved"), /needs a session independent of "implement"/);
  assert.equal(success(f.review("reviewer-2", "approved")), "Next step: complete\n");
  assert.equal(success(f.validate()), "Next step: complete\n");
  const done = f.state();
  assert.deepEqual(done.ready, []);
  assert.equal(done.accepted.review.round, 2);

  // Resume re-checks every accepted artifact against its digest.
  const plan = join(f.runDir, done.accepted.plan.artifact.path);
  const bytes = readFileSync(plan);
  writeFileSync(plan, "tampered");
  rejected(f.validate(), /plan\.json: digest mismatch/);
  writeFileSync(plan, bytes);
  assert.equal(success(f.validate()), "Next step: complete\n");
  assert.deepEqual(f.state(), done);
});

test("a join waits for every branch", (t) => {
  const f = fixture(t, parallelCompare());
  success(f.start());
  success(f.plan());
  success(f.approvePlan());
  assert.equal(success(f.patch("implement-claude", "claude-1", "claude-code")), "Next step: implement-codex (brief: steps/implement-codex/BRIEF.md)\n");
  const before = readFileSync(f.handoff);
  rejected(f.patch("compare", "compare-1", "claude-code"), /^compare is not ready; waiting for: implement-codex\n$/);
  assert.deepEqual(readFileSync(f.handoff), before);
  assert.equal(success(f.patch("implement-codex", "codex-1", "codex")), "Next step: compare (brief: steps/compare/BRIEF.md)\n");
  assert.equal(success(f.patch("compare", "compare-1", "claude-code")), "Next step: checks\n");
});

test("parallel branches are both ready", (t) => {
  const f = fixture(t, parallelCompare());
  success(f.start());
  success(f.plan());
  assert.equal(success(f.approvePlan()), "Next steps: implement-claude (brief: steps/implement-claude/BRIEF.md), implement-codex (brief: steps/implement-codex/BRIEF.md)\n");
  assert.equal(success(f.validate()), "Next steps: implement-claude (brief: steps/implement-claude/BRIEF.md), implement-codex (brief: steps/implement-codex/BRIEF.md)\n");
  assert.deepEqual(f.state().ready, ["implement-claude", "implement-codex"]);
});

test("a final review gate that requests changes pauses the parallel compare run", (t) => {
  const f = fixture(t, parallelCompare());
  success(f.start());
  success(f.plan());
  success(f.approvePlan());
  success(f.patch("implement-claude", "claude-1", "claude-code"));
  success(f.patch("implement-codex", "codex-1", "codex"));
  success(f.patch("compare", "compare-1", "claude-code"));
  assert.equal(success(f.checks("compare")), "Next step: review\n");
  const patch = () => ({ compare: f.state().accepted.compare.artifact.sha256 });
  rejected(f.gate("review", patch(), "changes-requested"),
    /^Paused at review: review ended changes-requested, and no edge continues from it\n$/);
  assert.equal(f.state().accepted.review, undefined);
  rejected(f.validate(), /^Paused at review: review ended changes-requested/);
  assert.equal(success(f.gate("review", patch())), "Next step: complete\n");
  assert.equal(f.state().pause, undefined);
});

test("a pause holds the run until the paused step is accepted", (t) => {
  const f = fixture(t, parallelCompare());
  success(f.start());
  success(f.plan());
  success(f.approvePlan());
  rejected(f.submit({ kind: "pause", at: "compare", reason: "Too early." }), /^compare is not ready; waiting for: implement-claude, implement-codex\n$/);
  rejected(f.submit({ kind: "pause", at: "implement-codex", reason: "Codex quota reached." }),
    /^Paused at implement-codex: Codex quota reached\.\n$/);
  assert.deepEqual(f.state().pause.at, "implement-codex");
  rejected(f.validate(), /^Paused at implement-codex: Codex quota reached\.\n$/);
  const paused = readFileSync(f.handoff);
  rejected(f.patch("implement-claude", "claude-1", "claude-code"), /the run is paused at implement-codex/);
  assert.deepEqual(readFileSync(f.handoff), paused);
  assert.equal(success(f.patch("implement-codex", "codex-1", "codex")), "Next step: implement-claude (brief: steps/implement-claude/BRIEF.md)\n");
  assert.equal(f.state().pause, undefined);
});

test("a failed check names the checks that did not pass", (t) => {
  const f = fixture(t, planImplementReview());
  success(f.start());
  success(f.plan());
  success(f.approvePlan());
  success(f.patch("implement", "impl-1", "claude-code"));
  rejected(f.checks("implement", [["unit", "failed"], ["lint", "not-run"]]),
    /^Paused at checks: checks ended failed, and no edge continues from it; required checks "unit" failed, "lint" was not run\n$/);
  const state = f.state();
  assert.equal(state.accepted.checks, undefined, "checks stay unaccepted so they can be submitted again");
  assert.deepEqual(state.ready, ["checks"]);
  assert.match(state.pause.input.path, /^submission-\d+\.json$/u);
  rejected(f.validate(), /^Paused at checks: checks ended failed/);

  // With an edge for failure, the run goes on and stderr still names the checks.
  const graph = planImplementReview();
  graph.edges.push({ from: "checks", to: "implement", when: "failed", max_rounds: 1 });
  const loop = fixture(t, graph);
  success(loop.start());
  success(loop.plan());
  success(loop.approvePlan());
  success(loop.patch("implement", "impl-1", "claude-code"));
  const result = loop.checks("implement", [["unit", "failed"]]);
  assert.equal(success(result), "Next step: implement (brief: steps/implement/BRIEF.md)\n");
  assert.equal(result.stderr, 'checks ended failed: required checks "unit" failed, "lint" is missing.\n');
  assert.equal(loop.state().round, 2);
});

test("a failed check is retried with new verification and continues", (t) => {
  const f = fixture(t, planImplementReview());
  success(f.start());
  success(f.plan());
  success(f.approvePlan());
  success(f.patch("implement", "impl-1", "claude-code"));
  rejected(f.checks("implement", [["unit", "passed"], ["lint", "failed"]]), /^Paused at checks: .*required check "lint" failed\n$/);
  const paused = readFileSync(f.handoff);
  rejected(f.review("reviewer-1", "approved"), /the run is paused at checks/);
  assert.deepEqual(readFileSync(f.handoff), paused);
  assert.equal(success(f.checks("implement")), "Next step: review (brief: steps/review/BRIEF.md)\n");
  const state = f.state();
  assert.equal(state.pause, undefined);
  assert.equal(state.round, 1);
  assert.equal(state.accepted.checks.outcome, "passed");
  assert.equal(success(f.review("reviewer-1", "approved")), "Next step: complete\n");
});

test("a replacement patch after a failed check reopens checks and review", (t) => {
  const f = fixture(t, planImplementReview());
  success(f.start());
  success(f.plan());
  success(f.approvePlan());
  success(f.patch("implement", "impl-1", "claude-code"));
  rejected(f.checks("implement", [["unit", "failed"], ["lint", "passed"]]), /^Paused at checks: /);

  // The same patch again is not a replacement, and it leaves the pause as it was.
  const paused = readFileSync(f.handoff);
  const same = f.submit({ ...readJson(join(f.runDir, f.state().accepted.implement.record.path)), session: f.session("impl-2", "claude-code", "patch") },
    { round: 2 });
  rejected(same, /replacement must have a different patch digest/);
  assert.deepEqual(readFileSync(f.handoff), paused);
  rejected(f.patch("implement", "impl-2", "claude-code"), /expected round 2; regenerate the input for this round/);

  assert.equal(success(f.patch("implement", "impl-2", "claude-code", { round: 2 })), "Next step: checks\n");
  let state = f.state();
  assert.equal(state.pause, undefined);
  assert.equal(state.round, 2);
  assert.deepEqual(state.history.map(({ step, round }) => [step, round]), [["implement", 1]]);

  assert.equal(success(f.checks("implement")), "Next step: review (brief: steps/review/BRIEF.md)\n");
  assert.equal(success(f.review("reviewer-1", "approved")), "Next step: complete\n");
  // Replacing the patch of a complete run reopens checks and review as well.
  assert.equal(success(f.patch("implement", "impl-3", "claude-code", { round: 3 })), "Next step: checks\n");
  state = f.state();
  assert.equal(state.round, 3);
  assert.deepEqual(Object.keys(state.accepted), ["plan", "approve-plan", "implement"]);
  assert.deepEqual(state.history.map(({ step, round }) => [step, round]),
    [["implement", 1], ["implement", 2], ["checks", 2], ["review", 2]]);
  rejected(f.review("impl-2", "approved"), /review is not ready; waiting for: checks/);
  assert.equal(success(f.checks("implement")), "Next step: review (brief: steps/review/BRIEF.md)\n");
  rejected(f.review("impl-2", "approved"), /needs a session independent of "implement"/);
  assert.equal(success(f.review("reviewer-2", "approved")), "Next step: complete\n");
  assert.equal(success(f.validate()), "Next step: complete\n");
});

test("the round limit pause clears on a corrected submission", (t) => {
  const f = fixture(t, planImplementReview(1));
  success(f.start());
  success(f.plan());
  success(f.approvePlan());
  success(f.patch("implement", "impl-1", "claude-code"));
  success(f.checks("implement"));
  assert.equal(success(f.review("reviewer-1", "changes-requested")), "Next step: implement (brief: steps/implement/BRIEF.md)\n");
  success(f.patch("implement", "impl-2", "claude-code"));
  success(f.checks("implement"));
  rejected(f.review("reviewer-2", "changes-requested"), /^Paused at review: round limit reached; hand to a human\n$/);
  const state = f.state();
  assert.equal(state.round, 2);
  assert.equal(state.accepted.review, undefined);
  assert.deepEqual(state.ready, ["review"]);
  assert.deepEqual(state.rounds, { "review->implement:changes_requested": 1 });

  assert.equal(success(f.review("reviewer-3", "approved")), "Next step: complete\n");
  assert.equal(f.state().pause, undefined);
});

/**
 * A run whose patch is implemented, checked and approved, so the step that opens the pull request is ready. The run
 * starts on startOn, a new branch, when given; tag also tags the base with that name. standards adds files to the corpus.
 */
function atPullRequest(t, { startOn, tag, standards } = {}) {
  const f = fixture(t, planImplementReviewPullRequest(), { standards });
  if (startOn) f.git("checkout", "-q", "-b", startOn);
  if (tag) f.git("tag", tag);
  success(f.start());
  success(f.plan());
  success(f.approvePlan());
  success(f.patch("implement", "impl-1", "claude-code"));
  success(f.checks("implement"));
  assert.equal(success(f.review("reviewer-1", "approved")), "Next step: open-pr (brief: steps/open-pr/BRIEF.md)\n");
  return f;
}

test("start records the branch the run started from, or null on a detached HEAD", (t) => {
  const f = fixture(t, planImplementReviewPullRequest());
  success(f.start());
  // The fixture repository is created without configuration, so its first branch is master.
  assert.equal(f.state().baseBranch, "master");

  const detached = fixture(t, planImplementReviewPullRequest());
  detached.git("checkout", "-q", "--detach");
  success(detached.start());
  assert.equal(detached.state().baseBranch, null);
  assert.equal(success(detached.plan()), "Next step: approve-plan\n");
});

test("start asks Git for the branch, so a reftable repository records its real branch", (t) => {
  const probe = mkdtempSync(join(tmpdir(), "std-reftable-"));
  t.after(() => rmSync(probe, { recursive: true, force: true }));
  const supported = spawnSync("git", ["init", "-q", "--ref-format=reftable", probe], { encoding: "utf8" }).status === 0;
  if (!supported) return t.skip("this git cannot create a reftable repository (git init --ref-format=reftable needs Git 2.45 or later)");
  const f = fixture(t, planImplementReviewPullRequest(), { refFormat: "reftable" });
  // A reftable HEAD file names refs/heads/.invalid; the real branch lives in the reftable.
  assert.equal(readFileSync(join(f.repo, ".git/HEAD"), "utf8"), "ref: refs/heads/.invalid\n");
  f.git("checkout", "-q", "-b", "develop");
  success(f.start());
  assert.equal(f.state().baseBranch, "develop");
});

test("a base branch that shares its name with a tag is recorded by its branch name and refused", (t) => {
  // With a tag of the same name, git symbolic-ref --short would say "heads/release".
  const f = atPullRequest(t, { startOn: "release", tag: "release" });
  assert.equal(f.state().baseBranch, "release");
  const before = readFileSync(f.handoff);
  const result = f.pullRequest({ branch: "release" });
  assert.equal(result.status, 1, result.stdout);
  assert.equal(result.stderr.replace(/^submission-\d+\.json: /u, ""), 'branch must not be "release", the branch the run started from.\n');
  assert.deepEqual(readFileSync(f.handoff), before);
});

test("a pull request whose head is the base with the reviewed patch applied completes the run", (t) => {
  const f = atPullRequest(t);
  const accepted = f.state().accepted.implement.artifact;
  const headRevision = f.commit([readFileSync(join(f.runDir, accepted.path))]);
  // The agent pushes from the new branch; what is checked out when validating does not matter.
  f.git("checkout", "-q", "-b", "std/add-paging", headRevision);
  assert.equal(success(f.pullRequest({ headRevision })), "Next step: complete\n");
  const { record, outcome, artifact, sessions } = f.state().accepted["open-pr"];
  const submitted = readJson(join(f.runDir, record.path));
  assert.equal(outcome, "done");
  assert.equal(submitted.branch, "std/add-paging");
  assert.deepEqual(artifact, submitted.description);
  assert.deepEqual(sessions, ["opener-1"]);
  // Validating again re-checks the accepted commit offline, on the new branch and back on the base branch.
  assert.equal(success(f.validate()), "Next step: complete\n");
  f.git("checkout", "-q", "master");
  assert.equal(success(f.validate()), "Next step: complete\n");
  assert.equal(f.git("status", "--porcelain"), "");
});

test("a pull request must carry exactly the accepted patch on top of the approved base", (t) => {
  const f = atPullRequest(t);
  const accepted = f.state().accepted.implement.artifact;
  const bytes = readFileSync(join(f.runDir, accepted.path));
  const other = f.artifact("other.diff", f.diff("# another change\n"));
  const before = readFileSync(f.handoff);
  const cases = [
    [{ patchSha256: other.sha256 }, "patchSha256 must name the accepted patch input."],
    [{ baseRevision: f.commit([]) }, 'baseRevision differs from the base of the accepted patch "implement".'],
    [{ headRevision: "0".repeat(40) }, "headRevision must identify a local Git commit."],
    [{ headRevision: f.commit([bytes], []) }, "headRevision must be one commit whose only parent is baseRevision."],
    // Add then revert: the head's tree is right, but another change sits between it and the base.
    [{ headRevision: f.commit([bytes], [f.commit([bytes, f.diff("# smuggled\n", "pyproject.toml")])]) },
      "headRevision must be one commit whose only parent is baseRevision."],
    [{ headRevision: f.commit([bytes], [f.baseRevision, f.commit([f.diff("# other history\n", "pyproject.toml")])]) },
      "headRevision must be one commit whose only parent is baseRevision."],
    [{ headRevision: f.commit([bytes, f.diff('[project]\nname = "acme-api"\n', "pyproject.toml")]) },
      "headRevision's tree must be the base tree with the accepted patch applied."],
    [{ headRevision: f.commit([readFileSync(join(f.runDir, other.path))]) },
      "headRevision's tree must be the base tree with the accepted patch applied."],
  ];
  for (const [fields, message] of cases) {
    const result = f.pullRequest(fields);
    assert.equal(result.status, 1, result.stdout);
    assert.equal(result.stderr.replace(/^submission-\d+\.json: /u, ""), `${message}\n`, JSON.stringify(fields));
    assert.deepEqual(readFileSync(f.handoff), before, message);
  }
});

test("a pull request needs a new branch, an https URL and a description", (t) => {
  const f = atPullRequest(t, { startOn: "develop" });
  assert.equal(f.state().baseBranch, "develop");
  // The recorded branch is refused even when another branch is checked out.
  f.git("checkout", "-q", "-b", "elsewhere");
  const before = readFileSync(f.handoff);
  const cases = [
    [{ branch: "bad..name" }, 'branch "bad..name" is not a valid branch name.'],
    [{ branch: "@{-1}" }, 'branch "@{-1}" is not a valid branch name.'],
    [{ branch: "main" }, "branch must not be main or master."],
    [{ branch: "master" }, "branch must not be main or master."],
    [{ branch: "@" }, 'branch "@" is not a valid branch name.'],
    [{ branch: "HEAD" }, 'branch "HEAD" is not a valid branch name.'],
    [{ branch: "head" }, 'branch "head" is not a valid branch name.'],
    [{ branch: "refs/heads/main" }, 'branch "refs/heads/main" must be a short branch name, not starting with refs/, heads/, tags/ or remotes/.'],
    [{ branch: "heads/main" }, 'branch "heads/main" must be a short branch name, not starting with refs/, heads/, tags/ or remotes/.'],
    [{ branch: "heads/develop" }, 'branch "heads/develop" must be a short branch name, not starting with refs/, heads/, tags/ or remotes/.'],
    [{ branch: "tags/v1" }, 'branch "tags/v1" must be a short branch name, not starting with refs/, heads/, tags/ or remotes/.'],
    [{ branch: "remotes/origin/feature" }, 'branch "remotes/origin/feature" must be a short branch name, not starting with refs/, heads/, tags/ or remotes/.'],
    [{ branch: "Main" }, "branch must not be main or master."],
    [{ branch: "MASTER" }, "branch must not be main or master."],
    [{ branch: "develop" }, 'branch must not be "develop", the branch the run started from.'],
    [{ branch: "Develop" }, 'branch must not be "develop", the branch the run started from.'],
    [{ url: "http://git.example.invalid/acme/api/pull/7" }, "url must be an https URL."],
    [{ url: "git.example.invalid/acme/api/pull/7" }, "url must be an https URL."],
    [{ url: "https://user:token@git.example.invalid/acme/api/pull/7" }, "url must not carry credentials, a query or a fragment."],
    [{ url: "https://git.example.invalid/acme/api/pull/7?token=secret" }, "url must not carry credentials, a query or a fragment."],
    [{ url: "https://git.example.invalid/acme/api/pull/7#discussion" }, "url must not carry credentials, a query or a fragment."],
    [{ description: f.artifact("empty.md", "") }, "description must not be empty."],
    [{ description: f.artifact("blank.md", " \n\n") }, "description must not be empty."],
  ];
  for (const [fields, message] of cases) {
    const result = f.pullRequest(fields);
    assert.equal(result.status, 1, result.stdout);
    assert.equal(result.stderr.replace(/^submission-\d+\.json: /u, ""), `${message}\n`, JSON.stringify(fields));
    assert.deepEqual(readFileSync(f.handoff), before, message);
  }
  assert.equal(success(f.pullRequest({ branch: "elsewhere" })), "Next step: complete\n");
});

test("a pull request may not push to the Project's base branch or a branch it protects", (t) => {
  const f = atPullRequest(t, { startOn: "feature/start", standards: gitFlow });
  assert.deepEqual(readJson(join(f.bundle, "bundle.json")).git, gitFlowPinned);
  const before = readFileSync(f.handoff);
  const cases = [
    // The format checks come first, and main, master and the start branch stay refused.
    [{ branch: "heads/develop" }, 'branch "heads/develop" must be a short branch name, not starting with refs/, heads/, tags/ or remotes/.'],
    [{ branch: "main" }, "branch must not be main or master."],
    [{ branch: "Master" }, "branch must not be main or master."],
    [{ branch: "feature/start" }, 'branch must not be "feature/start", the branch the run started from.'],
    [{ branch: "develop" }, 'branch must not be "develop", the Project\'s base branch.'],
    [{ branch: "Develop" }, 'branch must not be "develop", the Project\'s base branch.'],
    [{ branch: "release/1.2" }, 'branch "release/1.2" matches the Project\'s protected branch "release/*".'],
    [{ branch: "Release/2.0" }, 'branch "Release/2.0" matches the Project\'s protected branch "release/*".'],
    [{ branch: "hotfix" }, 'branch "hotfix" matches the Project\'s protected branch "hotfix/**".'],
    [{ branch: "hotfix/a/b" }, 'branch "hotfix/a/b" matches the Project\'s protected branch "hotfix/**".'],
  ];
  for (const [fields, message] of cases) {
    const result = f.pullRequest(fields);
    assert.equal(result.status, 1, result.stdout);
    assert.equal(result.stderr.replace(/^submission-\d+\.json: /u, ""), `${message}\n`, JSON.stringify(fields));
    assert.deepEqual(readFileSync(f.handoff), before, message);
  }
  assert.equal(success(f.pullRequest({ branch: "feature/x" })), "Next step: complete\n");
  // Validation re-checks the accepted pull request against the same rules.
  assert.equal(success(f.validate()), "Next step: complete\n");
});

test("a run may start from the Project's base branch, which its pull request may not push to", (t) => {
  const f = atPullRequest(t, { startOn: "develop", standards: gitFlow });
  assert.equal(f.state().baseBranch, "develop");
  const before = readFileSync(f.handoff);
  for (const [branch, message] of [["develop", 'branch must not be "develop", the branch the run started from.'],
    ["release/1.2", 'branch "release/1.2" matches the Project\'s protected branch "release/*".']]) {
    const result = f.pullRequest({ branch });
    assert.equal(result.status, 1, result.stdout);
    assert.equal(result.stderr.replace(/^submission-\d+\.json: /u, ""), `${message}\n`);
    assert.deepEqual(readFileSync(f.handoff), before);
  }
  // release/* covers one segment only.
  assert.equal(success(f.pullRequest({ branch: "release/1/2" })), "Next step: complete\n");
});

test("a revision 1, 2 or 3 runbook has no text for a pull-request step", () => {
  const config = {
    format: 2, workflow: { key: "workflow:feature", version: 1, digest: "0123456789ab" }, name: "Feature",
    assignment: { role: "coder", task: "add paging", paths: ["app/api/orders.py"] }, ...planImplementReviewPullRequest(),
  };
  for (const revision of [1, 2, 3]) {
    assert.throws(() => renderGraphRunbook(config, revision), { message: `Runbook revision ${revision} has no pull-request step; prepare a new bundle.` });
  }
  assert.match(renderGraphRunbook(config), /not the branch\s+the run started from \(baseBranch in handoff\.json\), compared without regard\s+to case;/u);
});

test("start names the Brief of each ready step", (t) => {
  const f = fixture(t, planImplementReview());
  assert.match(success(f.start()), /^Next step: plan \(brief: steps\/plan\/BRIEF\.md\)$/m);
});

test("a revision 1 bundle still starts and validates", (t) => {
  const f = fixture(t, planImplementReview());
  // Today's layout before step Briefs: no steps or source in bundle.json and the revision 1 runbook.
  const manifestPath = join(f.bundle, "bundle.json");
  const { steps: _, source: __, ...manifest } = readJson(manifestPath);
  const runbook = renderGraphRunbook(readJson(join(f.bundle, "workflow-config.json")), 1);
  writeFileSync(join(f.bundle, "RUNBOOK.md"), runbook);
  rmSync(join(f.bundle, "steps"), { recursive: true, force: true });
  json(manifestPath, {
    ...manifest, runbook: { revision: 1, path: "RUNBOOK.md", sha256: sha256(runbook) },
    artifacts: manifest.artifacts.filter(({ path }) => !path.startsWith("steps/")),
  });
  assert.match(runbook, /^# Muster workflow runbook — revision 1\n/u);
  assert.doesNotMatch(runbook, /steps\/plan\/BRIEF\.md/u);

  assert.equal(success(f.start()), "Next step: plan\n");
  assert.equal(f.state().runbookRevision, 1);
  assert.equal(success(f.plan()), "Next step: approve-plan\n");
  assert.equal(success(f.approvePlan()), "Next step: implement\n");
  assert.equal(success(f.validate()), "Next step: implement\n");
});

test("format 1 bundles keep the format 1 contract", (t) => {
  const f = fixture(t);
  assert.equal(success(f.start()), "Next step: plan\n");
  assert.equal(f.state().format, 1);
  const plan = f.artifact("plan.json", { baseRevision: f.baseRevision, body: "Add a fixture test.", requiredChecks });
  const session = {
    id: "planner-1", provenance: "operator", capabilities: ["read-repository", "write-plan", "interact-task-owner"],
    assets: { planning: f.pins.planning.entrypoint.sha256 },
  };
  assert.equal(success(f.submit({ step: "plan", session, plan, approval: { by: "task-owner", planSha256: plan.sha256 } })),
    "Next step: implement\n");
  assert.equal(f.state().nextStep, "implement");
});

test("an open-scope run accepts a patch to any repository file", (t) => {
  const f = fixture(t, planImplementReview(), { paths: [] });
  assert.deepEqual(readJson(join(f.bundle, "bundle.json")).assignment.paths, []);
  success(f.start());
  success(f.plan());
  success(f.approvePlan());
  // pyproject.toml is named nowhere in the assignment.
  const patch = f.artifact("implement-open.diff", f.diff('[project]\nname = "acme-api"\n', "pyproject.toml"));
  assert.equal(success(f.patch("implement", "impl-1", "claude-code", { patch })), "Next step: checks\n");
  assert.equal(f.state().accepted.implement.artifact.sha256, patch.sha256);
});

test("an open-scope patch cannot leave the repository", (t) => {
  const f = fixture(t, planImplementReview(), { paths: [] });
  success(f.start());
  success(f.plan());
  success(f.approvePlan());
  const before = readFileSync(f.handoff);
  for (const [name, path] of [["parent", "../outside.txt"], ["git-dir", ".git/config"]]) {
    const patch = f.artifact(`escape-${name}.diff`, [
      `diff --git a/${path} b/${path}`, "new file mode 100644", "--- /dev/null", `+++ b/${path}`, "@@ -0,0 +1 @@", "+escaped", "",
    ].join("\n"));
    const result = f.patch("implement", "impl-1", "claude-code", { patch });
    assert.equal(result.status, 1, result.stdout);
    assert.equal(result.stderr, `escape-${name}.diff: outside the repository: ${JSON.stringify(path)}.\n`);
    assert.deepEqual(readFileSync(f.handoff), before, path);
  }
});

test("format 1 still needs target paths", (t) => {
  const f = fixture(t);
  const config = join(f.cwd, "format-1.json");
  json(config, {
    format: 1, name: "Feature", assignment: { role: "coder", task: "add a test", paths: [] },
    clients: { plan: "copilot-cli", implement: "claude-code", review: "codex" },
  });
  const dest = join(f.cwd, "format-1-bundle");
  rejected(f.run("workflow", "prepare", "--dest", dest, "--config", config), /^workflow configuration: invalid assignment\.paths \(too_small\)\.\n$/u);
  assert.equal(existsSync(dest), false);
});
