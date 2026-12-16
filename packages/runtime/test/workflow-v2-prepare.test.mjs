import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { findRepository } from "../src/repository.ts";
import { gitFlow, gitFlowPinned } from "../test-support/workflow-v2-cli-fixture.mjs";
import { manifestV2 } from "../src/workflow-records-v2.ts";
import { renderGraphRunbook } from "../src/workflow-runbook-v2.ts";
import { stageBundle } from "../src/workflow-stage.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const entry = fileURLToPath(new URL(process.env.STD_TEST_SOURCE === "1"
  ? "../src/cli.ts" : "../../../plugin/dist/std.mjs", import.meta.url));

/** The Skill and Template the step tests use, as a standards directory holds them. */
const workspaceItems = {
  "skills/create-pr/SKILL.md": "---\nname: Create a pull request\ndescription: Use when a step opens the pull request.\n---\n\n" +
    "Create the branch from the approved base.\n",
  "templates/pr-description.md": "---\nname: Pull request description\ndescription: The description a pull request opens with.\n---\n\n" +
    "## Summary\n\n## Why\n",
};

function workspace(t, extra = {}) {
  const cwd = join(root, "node_modules", `.std-workflow-v2-fixture-${randomUUID()}`);
  const home = join(cwd, "std-home");
  const standards = join(cwd, "standards");
  const repo = join(cwd, "corpus-acme-repo");
  mkdirSync(cwd);
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync(join(root, "fixtures/corpus-acme"), standards, { recursive: true });
  for (const [path, text] of Object.entries(extra)) {
    mkdirSync(dirname(join(standards, path)), { recursive: true });
    writeFileSync(join(standards, path), text);
  }
  cpSync(join(root, "fixtures/corpus-acme-repo"), repo, { recursive: true });
  // The smallest Git directory Git accepts, so std workflow start can ask it for the branch HEAD points to.
  mkdirSync(join(repo, ".git/objects"), { recursive: true });
  mkdirSync(join(repo, ".git/refs"));
  writeFileSync(join(repo, ".git/HEAD"), "ref: refs/heads/main\n");
  const run = (args, directory = repo) => {
    const result = spawnSync(process.execPath, [entry, ...args], {
      cwd: directory, encoding: "utf8", env: { PATH: process.env.PATH, STD_HOME: home },
    });
    assert.ifError(result.error);
    return result;
  };
  const status = run(["build", standards], cwd);
  assert.equal(status.status, 0, status.stderr);
  return { cwd, home, repo, run };
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function filesIn(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
}

const task = "implement cursor paging in app/api/orders.py, add tests";

/** The plan, implement, review template with an approval gate and checks, as the console downloads it. */
function config(edit = (steps) => steps) {
  return {
    format: 2,
    workflow: { key: "workflow:feature", version: 4, digest: "0123456789ab" },
    name: "Feature with review",
    assignment: { role: "coder", task, paths: ["app/api/orders.py"] },
    steps: edit([
      { id: "plan", label: "Plan", type: "agent",
        agent: { provider: "copilot-cli", model: "claude-sonnet-5.5", assets: ["planning"], output: "plan", produces: "plan" } },
      { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
      { id: "implement", label: "Implement", type: "agent", inputs: ["plan"],
        agent: { provider: "claude-code", model: "sonnet", effort: "high", profile: "coder", assets: ["tdd", "verification"],
          output: "patch", produces: "patch" } },
      { id: "checks", label: "Run checks", type: "check", inputs: ["patch"] },
      { id: "review", label: "Review", type: "agent", inputs: ["patch"], independent_of: "implement",
        agent: { provider: "codex", assets: ["review"], output: "review", produces: "review" } },
    ]),
    edges: [
      { from: "plan", to: "approve-plan" },
      { from: "approve-plan", to: "implement", when: "approved" },
      { from: "implement", to: "checks" },
      { from: "checks", to: "review", when: "passed" },
      { from: "review", to: "implement", when: "changes_requested", max_rounds: 3 },
    ],
  };
}

function prepare({ cwd, run }, name, value) {
  const file = join(cwd, `${name}.json`);
  writeFileSync(file, JSON.stringify(value));
  const dest = join(cwd, name);
  return { dest, result: run(["workflow", "prepare", "--dest", dest, "--config", file]) };
}

test("prepare writes a format 2 bundle", (t) => {
  const space = workspace(t);
  const value = config();
  const { dest, result } = prepare(space, "bundle", value);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  const stepFiles = ["plan", "implement", "review"].flatMap((id) => [`steps/${id}/BRIEF.md`, `steps/${id}/REFERENCES.md`]);
  assert.deepEqual(filesIn(dest),
    ["BRIEF.md", "REFERENCES.md", "RUNBOOK.md", "asset-inventory.json", "bundle.json", ...stepFiles.toSorted(), "workflow-config.json"]);

  const brief = readFileSync(join(dest, "BRIEF.md"));
  assert.deepEqual(brief, readFileSync(join(root, "fixtures/briefs/coder-orders.txt")));
  const reviewed = readFileSync(join(root, "docs/portable-workflow-assets.json"));
  assert.deepEqual(readFileSync(join(dest, "asset-inventory.json")), reviewed);
  const staged = readFileSync(join(dest, "workflow-config.json"));
  assert.deepEqual(JSON.parse(staged), value);
  const runbook = readFileSync(join(dest, "RUNBOOK.md"));

  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  assert.deepEqual(manifestV2.parse(manifest), manifest);
  assert.deepEqual(manifest, {
    format: 2,
    workflow: value.workflow,
    assignment: { project: "acme-api", role: "coder", task, paths: ["app/api/orders.py"] },
    snapshot: { org: "local", version: 1, format: 2, sha256: sha256(readFileSync(join(space.home, "snapshots/1.json"))) },
    runbook: { revision: 6, path: "RUNBOOK.md", sha256: sha256(runbook) },
    brief: { path: "BRIEF.md", sha256: sha256(brief) },
    inventory: { path: "asset-inventory.json", sha256: sha256(reviewed) },
    artifacts: [
      { path: "REFERENCES.md", sha256: sha256(readFileSync(join(dest, "REFERENCES.md"))) },
      { path: "workflow-config.json", sha256: sha256(staged) },
      ...stepFiles.map((path) => ({ path, sha256: sha256(readFileSync(join(dest, path))) })),
    ],
    steps: Object.fromEntries(["plan", "implement", "review"].map((id) => [id, {
      role: "coder",
      brief: { path: `steps/${id}/BRIEF.md`, sha256: sha256(readFileSync(join(dest, `steps/${id}/BRIEF.md`))) },
      references: { path: `steps/${id}/REFERENCES.md`, sha256: sha256(readFileSync(join(dest, `steps/${id}/REFERENCES.md`))) },
      skills: {},
      templates: {},
    }])),
    source: { kind: "local" },
  });

  const text = runbook.toString();
  assert.match(text, /^# Muster workflow runbook — revision 6\n/u);
  assert.match(text, /At the start of\nevery agent step, read that step's Brief, steps\/<step-id>\/BRIEF\.md/u);
  assert.match(text, /Never run std workflow pull\nduring a run/u);
  assert.match(text, /### 3\. Implement \(implement\)\n\n- Type: agent step that produces a patch\n- Brief: steps\/implement\/BRIEF\.md and the REFERENCES\.md beside it, for Role "coder"\n/u);
  assert.doesNotMatch(text, /- Brief: steps\/(approve-plan|checks)\//u);
  assert.match(text, /### 1\. Plan \(plan\)\n[\s\S]*### 2\. Approve plan \(approve-plan\)\n[\s\S]*### 3\. Implement \(implement\)\n[\s\S]*### 4\. Run checks \(checks\)\n[\s\S]*### 5\. Review \(review\)\n/u);
  assert.match(text, /When changes requested: back to "implement", at most 3 rounds\n  - When approved: none; accepting this step can complete the run\.\n$/u);
  assert.match(text, /### 4\. Run checks \(checks\)\n[\s\S]*- Next:\n  - When passed: "review"\n  - When failed: none; the run pauses here for a human\.\n/u);
  assert.match(text, /Provider: GitHub Copilot CLI \("copilot-cli"\), model "claude-sonnet-5\.5", effort not set/u);
  assert.match(text, /Agent Profile: "coder"/u);
  assert.match(text, /Assets: "tdd", "verification"/u);
  assert.match(text, /Assets: "reviewer"/u);
  assert.match(text, /Independent of: "implement"/u);
  for (const command of ["start", "validate"]) assert.match(text, new RegExp(`std workflow ${command} --bundle "\\$bundle"`, "u"));
});

test("new bundles use runbook revision 6", (t) => {
  const space = workspace(t);
  const scoped = prepare(space, "scoped", config());
  const value = config();
  value.assignment.paths = [];
  const open = prepare(space, "open", value);
  for (const { result } of [scoped, open]) assert.equal(result.status, 0, result.stderr);
  for (const { dest } of [scoped, open]) {
    assert.equal(JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8")).runbook.revision, 6);
    const text = readFileSync(join(dest, "RUNBOOK.md"), "utf8");
    assert.match(text, /^# Muster workflow runbook — revision 6\n/u);
    assert.match(text, /\n\nBefore a step's work, read its Skills and its Agent Profile's Skills; write\nthe step's output in the format of its Templates and its Agent Profile's\.\n\n/u);
    assert.match(text, /The assignment Role does not change\nbetween steps; an Agent Profile chooses its step's Brief and brings the\nSkills and Templates it links\.\n/u);
    assert.doesNotMatch(text, /- (Skills|Templates|Agent Profile Skills|Agent Profile Templates):/u);
    assert.match(text, /\n {4}std pull --bundle "\$bundle" --role "\$role" --path "\$file"\n {4}std pull --bundle "\$bundle" --id "\$id"\n/u);
    assert.match(text, /\n {4}std pull --bundle "\$bundle" --role "\$role" --task "\$task"\n/u);
    assert.match(text, /Before editing a file, run the first command with the Role your step's Brief\nwas composed for and that file/u);
    assert.match(text, /“pull \{id\}” with the\nsecond and “pull \{role, task\}” with the third/u);
    assert.doesNotMatch(text, /means the staged REFERENCES\.md/u);
    const flags = ["--bundle", dest, "--run", join(space.cwd, `run-${randomUUID()}`), "--inventory", join(dest, "asset-inventory.json")];
    assert.equal(space.run(["workflow", "start", ...flags]).stdout, "Next step: plan (brief: steps/plan/BRIEF.md)\n");
  }
  const scopedText = readFileSync(join(scoped.dest, "RUNBOOK.md"), "utf8");
  assert.doesNotMatch(scopedText, /lists no target paths/u);
  assert.match(scopedText, /The patch may change\n  only the assignment's target paths\./u);
  const openText = readFileSync(join(open.dest, "RUNBOOK.md"), "utf8");
  assert.match(openText, /\n\nThis assignment lists no target paths\. The plan step lists, in the plan body,\nevery file it intends to change\. A patch may change any file in the\nrepository, never a file outside it or under \.git\. The review step checks the\npatch against the plan's list\.\n\n/u);
  assert.match(openText, /The patch may change\n  any file in the repository, never a file outside it or under \.git\./u);
  assert.doesNotMatch(openText, /only the assignment's target paths/u);
});

/** config() with a final step that opens a pull request with the Skill and the Template. */
function withPullRequest() {
  const value = config((steps) => [...steps, { id: "open-pr", label: "Open pull request", type: "agent", inputs: ["patch"],
    agent: { provider: "claude-code", skills: ["create-pr"], templates: ["pr-description"], output: "pull-request", produces: "pull-request" } }]);
  value.edges.push({ from: "review", to: "open-pr", when: "approved" });
  return value;
}

test("runbook revisions 1 to 5 are frozen", () => {
  const value = config();
  const open = config();
  open.assignment.paths = [];
  // The digests of the runbooks these revisions rendered before the next one; only revision 3 depends on the target paths.
  for (const each of [value, open]) {
    assert.equal(sha256(renderGraphRunbook(each, 1)), "5b6917d688243ae9b7ef669542ef26e7391705aa291f9ce81067c510a886095c");
    assert.equal(sha256(renderGraphRunbook(each, 2)), "7780b792bd236457e111357124796b3cbed311d1746f9c8c3d25f07f72a43ac8");
  }
  assert.equal(sha256(renderGraphRunbook(value, 3)), "15a8f1634e5f003473e95aabc48c68b92e0c9aaf1d41a3c10cc3b70a44b9be94");
  assert.equal(sha256(renderGraphRunbook(open, 3)), "939e32a962884f14fa4133d278e80424d981bec63cedac368d9fddfd639ac04d");
  // Revision 4 shipped publicly; these are the digests it rendered before revision 5.
  assert.equal(sha256(renderGraphRunbook(value, 4)), "5c3d50eda5d20ca250cfd4c0066d5fcfef7e5fd17672411bdafc29c83991002d");
  assert.equal(sha256(renderGraphRunbook(open, 4)), "3bd1f1b7c78f9c13098b66019cceeae44e983d6c1a3a30fc71724208b16cb8c0");
  assert.equal(sha256(renderGraphRunbook(withPullRequest(), 4)), "690ea593cba9b7e8db3568d1f848d5cf1c3f5e1c268e83712299f69331713995");
  // A Git workflow changes only a revision 5 runbook.
  const git = { baseBranch: "develop", protectedBranches: ["develop", "main"] };
  assert.equal(renderGraphRunbook(withPullRequest(), 4, git), renderGraphRunbook(withPullRequest(), 4));
  // Revision 5 shipped too; these are the digests it rendered before revision 6, which never list an Agent Profile's items.
  const profile = { implement: { skills: ["create-pr"], templates: ["pr-description"] } };
  assert.equal(sha256(renderGraphRunbook(value, 5, undefined, profile)), "74a1e9592d693e68e41428d4717608e77266c34debd5801012f7780016512c00");
  assert.equal(sha256(renderGraphRunbook(open, 5)), "4a99dd08c6f446d10971afad5d61b2606a1dceb3a24c1efca82e31cc295fb5e8");
  assert.equal(sha256(renderGraphRunbook(withPullRequest(), 5)), "fa2f2e3ad2cbd40eefc3c260b437047bdb60819305d4cb9c0639eab32f26d84f");
  assert.equal(sha256(renderGraphRunbook(withPullRequest(), 5, git)), "f9101ee4196d7195149d9a77c9a1b830131497d3fc3be2d3f743adf954151ddf");
  assert.equal(renderGraphRunbook(value), renderGraphRunbook(value, 6));
  // Revision 6 lists them in the step's section.
  assert.match(renderGraphRunbook(value, 6, undefined, profile), /\n- Brief: steps\/implement\/BRIEF\.md and the REFERENCES\.md beside it, for Role "coder"\n- Agent Profile Skills: steps\/implement\/skills\/create-pr\/SKILL\.md\n- Agent Profile Templates: steps\/implement\/templates\/pr-description\.md\n/u);
});

/** Reads bundle.json and checks every step Brief it records is a bundle artifact with that digest. */
function stepBriefs(dest) {
  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  for (const [id, { brief, references }] of Object.entries(manifest.steps)) {
    assert.deepEqual([brief.path, references.path], [`steps/${id}/BRIEF.md`, `steps/${id}/REFERENCES.md`]);
    for (const ref of [brief, references]) {
      assert.equal(sha256(readFileSync(join(dest, ref.path))), ref.sha256);
      assert.ok(manifest.artifacts.some(({ path, sha256: digest }) => path === ref.path && digest === ref.sha256), ref.path);
    }
  }
  return manifest;
}

test("prepare writes a Brief for each agent step", (t) => {
  const space = workspace(t);
  const { dest, result } = prepare(space, "steps", config());
  assert.equal(result.status, 0, result.stderr);
  const manifest = stepBriefs(dest);
  assert.equal(manifest.runbook.revision, 6);
  assert.deepEqual(manifest.source, { kind: "local" });
  assert.deepEqual(Object.keys(manifest.steps), ["plan", "implement", "review"]);
  assert.equal(manifest.steps.implement.role, "coder");
  assert.deepEqual(readFileSync(join(dest, "steps/implement/BRIEF.md")), readFileSync(join(root, "fixtures/briefs/coder-orders.txt")));
});

test("agent steps without a profile use the assignment role", (t) => {
  const space = workspace(t);
  const value = config();
  value.assignment.role = "maintainer";
  const { dest, result } = prepare(space, "roles", value);
  assert.equal(result.status, 0, result.stderr);
  const manifest = stepBriefs(dest);
  assert.equal(manifest.assignment.role, "maintainer");
  assert.deepEqual(Object.fromEntries(Object.entries(manifest.steps).map(([id, { role }]) => [id, role])),
    { plan: "maintainer", implement: "coder", review: "maintainer" });
  assert.deepEqual(readFileSync(join(dest, "steps/plan/BRIEF.md")), readFileSync(join(dest, "BRIEF.md")));
  assert.notDeepEqual(readFileSync(join(dest, "steps/implement/BRIEF.md")), readFileSync(join(dest, "BRIEF.md")));
  for (const id of ["approve-plan", "checks"]) {
    assert.equal(manifest.steps[id], undefined);
    assert.equal(existsSync(join(dest, "steps", id)), false);
  }
});

test("a manifest lists step Briefs and a source from runbook revision 2", (t) => {
  const space = workspace(t);
  const { dest, result } = prepare(space, "revisions", config());
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  const { steps, source, ...bare } = manifest;
  const revision1 = { ...bare, runbook: { ...bare.runbook, revision: 1 } };
  assert.equal(manifestV2.safeParse(revision1).success, true);
  assert.equal(manifestV2.safeParse({ ...revision1, steps }).success, false);
  assert.equal(manifestV2.safeParse({ ...revision1, source }).success, false);
  assert.equal(manifestV2.safeParse({ ...manifest, source: undefined }).success, false);
  assert.equal(manifestV2.safeParse({ ...manifest, steps: undefined }).success, false);
  // Skills and Templates are recorded only from revision 4, on every agent step.
  const briefsOnly = Object.fromEntries(Object.entries(steps).map(([id, { skills, templates, ...step }]) => [id, step]));
  for (const revision of [2, 3]) {
    assert.equal(manifestV2.safeParse({ ...manifest, steps: briefsOnly, runbook: { ...manifest.runbook, revision } }).success, true);
    assert.equal(manifestV2.safeParse({ ...manifest, runbook: { ...manifest.runbook, revision } }).success, false);
  }
  assert.equal(manifestV2.safeParse({ ...manifest, steps: briefsOnly }).success, false);
  assert.equal(manifestV2.safeParse({ ...manifest, runbook: { ...manifest.runbook, revision: 7 } }).success, false);
  // A Git workflow is recorded only from revision 5, as a base branch and protected branches the console allows.
  const git = { baseBranch: "develop", protectedBranches: ["develop", "release/*"] };
  assert.equal(manifestV2.safeParse({ ...manifest, git }).success, true);
  assert.equal(manifestV2.safeParse({ ...manifest, git, runbook: { ...manifest.runbook, revision: 4 } }).success, false);
  for (const invalid of [{ ...git, baseBranch: "release/*" }, { ...git, protectedBranches: [] }, { ...git, baseBranch: "refs/heads/develop" },
    { ...git, protectedBranches: ["a//b"] }, { ...git, extra: true }, { baseBranch: "develop" }]) {
    assert.equal(manifestV2.safeParse({ ...manifest, git: invalid }).success, false, JSON.stringify(invalid));
  }
  const misplaced = { ...steps.plan, brief: steps.implement.brief };
  assert.equal(manifestV2.safeParse({ ...manifest, steps: { ...steps, plan: misplaced } }).success, false);
  const skill = { path: "steps/implement/skills/create-pr/SKILL.md", sha256: sha256("skill") };
  const withSkill = (step, ref) => ({ ...manifest, steps: { ...steps, [step]: { ...steps[step], skills: { "create-pr": ref } } } });
  assert.equal(manifestV2.safeParse(withSkill("implement", skill)).success, true);
  assert.equal(manifestV2.safeParse(withSkill("plan", skill)).success, false);
  assert.equal(manifestV2.safeParse(withSkill("implement", { ...skill, path: "steps/implement/skills/create-pr.md" })).success, false);
  const template = { path: "steps/plan/templates/pr-description.md", sha256: sha256("template") };
  const withTemplate = (ref) => ({ ...manifest, steps: { ...steps, plan: { ...steps.plan, templates: { "pr-description": ref } } } });
  assert.equal(manifestV2.safeParse(withTemplate(template)).success, true);
  assert.equal(manifestV2.safeParse(withTemplate({ ...template, path: "steps/plan/templates/other.md" })).success, false);
});

/** The plan, implement, review template whose implement step uses the Skill and the Template. */
const withWorkspaceItems = () => config((steps) => steps.map((step) => step.id === "implement"
  ? { ...step, agent: { ...step.agent, skills: ["create-pr"], templates: ["pr-description"] } } : step));

test("prepare stages a step's Skills and Templates", (t) => {
  const space = workspace(t, workspaceItems);
  const { dest, result } = prepare(space, "staged", withWorkspaceItems());
  assert.equal(result.status, 0, result.stderr);
  const skillPath = "steps/implement/skills/create-pr/SKILL.md";
  const templatePath = "steps/implement/templates/pr-description.md";
  const skill = readFileSync(join(dest, skillPath), "utf8");
  const template = readFileSync(join(dest, templatePath), "utf8");
  // The front matter names the Skill by its ID, as agent clients expect; the display name stays in the catalog.
  assert.equal(skill, "---\nname: create-pr\ndescription: Use when a step opens the pull request.\n---\n\n" +
    "Create the branch from the approved base.\n");
  assert.equal(template, "## Summary\n\n## Why\n");

  const manifest = stepBriefs(dest);
  assert.equal(manifest.snapshot.format, 4);
  assert.deepEqual(manifest.steps.implement.skills, { "create-pr": { path: skillPath, sha256: sha256(skill) } });
  assert.deepEqual(manifest.steps.implement.templates, { "pr-description": { path: templatePath, sha256: sha256(template) } });
  for (const id of ["plan", "review"]) assert.deepEqual([manifest.steps[id].skills, manifest.steps[id].templates], [{}, {}]);
  for (const ref of [manifest.steps.implement.skills["create-pr"], manifest.steps.implement.templates["pr-description"]]) {
    assert.ok(manifest.artifacts.some((artifact) => artifact.path === ref.path && artifact.sha256 === ref.sha256), ref.path);
  }
  // The Brief is unchanged by the step's Skills and Templates.
  assert.deepEqual(readFileSync(join(dest, "steps/implement/BRIEF.md")), readFileSync(join(root, "fixtures/briefs/coder-orders.txt")));

  const text = readFileSync(join(dest, "RUNBOOK.md"), "utf8");
  assert.match(text, /### 3\. Implement \(implement\)\n\n- Type: agent step that produces a patch\n- Brief: steps\/implement\/BRIEF\.md and the REFERENCES\.md beside it, for Role "coder"\n/u);
  assert.match(text, new RegExp(`\n- Skills: ${skillPath}\n- Templates: ${templatePath}\n`, "u"));
  assert.equal(text.match(/- Skills:/gu).length, 1);
  assert.equal(text.match(/- Templates:/gu).length, 1);
  const flags = ["--bundle", dest, "--run", join(space.cwd, "run"), "--inventory", join(dest, "asset-inventory.json")];
  assert.equal(space.run(["workflow", "start", ...flags]).stdout, "Next step: plan (brief: steps/plan/BRIEF.md)\n");
});

test("prepare refuses a step naming a Skill or Template the standards lack", (t) => {
  const space = workspace(t);
  const { dest, result } = prepare(space, "missing", withWorkspaceItems());
  assert.equal(result.status, 1);
  assert.match(result.stderr, /workflow_unknown_skill at steps\.2\.agent\.skills\.0: Step "implement" uses Skill "create-pr", which is not an approved Skill in the catalog\./u);
  assert.match(result.stderr, /workflow_unknown_template at steps\.2\.agent\.templates\.0: Step "implement" uses Template "pr-description", which is not an approved Template in the catalog\./u);
  assert.equal(existsSync(dest), false);
});

test("a pull-request step's runbook section names its capabilities, its effect on the remote and its submission", (t) => {
  const space = workspace(t, workspaceItems);
  const { dest, result } = prepare(space, "pull-request", withPullRequest());
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  assert.equal(manifest.runbook.revision, 6);
  // The Project declares no Git workflow, so the bundle pins none and the pull request targets the start branch.
  assert.equal(Object.hasOwn(manifest, "git"), false);
  const text = readFileSync(join(dest, "RUNBOOK.md"), "utf8");
  const section = text.slice(text.indexOf("### 6. Open pull request (open-pr)"));
  assert.match(section, /^### 6\. Open pull request \(open-pr\)\n\n- Type: agent step that opens a pull request\n/u);
  assert.match(section, /\n- Skills: steps\/open-pr\/skills\/create-pr\/SKILL\.md\n- Templates: steps\/open-pr\/templates\/pr-description\.md\n/u);
  assert.match(section, /\n- Session capabilities: read-repository, commit, push-branch, open-pull-request\n/u);
  const flat = section.replace(/\s+/gu, " ");
  assert.ok(flat.includes("- Changes the remote: it pushes one new branch and opens one pull request, never pushes to " +
    "the base branch, never force-pushes, never merges. The client's own Git and forge credentials are used (for example gh); " +
    "Muster's MCP Token is never involved."), section);
  for (const field of ['kind "pull-request"', "session", "baseRevision", "patchSha256", "branch", "headRevision", "url", "description"]) {
    assert.ok(flat.includes(field), field);
  }
  assert.ok(flat.includes("branch: the new branch pushed, a short branch name (not @, and not starting with refs/, heads/, " +
    "tags/ or remotes/) that is not main, not master and not the branch the run started from (baseBranch in handoff.json), " +
    "compared without regard to case;"), section);
  assert.ok(flat.includes("headRevision: the pushed commit, a full Git commit ID available locally, one commit whose only " +
    "parent is baseRevision and whose tree is the base tree with the accepted patch applied;"), section);
  assert.ok(flat.includes("url: the https URL of the pull request opened, with no user name, password, query or fragment;"), section);
  assert.ok(flat.includes("Keep the pushed branch, or its commit, in the local repository: later validation re-reads headRevision."), section);
  assert.match(section, /\n- Git workflow: the Project declares none\. Open the pull request against the\n  branch the run started from \(baseBranch in handoff\.json\) with --base and\n  that branch; if baseBranch is null, ask the operator for the base\.\n/u);
  assert.ok(section.includes("\n- Branch checks: they catch mistakes and drift; they do not replace branch\n  protection on the Git host, which the team should configure for the\n  protected branches.\n- Submit: "), section);
  assert.doesNotMatch(text, /Project's base branch|its protected/u);
  assert.doesNotMatch(text, /produces a pull-request/u);
  const flags = ["--bundle", dest, "--run", join(space.cwd, "run"), "--inventory", join(dest, "asset-inventory.json")];
  assert.equal(space.run(["workflow", "start", ...flags]).stdout, "Next step: plan (brief: steps/plan/BRIEF.md)\n");
});

test("prepare pins the Project's Git workflow from the snapshot and the runbook states it", async (t) => {
  const space = workspace(t, { ...workspaceItems, ...gitFlow });
  const snapshotBytes = readFileSync(join(space.home, "snapshots/1.json"));
  assert.equal(JSON.parse(snapshotBytes).format, 5);
  const pinned = gitFlowPinned;
  const { dest, result } = prepare(space, "git-flow", withPullRequest());
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  assert.deepEqual(manifestV2.parse(manifest), manifest);
  // Copied from the snapshot's project, whose protected branches are stored sorted.
  assert.deepEqual(manifest.git, pinned);
  assert.equal(manifest.snapshot.format, 5);
  assert.equal(manifest.runbook.revision, 6);

  const text = readFileSync(join(dest, "RUNBOOK.md"), "utf8");
  assert.equal(sha256(text), manifest.runbook.sha256);
  assert.equal(text, renderGraphRunbook(withPullRequest(), 6, pinned));
  const section = text.slice(text.indexOf("### 6. Open pull request (open-pr)"));
  assert.ok(section.includes("\n- Git workflow: the Project's base branch is \"develop\" and its protected\n" +
    "  branches are \"develop\", \"hotfix/**\", \"main\", \"release/*\". Open the pull\n" +
    "  request against the base branch with --base \"develop\". In a protected\n" +
    "  branch, * matches any characters except / and a ** segment matches any\n  number of whole segments.\n"), section);
  const flat = section.replace(/\s+/gu, " ");
  assert.ok(flat.includes("branch: the new branch pushed, a short branch name (not @, and not starting with refs/, heads/, " +
    "tags/ or remotes/) that is not main, not master, not the branch the run started from (baseBranch in handoff.json) " +
    "and not the Project's base branch, and that matches none of the Project's protected branches, compared without regard to case;"), section);
  assert.ok(flat.includes("headRevision: the pushed commit, a full Git commit ID available locally, one commit whose only " +
    "parent is baseRevision and whose tree is the base tree with the accepted patch applied;"), section);
  assert.ok(section.includes("\n- Branch checks: they catch mistakes and drift; they do not replace branch\n  protection on the Git host, which the team should configure for the\n  protected branches. Start this run from a checkout the project enrolls (by\n  remote or root), so a worktree must match the project's roots or remotes.\n- Submit: "), section);
  assert.equal(text.match(/- Branch checks:/gu).length, 1);
  assert.doesNotMatch(text, /the Project declares none/u);

  // A workflow without a pull-request step pins the Git workflow too, and its runbook has no Git text.
  const plain = prepare(space, "plain", config());
  assert.equal(plain.result.status, 0, plain.result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(plain.dest, "bundle.json"), "utf8")).git, pinned);
  assert.doesNotMatch(readFileSync(join(plain.dest, "RUNBOOK.md"), "utf8"), /Git workflow/u);

  // A pulled bundle pins it from the snapshot it carries.
  const pulled = await stagePulled(space, "pulled-git", snapshotBytes);
  assert.deepEqual(JSON.parse(readFileSync(join(pulled, "bundle.json"), "utf8")).git, pinned);
  const flags = ["--bundle", dest, "--run", join(space.cwd, "run"), "--inventory", join(dest, "asset-inventory.json")];
  assert.equal(space.run(["workflow", "start", ...flags]).stdout, "Next step: plan (brief: steps/plan/BRIEF.md)\n");
});

test("a bundle that carries its snapshot checks it like any other artifact", async (t) => {
  const space = workspace(t);
  const snapshotBytes = readFileSync(join(space.home, "snapshots/1.json"));
  const value = config();
  const repository = await findRepository(space.repo, { directory: true });
  const inventory = join(root, "docs/portable-workflow-assets.json");
  const dest = join(space.cwd, "pulled");
  const source = { kind: "pull", server: "http://127.0.0.1:8789", catalog: sha256("catalog") };
  await stageBundle({
    snapshot: JSON.parse(snapshotBytes), snapshotBytes, config: value, role: value.assignment.role, task: value.assignment.task,
    targets: value.assignment.paths.map((path) => join(repository.root, path)), repositoryRoot: repository.root,
    inventoryBytes: readFileSync(inventory), dest, source, includeSnapshot: true,
  });
  const manifest = stepBriefs(dest);
  assert.deepEqual(manifest.source, source);
  assert.deepEqual(readFileSync(join(dest, "snapshot.json")), snapshotBytes);
  assert.ok(manifest.artifacts.some(({ path, sha256: digest }) => path === "snapshot.json" && digest === manifest.snapshot.sha256));

  const flags = ["--bundle", dest, "--run", join(space.cwd, "run"), "--inventory", inventory];
  const started = space.run(["workflow", "start", ...flags]);
  assert.equal(started.stdout, "Next step: plan (brief: steps/plan/BRIEF.md)\n", started.stderr);
  writeFileSync(join(dest, "snapshot.json"), "{}");
  const assets = join(space.cwd, "assets");
  mkdirSync(assets);
  const changed = space.run(["workflow", "validate", ...flags, "--assets", assets]);
  assert.equal(changed.status, 1);
  assert.equal(changed.stderr, "snapshot.json: digest mismatch; restore or regenerate the artifact.\n");
});

/** Stages a bundle that carries its snapshot, as pull does, from the given snapshot bytes. */
async function stagePulled(space, name, snapshotBytes) {
  const value = config();
  const repository = await findRepository(space.repo, { directory: true });
  const dest = join(space.cwd, name);
  await stageBundle({
    snapshot: JSON.parse(snapshotBytes), snapshotBytes, config: value, role: value.assignment.role, task: value.assignment.task,
    targets: value.assignment.paths.map((path) => join(repository.root, path)), repositoryRoot: repository.root,
    inventoryBytes: readFileSync(join(root, "docs/portable-workflow-assets.json")), dest,
    source: { kind: "pull", server: "http://127.0.0.1:8789", catalog: sha256("catalog") }, includeSnapshot: true,
  });
  return dest;
}

/** Rewrites bundle.json and returns what std workflow start says about the bundle. */
function startEdited(space, dest, change) {
  const file = join(dest, "bundle.json");
  writeFileSync(file, JSON.stringify(change(JSON.parse(readFileSync(file, "utf8")))));
  const inventory = join(root, "docs/portable-workflow-assets.json");
  return space.run(["workflow", "start", "--bundle", dest, "--run", join(space.cwd, `run-${randomUUID()}`), "--inventory", inventory]);
}

test("a bundle carries its snapshot bytes as given", async (t) => {
  const space = workspace(t);
  // Bytes laid out differently from how JSON.stringify writes the parsed snapshot.
  const snapshotBytes = Buffer.from(JSON.stringify(JSON.parse(readFileSync(join(space.home, "snapshots/1.json"))), null, 2));
  const dest = await stagePulled(space, "pretty", snapshotBytes);
  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  assert.deepEqual(readFileSync(join(dest, "snapshot.json")), snapshotBytes);
  assert.equal(manifest.snapshot.sha256, sha256(snapshotBytes));
});

test("only a pulled bundle is staged with its snapshot", async (t) => {
  const space = workspace(t);
  const snapshotBytes = readFileSync(join(space.home, "snapshots/1.json"));
  const value = config();
  const repository = await findRepository(space.repo, { directory: true });
  const dest = join(space.cwd, "local-with-snapshot");
  await assert.rejects(stageBundle({
    snapshot: JSON.parse(snapshotBytes), snapshotBytes, config: value, role: value.assignment.role, task: value.assignment.task,
    targets: value.assignment.paths.map((path) => join(repository.root, path)), repositoryRoot: repository.root,
    inventoryBytes: readFileSync(join(root, "docs/portable-workflow-assets.json")), dest, source: { kind: "local" }, includeSnapshot: true,
  }), { message: "Only a pulled bundle can carry its snapshot." });
  assert.equal(existsSync(dest), false);
});

test("only a pulled bundle carries its snapshot", async (t) => {
  const space = workspace(t);
  const { dest, result } = prepare(space, "local", config());
  assert.equal(result.status, 0, result.stderr);
  const snapshotBytes = readFileSync(join(space.home, "snapshots/1.json"));
  writeFileSync(join(dest, "snapshot.json"), snapshotBytes);
  const local = startEdited(space, dest, (manifest) =>
    ({ ...manifest, artifacts: [...manifest.artifacts, { path: "snapshot.json", sha256: sha256(snapshotBytes) }] }));
  assert.equal(local.status, 1);
  assert.equal(local.stderr, 'bundle.json: unexpected artifact "snapshot.json".\n');

  const pulled = await stagePulled(space, "pulled", snapshotBytes);
  rmSync(join(pulled, "snapshot.json"));
  const bare = startEdited(space, pulled, (manifest) =>
    ({ ...manifest, artifacts: manifest.artifacts.filter(({ path }) => path !== "snapshot.json") }));
  assert.equal(bare.status, 1);
  assert.equal(bare.stderr, "bundle.json: a pulled bundle must carry snapshot.json.\n");
});

test("prepare refuses a workflow with lint errors", (t) => {
  const space = workspace(t);
  const { dest, result } = prepare(space, "unplanned",
    config((steps) => steps.map((step) => step.id === "implement" ? { ...step, inputs: [] } : step)));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /workflow_patch_needs_plan at steps\.2: Step "implement" produces a patch/u);
  assert.equal(existsSync(dest), false);
});

test("prepare prints lint warnings to stderr and still prepares", (t) => {
  const space = workspace(t);
  const value = config();
  value.edges[2] = { ...value.edges[2], max_rounds: 2 };
  const { dest, result } = prepare(space, "warned", value);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr,
    "warning workflow_rounds_on_forward_edge at edges.2.max_rounds: Edge implement → checks does not loop back, so its max_rounds has no effect. " +
    "Remove it or point the edge at an earlier step.\n");
  assert.ok(existsSync(join(dest, "bundle.json")));
});

test("prepare refuses a step asset the reviewed inventory does not pin", (t) => {
  const space = workspace(t);
  const { dest, result } = prepare(space, "unpinned", config((steps) => steps.map((step) => step.id === "plan"
    ? { ...step, agent: { ...step.agent, assets: ["planning", "brainstorming"] } } : step)));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Step "plan" uses asset "brainstorming", which the reviewed inventory does not pin/u);
  assert.equal(existsSync(dest), false);
});

test("the runbook is deterministic", (t) => {
  const space = workspace(t);
  const first = prepare(space, "first", config());
  const second = prepare(space, "second", config());
  assert.equal(first.result.status, 0, first.result.stderr);
  assert.equal(second.result.status, 0, second.result.stderr);
  assert.deepEqual(readFileSync(join(first.dest, "RUNBOOK.md")), readFileSync(join(second.dest, "RUNBOOK.md")));
});
