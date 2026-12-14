import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Format 2 runs through the std CLI: the built plugin by default, or the source with STD_TEST_SOURCE=1.

const root = fileURLToPath(new URL("../../../", import.meta.url));
const entry = fileURLToPath(new URL(process.env.STD_TEST_SOURCE === "1"
  ? "../src/cli.ts" : "../../../plugin/dist/std.mjs", import.meta.url));
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const json = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
export const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

export function success(result) {
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

export function rejected(result, message) {
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, message);
}

function gitWith(cwd, env, ...args) {
  return success(spawnSync("git", ["--no-pager", "-c", `core.hooksPath=${devNull}`, ...args], {
    cwd, encoding: "utf8", env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull, ...env },
  }));
}
const git = (cwd, ...args) => gitWith(cwd, {}, ...args);

export const target = "app/api/orders.py";
export const requiredChecks = [{ id: "unit", command: "echo must-not-run > handoff-command-ran" }, { id: "lint", command: "npm run lint" }];
export const capabilities = {
  plan: ["read-repository", "write-plan"],
  patch: ["read-repository", "edit-in-scope"],
  review: ["read-handoff", "separate-session", "read-only-review"],
  "pull-request": ["read-repository", "commit", "push-branch", "open-pull-request"],
};
const slots = { plan: ["planning"], patch: ["tdd", "verification"], review: ["reviewer"], "pull-request": [] };

