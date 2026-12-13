import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const entry = fileURLToPath(new URL(process.env.STD_TEST_SOURCE === "1"
  ? "../src/cli.ts" : "../../../plugin/dist/std.mjs", import.meta.url));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function success(result) {
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function rejected(result, message) {
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, message);
}

function git(cwd, ...args) {
  return success(spawnSync("git", ["--no-pager", "-c", `core.hooksPath=${devNull}`, ...args], {
    cwd, encoding: "utf8", env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull },
  }));
}

const target = "app/api/orders.py";
const other = "app/api/other.py";

function fixture(t, targets = [target]) {
  const cwd = join(root, "node_modules", `.std-handoff-${randomUUID()}`);
  const repo = join(cwd, "corpus-acme-repo");
  const bundle = join(cwd, "bundle");
  const runDir = join(cwd, "run");
  const assets = join(cwd, "assets");
  const inventory = join(cwd, "reviewed.json");
  const handoff = join(runDir, "handoff.json");
  mkdirSync(cwd);
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync(join(root, "fixtures/corpus-acme-repo"), repo, { recursive: true });
  writeFileSync(join(repo, other), "plain fixture\n");
  git(repo, "init", "-q", "--template=");
  git(repo, "add", ".");
  git(repo, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture base");
  const baseRevision = git(repo, "rev-parse", "HEAD").trim();
  mkdirSync(assets);
  const pins = Object.fromEntries(["planning", "tdd", "verification", "reviewer"].map((slot) => {
    const text = `Synthetic ${slot} instructions.\n`;
    const path = `${slot}.md`;
    writeFileSync(join(assets, path), text);
    return [slot, {
      source: "reviewed offline fixture", mode: "manual",
      entrypoint: { path, sha256: sha256(text) }, companions: [],
    }];
  }));
  json(inventory, { format: 1, assets: pins });

  function runFrom(directory, env, ...args) {
    const result = spawnSync(process.execPath, [entry, ...args], {
      cwd: directory, encoding: "utf8", env: { PATH: process.env.PATH, STD_HOME: join(cwd, "std-home"), ...env },
    });
    assert.ifError(result.error);
    return result;
  }
  const run = (...args) => runFrom(repo, {}, ...args);
  success(run("build", join(root, "fixtures/corpus-acme")));
  success(run("workflow", "prepare", "--dest", bundle, "--role", "coder", "--task", "add a test", "--inventory", inventory, ...targets));
  const flags = ["--bundle", bundle, "--run", runDir, "--inventory", inventory];
  function artifact(path, value) {
    const file = join(runDir, path);
    if (typeof value === "string") writeFileSync(file, value);
    else json(file, value);
    return { path, sha256: sha256(readFileSync(file)) };
  }
  function submission(step, fields, overrides = {}) {
    const { format, runId, bundleSha256, runbookRevision, round } = readJson(handoff);
    return { format, runId, bundleSha256, runbookRevision, round, step, ...fields, ...overrides };
  }
  return {
    cwd, repo, bundle, runDir, assets, pins, inventory, handoff, baseRevision,
    start: () => run("workflow", "start", ...flags),
    validate: (input, directory = repo, env = {}) => runFrom(directory, env,
      "workflow", "validate", ...flags, "--assets", assets, ...(input ? ["--input", input] : [])),
    artifact, submission,
  };
}

test("start pins a prepared assignment and rejects changed or symlinked bundle inputs", (t) => {
  const f = fixture(t);
  const manifestPath = join(f.bundle, "bundle.json");
  const manifestBytes = readFileSync(manifestPath);
  const manifest = readJson(manifestPath);
  const brief = join(f.bundle, "BRIEF.md");
  const briefBytes = readFileSync(brief);
  const inventory = readFileSync(f.inventory);
  const stagedInventory = join(f.bundle, manifest.inventory.path);
  assert.deepEqual(readFileSync(stagedInventory), inventory);
  writeFileSync(stagedInventory, Buffer.concat([inventory, Buffer.from("\n")]));
  rejected(f.start(), /asset-inventory\.json.*digest mismatch/i);
  writeFileSync(stagedInventory, inventory);
  writeFileSync(f.inventory, Buffer.concat([inventory, Buffer.from("\n")]));
  rejected(f.start(), /inventory digest mismatch/i);
  writeFileSync(f.inventory, inventory);

  json(manifestPath, { ...manifest, runbook: { ...manifest.runbook, revision: 999 } });
  rejected(f.start(), /runbook.*revision/i);
  writeFileSync(manifestPath, manifestBytes);
  writeFileSync(brief, "altered Brief");
  rejected(f.start(), /BRIEF\.md.*digest/i);
  rmSync(brief);
  writeFileSync(join(f.cwd, "outside.md"), briefBytes);
  symlinkSync(join(f.cwd, "outside.md"), brief);
  rejected(f.start(), /BRIEF\.md.*symlink/i);
  assert.equal(existsSync(f.runDir), false);

  rmSync(brief);
  writeFileSync(brief, briefBytes);
  assert.match(success(f.start()), /Next step: plan/);
  const handoff = readJson(f.handoff);
  assert.equal(handoff.nextStep, "plan");
  assert.deepEqual(handoff.accepted, {});
  assert.deepEqual(handoff.assignment, manifest.assignment);
  assert.equal(handoff.bundleSha256, sha256(manifestBytes));
  assert.equal(handoff.inventorySha256, sha256(inventory));
  assert.equal(handoff.briefSha256, sha256(briefBytes));
  assert.deepEqual(readFileSync(manifestPath), manifestBytes);
});

const requiredChecks = [{ id: "tests", command: "echo must-not-run > handoff-command-ran" }];

function planInput(f, baseRevision = f.baseRevision) {
  const plan = f.artifact("plan.json", { baseRevision, body: "Add a fixture test.", requiredChecks });
  const session = {
    id: "planner-1", provenance: "operator",
    capabilities: ["read-repository", "write-plan", "interact-task-owner"],
    assets: { planning: f.pins.planning.entrypoint.sha256 },
  };
  return f.submission("plan", { session, plan, approval: { by: "task-owner", planSha256: plan.sha256 } });
}

test("only approval for the exact plan advances the handoff; resume rechecks the accepted plan and bundle", (t) => {
  const f = fixture(t);
  success(f.start());
  const original = readFileSync(f.handoff);
  const input = planInput(f);
  f.artifact("approval.json", { ...input, approval: { ...input.approval, planSha256: "0".repeat(64) } });
  rejected(f.validate("approval.json"), /approval.*plan digest/i);
  assert.deepEqual(readFileSync(f.handoff), original);

  f.artifact("approval.json", input);
  rejected(f.validate("../outside.json"), /unsafe run artifact path/i);
  symlinkSync(f.runDir, join(f.runDir, "alias"), "dir");
  rejected(f.validate("alias/approval.json"), /alias\/approval\.json.*symlink/i);
  assert.deepEqual(readFileSync(f.handoff), original);
  assert.match(success(f.validate("approval.json")), /Next step: implement/);
  const accepted = readFileSync(f.handoff);
  assert.deepEqual(readJson(f.handoff).accepted.plan.plan, input.plan);
  assert.match(success(f.validate()), /Next step: implement/);

  const planFile = join(f.runDir, input.plan.path);
  const planBytes = readFileSync(planFile);
  rmSync(planFile);
  rejected(f.validate(), /plan\.json.*missing/i);
  writeFileSync(planFile, planBytes);
  const manifestPath = join(f.bundle, "bundle.json");
  const manifest = readJson(manifestPath);
  manifest.assignment.paths = ["unapproved.py"];
  json(manifestPath, manifest);
  rejected(f.validate(), /bundle\.json.*digest/i);
  assert.deepEqual(readFileSync(f.handoff), accepted);
});

function acceptPlan(f) {
  success(f.start());
  const input = planInput(f);
  f.artifact("approval.json", input);
  success(f.validate("approval.json"));
  return input.plan;
}

function changedFile(f, path, text) {
  const file = join(f.repo, path);
  const original = readFileSync(file);
  try {
    writeFileSync(file, text);
    return git(f.repo, "diff", "--binary", f.baseRevision, "--", path);
  } finally {
    writeFileSync(file, original);
  }
}

function implementation(f, plan, {
  round = readJson(f.handoff).round, result = "passed", checks = true,
  diff = changedFile(f, target, `# Synthetic patch, round ${round}.\n`),
} = {}) {
  const patch = f.artifact(`patch-${round}.diff`, diff);
  const log = f.artifact(`check-${round}.txt`, `Synthetic result: ${result}\n`);
  const verification = f.artifact(`evidence-${round}.json`, {
    format: 1, runId: readJson(f.handoff).runId, round, patchSha256: patch.sha256,
    checks: checks ? [{ ...requiredChecks[0], result, log }] : [],
  });
  const session = {
    id: `implementer-${round}`, provenance: "client",
    capabilities: ["read-repository", "edit-in-scope", "run-checks"],
    assets: { tdd: f.pins.tdd.entrypoint.sha256, verification: f.pins.verification.entrypoint.sha256 },
  };
  return f.submission("implement", { session, baseRevision: f.baseRevision, planSha256: plan.sha256, patch, verification }, { round });
}

test("plan approval requires the full object ID of a locally available Git commit", (t) => {
  const f = fixture(t);
  success(f.start());
  const initial = readFileSync(f.handoff);
  const blob = git(f.repo, "rev-parse", `HEAD:${target}`).trim();
  for (const revision of ["a".repeat(40), blob]) {
    f.artifact("approval.json", planInput(f, revision));
    rejected(f.validate("approval.json"), /base revision.*local Git commit/i);
    assert.deepEqual(readFileSync(f.handoff), initial);
  }
  f.artifact("approval.json", planInput(f));
  assert.match(success(f.validate("approval.json")), /Next step: implement/);
});

test("verification checks patch applicability and scope without touching a same-base checkout or its index", (t) => {
  const f = fixture(t, [target, "app/api/renamed.py"]);
  const plan = acceptPlan(f);
  const initial = readFileSync(f.handoff);
  const valid = changedFile(f, target, "# Proposed change.\n");
  // A normal diff from a different base is not evidence against the approved base.
  writeFileSync(join(f.repo, target), "# Other base contents.\n");
  git(f.repo, "add", "--", target);
  git(f.repo, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "other base");
  writeFileSync(join(f.repo, target), "# From other base.\n");
  const wrongBase = git(f.repo, "diff", "--binary", "HEAD", "--", target);
  git(f.repo, "reset", "--hard", f.baseRevision);

  const outOfScope = changedFile(f, other, "# Unapproved edit.\n");
  git(f.repo, "mv", other, "app/api/renamed.py");
  const rename = git(f.repo, "diff", "--cached", "--binary", "-M", f.baseRevision);
  git(f.repo, "reset", "--hard", f.baseRevision);
  git(f.repo, "mv", target, "app/api/outside.py");
  const moveOut = git(f.repo, "diff", "--cached", "--binary", "-M", f.baseRevision);
  git(f.repo, "reset", "--hard", f.baseRevision);
  rmSync(join(f.repo, other));
  const deletion = git(f.repo, "diff", "--binary", f.baseRevision, "--", other);
  git(f.repo, "reset", "--hard", f.baseRevision);

  for (const [diff, message] of [
    ["This is not a diff.\n", /patch-1\.diff.*does not apply/i],
    [wrongBase, /patch-1\.diff.*does not apply/i],
    [outOfScope, /patch-1\.diff.*outside.*other\.py/i],
    [rename, /patch-1\.diff.*outside.*other\.py/i],
    [moveOut, /patch-1\.diff.*outside.*outside\.py/i],
    [deletion, /patch-1\.diff.*outside.*other\.py/i],
  ]) {
    const ref = f.artifact("implementation.json", implementation(f, plan, { diff }));
    rejected(f.validate(ref.path), message);
    assert.deepEqual(readFileSync(f.handoff), initial);
  }

  const copy = join(f.cwd, "independent-checkout");
  git(f.cwd, "clone", "-q", "--no-local", f.repo, copy);
  const newName = "app/api/renamed.py";
  git(copy, "mv", target, newName);
  writeFileSync(join(copy, newName), "# Unstaged work in another checkout.\n");
  const index = join(copy, ".git/index");
  const status = git(copy, "status", "--porcelain=v1");
  const bytes = readFileSync(index);
  const ref = f.artifact("implementation.json", implementation(f, plan, { diff: valid }));
  assert.match(success(f.validate(ref.path, copy, {
    GIT_DIR: join(f.cwd, "not-a-repo"), GIT_WORK_TREE: f.repo, GIT_INDEX_FILE: index,
    GIT_OBJECT_DIRECTORY: join(f.cwd, "no-objects"), GIT_CONFIG_COUNT: "0",
  })), /Next step: review/);
  assert.deepEqual(readFileSync(index), bytes);
  assert.equal(git(copy, "status", "--porcelain=v1"), status);
  assert.equal(readFileSync(join(copy, newName), "utf8"), "# Unstaged work in another checkout.\n");
  assert.equal(git(f.repo, "status", "--porcelain=v1"), "");

  const linked = join(f.cwd, "linked-checkout");
  git(f.repo, "worktree", "add", "--detach", "--quiet", linked, f.baseRevision);
  assert.match(success(f.validate(undefined, join(linked, "app/api"))), /Next step: review/);
});

test("a patch cannot be accepted for an assignment with no target files", (t) => {
  const f = fixture(t, []);
  const plan = acceptPlan(f);
  const initial = readFileSync(f.handoff);
  const ref = f.artifact("implementation.json", implementation(f, plan));
  rejected(f.validate(ref.path), /no target paths/i);
  assert.deepEqual(readFileSync(f.handoff), initial);
});

test("failed or omitted checks pause; only evidence for the exact patch advances to review", (t) => {
  const f = fixture(t);
  const plan = acceptPlan(f);
  const accepted = readJson(f.handoff).accepted;
  for (const options of [{ result: "failed" }, { checks: false }]) {
    const input = implementation(f, plan, options);
    const ref = f.artifact("implementation.json", input);
    rejected(f.validate(ref.path), /Paused at implement: required check "tests" (?:failed|is missing)/i);
    const state = readJson(f.handoff);
    assert.equal(state.nextStep, "implement");
    assert.deepEqual(state.accepted, accepted);
    assert.deepEqual(state.pause.input, ref);
  }

  const input = implementation(f, plan);
  const otherPatch = f.artifact("different.diff", "Different patch.\n");
  f.artifact("implementation.json", { ...input, patch: otherPatch });
  rejected(f.validate("implementation.json"), /evidence-1\.json.*patch digest/i);
  f.artifact("implementation.json", input);
  assert.match(success(f.validate("implementation.json")), /Next step: review/);
  const state = readJson(f.handoff);
  assert.equal(state.nextStep, "review");
  assert.deepEqual(state.accepted.implement.patch, input.patch);
  assert.equal(state.pause, undefined);
  assert.equal(existsSync(join(f.repo, "handoff-command-ran")), false, "command is data, never run");
});

function acceptImplementation(f, plan) {
  const input = implementation(f, plan);
  const record = f.artifact(`implementation-${input.round}.json`, input);
  assert.match(success(f.validate(record.path)), /Next step: review/);
  return { input, record };
}

function reviewInput(f, { input, record }, verdict = "approved") {
  return f.submission("review", {
    session: {
      id: `reviewer-${input.round}`, provenance: "operator",
      capabilities: ["read-handoff", "separate-session", "read-only-review"],
      assets: { reviewer: f.pins.reviewer.entrypoint.sha256 },
    },
    mode: "manual", patchSha256: input.patch.sha256, implementationSha256: record.sha256, verdict,
    findings: f.artifact(`findings-${input.round}.md`, "Synthetic review findings.\n"),
  });
}

test("only a separate, evidenced session can complete review for the accepted patch", (t) => {
  const f = fixture(t);
  const verified = acceptImplementation(f, acceptPlan(f));
  const review = reviewInput(f, verified);
  const original = readFileSync(f.handoff);
  for (const [input, message] of [
    [{ ...review, patchSha256: "0".repeat(64) }, /review\.json.*patch digest/i],
    [{ ...review, implementationSha256: "0".repeat(64) }, /review\.json.*implementation digest/i],
    [{ ...review, session: { ...review.session, id: verified.input.session.id } }, /distinct.*session/i],
    [{ ...review, session: { ...review.session, provenance: undefined } }, /provenance/i],
    [{ ...review, mode: "native" }, /mode/i],
  ]) {
    f.artifact("review.json", input);
    rejected(f.validate("review.json"), message);
    assert.deepEqual(readFileSync(f.handoff), original);
  }
  const log = join(f.runDir, "check-1.txt");
  const bytes = readFileSync(log);
  writeFileSync(log, "Different check result");
  f.artifact("review.json", review);
  rejected(f.validate("review.json"), /check-1\.txt.*digest/i);
  assert.deepEqual(readFileSync(f.handoff), original);
  writeFileSync(log, bytes);

  const record = f.artifact("review.json", review);
  assert.match(success(f.validate(record.path)), /Next step: complete/);
  assert.deepEqual(readJson(f.handoff).accepted.review.record, record);
  assert.match(success(f.validate()), /Next step: complete/);
});

test("changes requested invalidates current verification and requires a new patch and review", (t) => {
  const f = fixture(t);
  const plan = acceptPlan(f);
  const first = acceptImplementation(f, plan);
  const review = reviewInput(f, first, "changes-requested");
  const changes = f.artifact("changes.json", review);
  assert.match(success(f.validate(changes.path)), /Next step: implement/);
  const state = readJson(f.handoff);
  assert.equal(state.round, 2);
  assert.deepEqual(Object.keys(state.accepted), ["plan"]);
  assert.deepEqual(state.lastChangesRequested.review, changes);

  rejected(f.validate(first.record.path), /expected round 2/i);
  const second = implementation(f, plan);
  f.artifact("revised.json", { ...second, verification: first.input.verification });
  rejected(f.validate("revised.json"), /evidence-1\.json.*round/i);
  f.artifact("revised.json", second);
  for (const ref of [changes, first.record, first.input.patch, review.findings]) {
    const path = join(f.runDir, ref.path);
    const bytes = readFileSync(path);
    writeFileSync(path, "Altered predecessor artifact.\n");
    try {
      const before = readFileSync(f.handoff);
      const result = f.validate("revised.json");
      rejected(result, /digest mismatch/i);
      assert.ok(result.stderr.includes(ref.path), result.stderr);
      assert.deepEqual(readFileSync(f.handoff), before);
    } finally {
      writeFileSync(path, bytes);
    }
  }
  const crossed = f.artifact("crossed.json", { ...review, implementationSha256: "0".repeat(64) });
  json(f.handoff, { ...state, lastChangesRequested: { ...state.lastChangesRequested, review: crossed } });
  rejected(f.validate(), /crossed\.json.*implementation digest/i);
  json(f.handoff, state);
  assert.match(success(f.validate("revised.json")), /Next step: review/);
  rejected(f.validate(changes.path), /expected round 2/i);
  const fresh = reviewInput(f, { input: second, record: f.artifact("revised.json", second) });
  const verified = readFileSync(f.handoff);
  for (const id of [first.input.session.id.toUpperCase(), review.session.id]) {
    f.artifact("fresh-review.json", { ...fresh, session: { ...fresh.session, id } });
    rejected(f.validate("fresh-review.json"), /(?:distinct|fresh) reviewer session/i);
    assert.deepEqual(readFileSync(f.handoff), verified);
  }
  f.artifact("fresh-review.json", fresh);
  assert.match(success(f.validate("fresh-review.json")), /Next step: complete/);
});

test("a changed patch invalidates completion until a replacement is verified and independently reviewed", (t) => {
  const f = fixture(t);
  const plan = acceptPlan(f);
  const first = acceptImplementation(f, plan);
  const review = reviewInput(f, first);
  f.artifact("review.json", review);
  success(f.validate("review.json"));
  const completed = readFileSync(f.handoff);

  writeFileSync(join(f.runDir, first.input.patch.path), "New patch contents.\n");
  rejected(f.validate(), /patch-1\.diff.*digest/i);
  assert.deepEqual(readFileSync(f.handoff), completed);
  const second = implementation(f, plan, { round: 2 });
  const record = f.artifact("revised.json", second);
  assert.match(success(f.validate(record.path)), /Next step: review/);
  assert.equal(readJson(f.handoff).accepted.review, undefined);
  rejected(f.validate("review.json"), /expected round 2/i);
  const newReview = reviewInput(f, { input: second, record });
  f.artifact("new-review.json", { ...newReview, session: { ...newReview.session, id: first.input.session.id } });
  rejected(f.validate("new-review.json"), /distinct reviewer session/i);
  f.artifact("new-review.json", newReview);
  assert.match(success(f.validate("new-review.json")), /Next step: complete/);
});

test("blocked changed replacements retain history but cannot report review or completion as current", (t) => {
  for (const complete of [false, true]) {
    const f = fixture(t);
    const plan = acceptPlan(f);
    const first = acceptImplementation(f, plan);
    f.artifact("review.json", reviewInput(f, first));
    if (complete) success(f.validate("review.json"));
    const initial = readFileSync(f.handoff);
    const originalPatch = readFileSync(join(f.runDir, first.input.patch.path), "utf8");

    const unchanged = implementation(f, plan, { diff: originalPatch, round: 2, result: "failed" });
    f.artifact("replacement.json", unchanged);
    rejected(f.validate("replacement.json"), /different patch digest/i);
    assert.deepEqual(readFileSync(f.handoff), initial);

    const malformed = { ...implementation(f, plan, { round: 2 }), verification: first.input.verification };
    f.artifact("replacement.json", malformed);
    rejected(f.validate("replacement.json"), /evidence-1\.json.*round/i);
    assert.deepEqual(readFileSync(f.handoff), initial);

    for (const [options, lacksCapability, message] of [
      [{ checks: false }, false, /Paused at implement: required check "tests" is missing/i],
      [{ result: "failed" }, false, /Paused at implement: required check "tests" failed/i],
      [{}, true, /Paused at implement: missing required capability: run-checks/i],
    ]) {
      const input = implementation(f, plan, { round: 2, ...options });
      if (lacksCapability) input.session.capabilities = ["read-repository", "edit-in-scope"];
      f.artifact("replacement.json", input);
      rejected(f.validate("replacement.json"), message);
      const state = readJson(f.handoff);
      assert.deepEqual(state.accepted, JSON.parse(initial).accepted);
      assert.equal(state.nextStep, "implement");
      assert.equal(state.round, 1);
      const preflight = f.validate();
      rejected(preflight, /Paused at implement/i);
      assert.doesNotMatch(preflight.stdout, /Next step: (?:review|complete)/i);
      rejected(f.validate("review.json"), /unexpected review.*implement/i);
    }
    const corrected = f.artifact("corrected.json", implementation(f, plan, { round: 2 }));
    assert.match(success(f.validate(corrected.path)), /Next step: review/);
    assert.equal(readJson(f.handoff).accepted.review, undefined);
    assert.equal(readJson(f.handoff).pause, undefined);
  }
});

test("blocked assets and capabilities are recorded without accepting a step", (t) => {
  const f = fixture(t);
  success(f.start());
  const input = planInput(f);
  const state = () => readJson(f.handoff);
  f.artifact("approval.json", input);

  const asset = join(f.assets, "planning.md");
  const bytes = readFileSync(asset);
  rmSync(asset);
  rejected(f.validate(), /Paused at plan: required planning asset.*planning\.md.*missing/i);
  writeFileSync(join(f.cwd, "external-asset.md"), bytes);
  symlinkSync(join(f.cwd, "external-asset.md"), asset);
  rejected(f.validate("approval.json"), /Paused at plan: required planning asset.*symlink/i);
  rmSync(asset);
  writeFileSync(asset, bytes);

  f.artifact("approval.json", { ...input, session: { ...input.session, capabilities: ["read-repository"] } });
  rejected(f.validate("approval.json"), /Paused at plan: missing required capability: write-plan/i);
  f.artifact("approval.json", { ...input, session: { ...input.session, assets: {} } });
  rejected(f.validate("approval.json"), /Paused at plan: session did not attest the pinned planning asset/i);
  const pause = f.artifact("pause.json", f.submission("pause", { at: "plan", reason: "The Task Owner is unavailable." }));
  rejected(f.validate(pause.path), /Paused at plan: .*Task Owner is unavailable/i);
  assert.equal(state().nextStep, "plan");
  assert.deepEqual(state().accepted, {});
  assert.deepEqual(state().pause.input, pause);
  assert.match(success(f.validate()), /Recorded pause at plan/);

  const inventory = readFileSync(f.inventory);
  writeFileSync(f.inventory, Buffer.concat([inventory, Buffer.from("\n")]));
  rejected(f.validate(), /inventory digest mismatch/i);
  writeFileSync(f.inventory, inventory);
  f.artifact("approval.json", input);
  assert.match(success(f.validate("approval.json")), /Next step: implement/);
  assert.equal(state().pause, undefined);
});