const agent = (id, provider, produces, extra = {}) => ({
  id, label: id, type: "agent", agent: { provider, assets: produces === "review" ? ["review"] : slots[produces], output: id, produces }, ...extra,
});
/** The plan, implement, review template: an approved plan, checks on the patch, and an independent review that can send it back. */
export const planImplementReview = (maxRounds = 3) => ({
  steps: [
    agent("plan", "copilot-cli", "plan"),
    { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
    agent("implement", "claude-code", "patch", { inputs: ["plan"] }),
    { id: "checks", label: "Run checks", type: "check", inputs: ["implement"] },
    agent("review", "codex", "review", { inputs: ["implement"], independent_of: "implement" }),
  ],
  edges: [
    { from: "plan", to: "approve-plan" },
    { from: "approve-plan", to: "implement", when: "approved" },
    { from: "implement", to: "checks" },
    { from: "checks", to: "review", when: "passed" },
    { from: "review", to: "implement", when: "changes_requested", max_rounds: maxRounds },
  ],
});
/** The plan, implement, review template, then a step that opens a pull request for the approved patch. */
export const planImplementReviewPullRequest = () => {
  const graph = planImplementReview();
  graph.steps.push(agent("open-pr", "claude-code", "pull-request", { inputs: ["implement"] }));
  graph.edges.push({ from: "review", to: "open-pr", when: "approved" });
  return graph;
};
/** Standards files that give the example corpus's acme-api project a Git flow workflow, protected branches out of order. */
export const gitFlow = {
  "projects/acme-api.yaml": `${readFileSync(join(root, "fixtures/corpus-acme/projects/acme-api.yaml"), "utf8")}git:
  base_branch: develop
  protected_branches: ["main", "develop", "release/*", "hotfix/**"]
`,
};
/** gitFlow plus a second project, other-api, enrolled for other checkouts and declaring no Git workflow. */
export const gitFlowAndOther = {
  ...gitFlow,
  "projects/other-api.yaml": readFileSync(join(root, "fixtures/corpus-acme/projects/acme-api.yaml"), "utf8")
    .replace('roots: ["**/corpus-acme-repo"]', 'roots: ["**/other-api-repo"]'),
};
/** The Git workflow bundle.json pins for gitFlow: the snapshot's, whose protected branches are sorted. */
export const gitFlowPinned = { baseBranch: "develop", protectedBranches: ["develop", "hotfix/**", "main", "release/*"] };

/** The parallel compare template: two providers implement the approved plan and a compare step joins them. */
export const parallelCompare = () => ({
  steps: [
    agent("plan", "copilot-cli", "plan"),
    { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
    agent("implement-claude", "claude-code", "patch", { inputs: ["plan"] }),
    agent("implement-codex", "codex", "patch", { inputs: ["plan"] }),
    agent("compare", "claude-code", "patch", { inputs: ["plan", "implement-claude", "implement-codex"] }),
    { id: "checks", label: "Run checks", type: "check", inputs: ["compare"] },
    { id: "review", label: "Review", type: "gate", inputs: ["compare"] },
  ],
  edges: [
    { from: "plan", to: "approve-plan" },
    { from: "approve-plan", to: "implement-claude", when: "approved" },
    { from: "approve-plan", to: "implement-codex", when: "approved" },
    { from: "implement-claude", to: "compare" },
    { from: "implement-codex", to: "compare" },
    { from: "compare", to: "checks" },
    { from: "checks", to: "review", when: "passed" },
  ],
});

/**
 * A fresh repository, snapshot and reviewed assets; prepares a bundle from a format 2 graph, or a format 1 bundle without one.
 * A format 2 graph is configured with the target paths given, by default the one target. standards adds files, by path, to
 * a copy of the example corpus the snapshot is built from. refFormat sets the repository's ref storage, such as reftable.
 */
export function fixture(t, graph, { paths = [target], standards = {}, refFormat } = {}) {
  const cwd = join(root, "node_modules", `.std-v2-handoff-${randomUUID()}`);
  const repo = join(cwd, "corpus-acme-repo");
  const bundle = join(cwd, "bundle");
  const runDir = join(cwd, "run");
  const assets = join(cwd, "assets");
  const inventory = join(cwd, "reviewed.json");
  const handoff = join(runDir, "handoff.json");
  mkdirSync(cwd);
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync(join(root, "fixtures/corpus-acme-repo"), repo, { recursive: true });
  git(repo, "init", "-q", "--template=", ...(refFormat ? [`--ref-format=${refFormat}`] : []));
  git(repo, "add", ".");
  git(repo, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture base");
  const baseRevision = git(repo, "rev-parse", "HEAD").trim();
  mkdirSync(assets);
  const pins = Object.fromEntries(["planning", "tdd", "verification", "reviewer"].map((slot) => {
    const text = `Synthetic ${slot} instructions.\n`;
    writeFileSync(join(assets, `${slot}.md`), text);
    return [slot, { source: "reviewed offline fixture", mode: "manual", entrypoint: { path: `${slot}.md`, sha256: sha256(text) }, companions: [] }];
  }));
  json(inventory, { format: 1, assets: pins });

  /** Runs std from `dir`, by default the repository. */
  const runIn = (dir, ...args) => {
    const result = spawnSync(process.execPath, [entry, ...args], {
      cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH, STD_HOME: join(cwd, "std-home") },
    });
    assert.ifError(result.error);
    return result;
  };
  const run = (...args) => runIn(repo, ...args);
  const corpus = join(cwd, "standards");
  cpSync(join(root, "fixtures/corpus-acme"), corpus, { recursive: true });
  for (const [path, text] of Object.entries(standards)) {
    mkdirSync(dirname(join(corpus, path)), { recursive: true });
    writeFileSync(join(corpus, path), text);
  }
  success(run("build", corpus));
  if (graph) {
    const config = join(cwd, "config.json");
    json(config, {
      format: 2, workflow: { key: "workflow:feature", version: 1, digest: "0123456789ab" }, name: "Feature",
      assignment: { role: "coder", task: "add paging", paths }, ...graph,
    });
    success(run("workflow", "prepare", "--dest", bundle, "--config", config, "--inventory", inventory));
  } else {
    success(run("workflow", "prepare", "--dest", bundle, "--role", "coder", "--task", "add a test", "--inventory", inventory, target));
  }
  const flags = ["--bundle", bundle, "--run", runDir, "--inventory", inventory];

  function artifact(path, value) {
    const file = join(runDir, path);
    if (typeof value === "string") writeFileSync(file, value);
    else json(file, value);
    return { path, sha256: sha256(readFileSync(file)) };
  }
  let count = 0;
  /** Writes a submission that copies the run identity from handoff.json and validates it. */
  function submit(fields, overrides = {}) {
    const { format, runId, bundleSha256, runbookRevision, round } = readJson(handoff);
    const ref = artifact(`submission-${++count}.json`, { format, runId, bundleSha256, runbookRevision, round, ...fields, ...overrides });
    return validate(ref.path);
  }
  const validate = (input) => run("workflow", "validate", ...flags, "--assets", assets, ...(input ? ["--input", input] : []));
  const state = () => readJson(handoff);
  const session = (id, provider, kind) => ({
    id, provenance: "client", provider, capabilities: capabilities[kind],
    assets: Object.fromEntries(slots[kind].map((slot) => [slot, pins[slot].entrypoint.sha256])),
  });
  /** A diff from the base revision that gives a repository file new contents. */
  const diff = (text, path = target) => {
    const file = join(repo, path);
    const original = readFileSync(file);
    try {
      writeFileSync(file, text);
      return git(repo, "diff", "--binary", baseRevision, "--", path);
    } finally {
      writeFileSync(file, original);
    }
  };

  const plan = (provider = "copilot-cli") => submit({
    step: "plan", kind: "plan", session: session("planner", provider, "plan"),
    plan: artifact("plan.json", { baseRevision, body: "Add paging.", requiredChecks }),
  });
  const gate = (step, inputs, decision = "approved") => submit({
    step, kind: "gate", approval: { by: "Task owner", decision, inputs },
  });
  const approvePlan = () => gate("approve-plan", { plan: state().accepted.plan.artifact.sha256 });
  /** A patch for the step; a replacement for an accepted step names the next round. */
  const patch = (step, id, provider, overrides = {}) => submit({
    step, kind: "patch", session: session(id, provider, "patch"), baseRevision,
    planSha256: state().accepted.plan.artifact.sha256,
    patch: artifact(`${step}-${count}.diff`, diff(`# ${step}, round ${state().round}, ${count}.\n`)),
  }, overrides);
  function checks(from, results = [["unit", "passed"], ["lint", "passed"]]) {
    const { runId, round, accepted } = state();
    const verification = artifact(`verification-${count}.json`, {
      format: 1, runId, round, patchSha256: accepted[from].artifact.sha256,
      checks: results.map(([id, result]) => ({
        id, command: requiredChecks.find((check) => check.id === id).command, result,
        ...(result === "not-run" ? {} : { log: artifact(`${id}-${count}.log`, `${id} ${result}\n`) }),
      })),
    });
    return submit({ step: "checks", kind: "check", verification });
  }
  /**
   * Writes a commit to the repository's objects without moving HEAD or touching the work tree: the base tree with each
   * diff applied in turn, whose parents are the base revision unless given.
   */
  const commit = (diffs, parents = [baseRevision]) => {
    const env = { GIT_INDEX_FILE: join(cwd, `index-${randomUUID()}`) };
    gitWith(repo, env, "read-tree", baseRevision);
    for (const bytes of diffs) {
      const file = join(cwd, `${randomUUID()}.diff`);
      writeFileSync(file, bytes);
      gitWith(repo, env, "apply", "--cached", "--", file);
    }
    const tree = gitWith(repo, env, "write-tree").trim();
    return gitWith(repo, env, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit-tree", tree,
      ...parents.flatMap((parent) => ["-p", parent]), "-m", "Open the pull request").trim();
  };
  /** A pull request for the accepted patch: by default a new branch whose head is the base with that patch applied. */
  const pullRequest = (overrides = {}) => {
    const accepted = state().accepted.implement.artifact;
    return submit({
      step: "open-pr", kind: "pull-request", session: session("opener-1", "claude-code", "pull-request"), baseRevision,
      patchSha256: accepted.sha256, branch: "std/add-paging", headRevision: commit([readFileSync(join(runDir, accepted.path))]),
      url: "https://git.example.invalid/acme/api/pull/7", description: artifact(`description-${count}.md`, "## Summary\n\nAdd paging.\n"),
    }, overrides);
  };
  const review = (id, verdict) => submit({
    step: "review", kind: "review", session: session(id, "codex", "review"), mode: "manual",
    patchSha256: state().accepted.implement.artifact.sha256, findings: artifact(`findings-${count}.md`, "Findings.\n"), verdict,
  });
  return { cwd, repo, bundle, runDir, handoff, baseRevision, pins, run, artifact, submit, validate, state, session, diff, plan, gate,
    approvePlan, patch, checks, review, commit, pullRequest, git: (...args) => git(repo, ...args),
    start: (dir = repo) => runIn(dir, "workflow", "start", ...flags) };
}
