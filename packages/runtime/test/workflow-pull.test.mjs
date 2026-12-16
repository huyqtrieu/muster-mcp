import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadStandards } from "../../core/src/index.ts";
import { startStubMcp } from "../../server/test-support/mcp-stub.mjs";

// Pull runs through the std CLI: the built plugin by default, or the source with STD_TEST_SOURCE=1.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const entry = fileURLToPath(new URL(process.env.STD_TEST_SOURCE === "1"
  ? "../src/cli.ts" : "../../../plugin/dist/std.mjs", import.meta.url));
const token = `pull-test-token-${randomUUID()}`;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const task = "implement cursor paging in app/api/orders.py, add tests";
const target = "app/api/orders.py";
const inventory = join(root, "docs/portable-workflow-assets.json");
/** What std build also prints for fixtures/corpus-acme. */
const acmeWarning = "warning: rule api/cursor-pagination (keywords): Use a Fixture with a matching task for this keyword-gated must.\n";

function filesIn(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((found) => found.isFile())
    .map((found) => relative(dir, join(found.parentPath, found.name)))
    .sort();
}

const acme = join(root, "fixtures/corpus-acme");
const acmeItems = await loadStandards(filesIn(acme).map((path) => ({ path: path.split("\\").join("/"), text: readFileSync(join(acme, path), "utf8") })));
/** The approved items of fixtures/corpus-acme, as the stub serves them. */
const corpus = () => structuredClone(acmeItems);

/** A format 2 workflow with an approval gate and checks; only implement names an Agent Profile. */
function workflow(id = "feature", edit = (steps) => steps) {
  return {
    kind: "workflow", id, name: "Feature with review",
    steps: edit([
      { id: "plan", label: "Plan", type: "agent", agent: { provider: "copilot-cli", assets: ["planning"], output: "plan", produces: "plan" } },
      { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
      { id: "implement", label: "Implement", type: "agent", inputs: ["plan"],
        agent: { provider: "claude-code", profile: "coder", assets: ["tdd", "verification"], output: "patch", produces: "patch" } },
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

const approved = (item) => ({ key: `${item.kind}:${item.id}`, version: 1, digest: sha256(JSON.stringify(item)).slice(0, 12), item });
/** The catalog marker export_standards reports for the stub's items. */
const catalogOf = (entries) => sha256(entries.map(({ key, version, digest }) => `${key}@${version}:${digest}`).sort().join("\n"));
/** Unrelated approved workflows: pull leaves them out, and with them an export takes two pages. */
const fillers = () => Array.from({ length: 50 }, (_, n) => approved(workflow(`filler-${String(n).padStart(2, "0")}`)));

async function stub(t, entries, options = {}) {
  const server = await startStubMcp({ items: entries, token, ...options });
  t.after(() => server.close());
  return new URL(server.url).origin;
}

/** Runs the std CLI without blocking the event loop the stub answers on. */
function std(args, { cwd, env }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [entry, ...args], { cwd, env: { PATH: process.env.PATH, ...env } });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function workspace(t) {
  const cwd = join(root, "node_modules", `.std-workflow-pull-${randomUUID()}`);
  const home = join(cwd, "std-home");
  const repo = join(cwd, "corpus-acme-repo");
  mkdirSync(cwd);
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync(join(root, "fixtures/corpus-acme-repo"), repo, { recursive: true });
  // The smallest Git directory Git accepts, so std workflow start can ask it for the branch HEAD points to.
  mkdirSync(join(repo, ".git/objects"), { recursive: true });
  mkdirSync(join(repo, ".git/refs"));
  writeFileSync(join(repo, ".git/HEAD"), "ref: refs/heads/main\n");
  const run = (args, { directory = repo, env = { MUSTER_MCP_TOKEN: token } } = {}) =>
    std(args, { cwd: directory, env: { STD_HOME: home, ...env } });
  const pull = (origin, dest, extra = [], options = {}) =>
    run(["workflow", "pull", "workflow:feature", "--server", origin, "--dest", dest, "--task", task, ...extra, target], options);
  return { cwd, home, repo, run, pull };
}

function refused(result, message) {
  assert.equal(result.status, 1, result.stdout);
  assert.equal(result.stderr, `${message}\n`);
  assert.equal(result.stdout, "");
}

test("pull writes a bundle with step Briefs from the server", async (t) => {
  const entries = [...corpus().map(approved), approved(workflow())];
  const origin = await stub(t, entries);
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  const result = await space.pull(origin, dest);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, acmeWarning);
  const catalog = catalogOf(entries);
  const pinned = join(dest, "asset-inventory.json");
  assert.equal(result.stdout, `Pulled workflow:feature v1 into ${dest} (standards ${catalog.slice(0, 12)}).\n` +
    `Next: std workflow start --bundle ${dest} --run <dir> --inventory ${pinned}\n`);
  assert.deepEqual(readFileSync(pinned), readFileSync(inventory));

  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  assert.deepEqual(manifest.source, { kind: "pull", server: origin, catalog });
  const feature = entries.at(-1);
  assert.deepEqual(manifest.workflow, { key: feature.key, version: 1, digest: feature.digest });
  assert.deepEqual(manifest.assignment, { project: "acme-api", role: "coder", task, paths: [target] });
  assert.deepEqual(Object.fromEntries(Object.entries(manifest.steps).map(([id, { role }]) => [id, role])),
    { plan: "coder", implement: "coder", review: "coder" });
  const snapshot = readFileSync(join(dest, "snapshot.json"));
  assert.equal(sha256(snapshot), manifest.snapshot.sha256);
  assert.deepEqual(manifest.snapshot, {
    org: "muster", version: Number.parseInt(catalog.slice(0, 7), 16) + 1, format: 2, sha256: sha256(snapshot),
  });
  // Unrelated workflows never reach the compiled snapshot; the pulled workflow is the staged configuration.
  assert.equal(JSON.parse(snapshot).items.some(({ kind }) => kind === "workflow"), false);
  assert.deepEqual(JSON.parse(readFileSync(join(dest, "workflow-config.json"), "utf8")).steps, feature.item.steps);

  // The command pull prints next works as printed.
  const started = await space.run(["workflow", "start", "--bundle", dest, "--run", join(space.cwd, "run"), "--inventory", pinned]);
  assert.equal(started.stdout, "Next step: plan (brief: steps/plan/BRIEF.md)\n", started.stderr);
});

/** A Skill and a Template as the console approves them. */
const createPr = { kind: "skill", id: "create-pr", name: "Create a pull request", description: "Use when a step opens the pull request.",
  body: "Push a branch and open the pull request." };
const prDescription = { kind: "template", id: "pr-description", name: "Pull request description",
  description: "The description a pull request opens with.", body: "## Summary\n\n## Why" };
/** The feature workflow whose implement step uses both. */
const withWorkspaceItems = () => workflow("feature", (steps) => steps.map((step) => step.id === "implement"
  ? { ...step, agent: { ...step.agent, skills: ["create-pr"], templates: ["pr-description"] } } : step));

test("pull stages a step's Skills and Templates from the pinned standards", async (t) => {
  const origin = await stub(t, [...corpus().map(approved), approved(createPr), approved(prDescription), approved(withWorkspaceItems())]);
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  const result = await space.pull(origin, dest);
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  const snapshot = JSON.parse(readFileSync(join(dest, "snapshot.json"), "utf8"));
  assert.equal(manifest.snapshot.format, 4);
  assert.equal(manifest.runbook.revision, 6);
  const skillPath = "steps/implement/skills/create-pr/SKILL.md";
  const templatePath = "steps/implement/templates/pr-description.md";
  const skill = readFileSync(join(dest, skillPath), "utf8");
  const template = readFileSync(join(dest, templatePath), "utf8");
  assert.equal(skill, "---\nname: create-pr\ndescription: Use when a step opens the pull request.\n---\n\nPush a branch and open the pull request.\n");
  assert.equal(template, "## Summary\n\n## Why\n");
  // The staged files come from the snapshot the bundle carries.
  assert.equal(snapshot.items.find(({ kind }) => kind === "skill").body, createPr.body);
  assert.deepEqual(manifest.steps.implement.skills, { "create-pr": { path: skillPath, sha256: sha256(skill) } });
  assert.deepEqual(manifest.steps.implement.templates, { "pr-description": { path: templatePath, sha256: sha256(template) } });
  for (const path of [skillPath, templatePath]) assert.ok(manifest.artifacts.some((artifact) => artifact.path === path), path);
  const runbook = readFileSync(join(dest, "RUNBOOK.md"), "utf8");
  assert.match(runbook, new RegExp(`\n- Skills: ${skillPath}\n- Templates: ${templatePath}\n`, "u"));

  const pinned = join(dest, "asset-inventory.json");
  const started = await space.run(["workflow", "start", "--bundle", dest, "--run", join(space.cwd, "run"), "--inventory", pinned]);
  assert.equal(started.stdout, "Next step: plan (brief: steps/plan/BRIEF.md)\n", started.stderr);
});

test("pull stages a linked Skill with its Rules and Templates, and a Template the step also names once", async (t) => {
  const reviewNotes = { kind: "template", id: "review-notes", name: "Review notes", description: "What a review hands on.",
    body: "## Blocking\n\n## Suggestions" };
  const linked = { ...createPr, rules: ["python/tooling"], templates: ["pr-description", "review-notes"] };
  const origin = await stub(t, [...corpus().map(approved), approved(linked), approved(prDescription), approved(reviewNotes),
    approved(withWorkspaceItems())]);
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  const result = await space.pull(origin, dest);
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  const snapshot = JSON.parse(readFileSync(join(dest, "snapshot.json"), "utf8"));
  assert.equal(snapshot.format, 7);
  assert.equal(snapshot.min_runtime, "0.0.6");
  assert.equal(manifest.snapshot.format, 7);
  const skillPath = "steps/implement/skills/create-pr/SKILL.md";
  const templatePath = "steps/implement/templates/pr-description.md";
  const skill = readFileSync(join(dest, skillPath), "utf8");
  const tooling = snapshot.items.find(({ kind, id }) => kind === "rule" && id === "python/tooling");
  // The step's own Template is staged once and named by ID; the other linked Template comes in full.
  assert.equal(skill, "---\nname: create-pr\ndescription: Use when a step opens the pull request.\n---\n\n" +
    "Push a branch and open the pull request.\n\n## Rules to follow first\nFollow these approved Rules before you start.\n" +
    `### python/tooling (must)\n${tooling.body}\n\n## Output format\nWrite your output in this format.\n` +
    "### pr-description — Pull request description\nGiven with this step as template:pr-description; not repeated here.\n\n" +
    "### review-notes — Review notes\n## Blocking\n\n## Suggestions\n");
  assert.equal(readFileSync(join(dest, templatePath), "utf8"), "## Summary\n\n## Why\n");
  assert.deepEqual(manifest.steps.implement.skills, { "create-pr": { path: skillPath, sha256: sha256(skill) } });
  assert.deepEqual(Object.keys(manifest.steps.implement.templates), ["pr-description"]);
  assert.deepEqual(filesIn(join(dest, "steps/implement")).filter((path) => path.startsWith("templates")), ["templates/pr-description.md"]);

  const pinned = join(dest, "asset-inventory.json");
  const started = await space.run(["workflow", "start", "--bundle", dest, "--run", join(space.cwd, "run"), "--inventory", pinned]);
  assert.equal(started.stdout, "Next step: plan (brief: steps/plan/BRIEF.md)\n", started.stderr);
});

test("pull stages the Skills and Templates a step's Agent Profile links, each once beside the step's own", async (t) => {
  // Review Focus 3: the profile links a Skill that links a Template the step also names; its body is staged once.
  const reviewNotes = { kind: "template", id: "review-notes", name: "Review notes", description: "What a review hands on.",
    body: "## Blocking\n\n## Suggestions" };
  const linked = { ...createPr, rules: ["python/tooling"], templates: ["pr-description"] };
  const items = corpus().map((item) => item.kind === "agent" && item.id === "coder"
    ? { ...item, skills: ["create-pr"], templates: ["review-notes", "pr-description"] } : item);
  const onlyTemplate = workflow("feature", (steps) => steps.map((step) => step.id === "implement"
    ? { ...step, agent: { ...step.agent, templates: ["pr-description"] } } : step));
  const origin = await stub(t, [...items.map(approved), approved(linked), approved(prDescription), approved(reviewNotes), approved(onlyTemplate)]);
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  const result = await space.pull(origin, dest);
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  assert.equal(manifest.runbook.revision, 6);
  const skillPath = "steps/implement/skills/create-pr/SKILL.md";
  const ownTemplate = "steps/implement/templates/pr-description.md";
  const profileTemplate = "steps/implement/templates/review-notes.md";
  const skill = readFileSync(join(dest, skillPath), "utf8");
  // The profile's Skill comes with its Rule, and names the Template staged for the step instead of repeating it.
  assert.match(skill, /\n## Rules to follow first\n[\s\S]*### python\/tooling \(must\)\n/u);
  assert.ok(skill.endsWith("### pr-description — Pull request description\nGiven with this step as template:pr-description; not repeated here.\n"), skill);
  assert.deepEqual(manifest.steps.implement.skills, { "create-pr": { path: skillPath, sha256: sha256(skill) } });
  assert.deepEqual(manifest.steps.implement.templates, {
    "pr-description": { path: ownTemplate, sha256: sha256(readFileSync(join(dest, ownTemplate))) },
    "review-notes": { path: profileTemplate, sha256: sha256(readFileSync(join(dest, profileTemplate))) },
  });
  for (const path of [skillPath, ownTemplate, profileTemplate]) assert.ok(manifest.artifacts.some((artifact) => artifact.path === path), path);
  // The Template's body appears once in what the bundle stages for the agent.
  const staged = filesIn(dest).filter((path) => path !== "snapshot.json");
  assert.equal(staged.filter((path) => readFileSync(join(dest, path), "utf8").includes(prDescription.body)).length, 1);
  // Steps without an Agent Profile stage only what they name.
  for (const id of ["plan", "review"]) assert.deepEqual([manifest.steps[id].skills, manifest.steps[id].templates], [{}, {}], id);
  const runbook = readFileSync(join(dest, "RUNBOOK.md"), "utf8");
  assert.match(runbook, new RegExp(`\n- Templates: ${ownTemplate}\n- Agent Profile Skills: ${skillPath}\n- Agent Profile Templates: ${profileTemplate}\n`, "u"));

  const pinned = join(dest, "asset-inventory.json");
  const start = (run) => space.run(["workflow", "start", "--bundle", dest, "--run", join(space.cwd, run), "--inventory", pinned]);
  const started = await start("run");
  assert.equal(started.stdout, "Next step: plan (brief: steps/plan/BRIEF.md)\n", started.stderr);
  // A bundle.json that drops what the profile brings no longer matches the pinned snapshot, and one that gives a step
  // without a profile more than it names no longer matches its workflow.
  const write = (edit) => writeFileSync(join(dest, "bundle.json"), JSON.stringify(edit(structuredClone(manifest)), null, 2) + "\n");
  const planSkill = { path: "steps/plan/skills/create-pr/SKILL.md", sha256: sha256(skill) };
  mkdirSync(join(dest, "steps/plan/skills/create-pr"), { recursive: true });
  writeFileSync(join(dest, planSkill.path), skill);
  write((data) => {
    data.steps.plan.skills = { "create-pr": planSkill };
    data.artifacts.push(planSkill);
    return data;
  });
  refused(await start("added"), "bundle.json: step Skills or Templates differ from the workflow's agent steps; prepare a new bundle.");
  rmSync(join(dest, "steps/plan/skills"), { recursive: true });
  rmSync(join(dest, profileTemplate));
  write((data) => {
    delete data.steps.implement.templates["review-notes"];
    data.artifacts = data.artifacts.filter(({ path }) => path !== profileTemplate);
    return data;
  });
  refused(await start("dropped"),
    'bundle.json: step "implement" stages other Skills or Templates than its Agent Profile links in the pinned snapshot; prepare a new bundle.');
});

test("pull delivers a Skill whose linked Rule is not approved and lists the Rule as not included", async (t) => {
  // team/draft-only exists only as a draft, so the approved catalog lacks it: a warning, never a failed pull.
  const linked = { ...createPr, rules: ["python/tooling", "team/draft-only"] };
  const origin = await stub(t, [...corpus().map(approved), approved(linked), approved(prDescription), approved(withWorkspaceItems())]);
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  const result = await space.pull(origin, dest);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stderr.includes(
    "warning: skill create-pr (rules.1): No Rule team/draft-only in this catalog; delivery lists it as not included.\n"), result.stderr);
  const skill = readFileSync(join(dest, "steps/implement/skills/create-pr/SKILL.md"), "utf8");
  assert.match(skill, /\n### python\/tooling \(must\)\n/u);
  assert.ok(skill.endsWith("\n\nNot yet approved, so not included: rule:team/draft-only.\n"), skill);
});

test("pull pins the Git workflow of a Git flow project and its pull request targets the base branch", async (t) => {
  const gitFlow = { base_branch: "develop", protected_branches: ["main", "develop", "release/*", "hotfix/*"] };
  const items = corpus().map((item) => item.kind === "project" && item.id === "acme-api" ? { ...item, git: gitFlow } : item);
  const opensPullRequest = workflow();
  opensPullRequest.steps.push({ id: "open-pr", label: "Open pull request", type: "agent", inputs: ["patch"],
    agent: { provider: "claude-code", output: "pull-request", produces: "pull-request" } });
  opensPullRequest.edges.push({ from: "review", to: "open-pr", when: "approved" });
  const origin = await stub(t, [...items.map(approved), approved(opensPullRequest)]);
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  const result = await space.pull(origin, dest);
  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  const snapshot = JSON.parse(readFileSync(join(dest, "snapshot.json"), "utf8"));
  assert.equal(snapshot.format, 5);
  assert.equal(manifest.snapshot.format, 5);
  assert.equal(manifest.runbook.revision, 6);
  const pinned = { baseBranch: "develop", protectedBranches: ["develop", "hotfix/*", "main", "release/*"] };
  assert.deepEqual(manifest.git, pinned);
  assert.deepEqual(snapshot.projects.find(({ id }) => id === "acme-api").git,
    { base_branch: pinned.baseBranch, protected_branches: pinned.protectedBranches });
  const runbook = readFileSync(join(dest, "RUNBOOK.md"), "utf8").replace(/\s+/gu, " ");
  assert.ok(runbook.includes('Open the pull request against the base branch with --base "develop".'), runbook);
  assert.ok(runbook.includes('protected branches are "develop", "hotfix/*", "main", "release/*".'), runbook);

  const pinnedInventory = join(dest, "asset-inventory.json");
  const flags = ["--bundle", dest, "--inventory", pinnedInventory];
  const started = await space.run(["workflow", "start", ...flags, "--run", join(space.cwd, "run")]);
  assert.equal(started.stdout, "Next step: plan (brief: steps/plan/BRIEF.md)\n", started.stderr);
  // The pulled snapshot is the reference: a Git workflow edited in bundle.json is refused.
  writeFileSync(join(dest, "bundle.json"), JSON.stringify({ ...manifest, git: { ...pinned, protectedBranches: ["main"] } }));
  const edited = await space.run(["workflow", "start", ...flags, "--run", join(space.cwd, "run-edited")]);
  assert.equal(edited.status, 1, edited.stdout);
  assert.equal(edited.stderr, 'bundle.json: git differs from the Git workflow of project "acme-api" in the pinned snapshot; prepare a new bundle.\n');
});

test("pull fails when a step names a skill the catalog lacks", async (t) => {
  // The Template is approved; the Skill is not.
  const origin = await stub(t, [...corpus().map(approved), approved(prDescription), approved(withWorkspaceItems())]);
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  const result = await space.pull(origin, dest);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /Step "implement" uses Skill "create-pr", which is not an approved Skill in the catalog\./u);
  assert.doesNotMatch(result.stderr, /Template "pr-description"/u);
  assert.equal(existsSync(dest), false);
});

test("pull reads the task from a file", async (t) => {
  const origin = await stub(t, [...corpus().map(approved), approved(workflow())]);
  const space = workspace(t);
  const ticket = join(space.cwd, "ticket.md");
  const text = "# ACME-12\n\nAdd cursor paging to the orders endpoint.\n";
  writeFileSync(ticket, text);
  const dest = join(space.cwd, "bundle");
  const result = await space.run(["workflow", "pull", "workflow:feature", "--server", origin, "--dest", dest, "--task-file", ticket, target]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8")).assignment.task, text);
});

test("pull leaves the local snapshot alone", async (t) => {
  const origin = await stub(t, [...corpus().map(approved), approved(workflow())]);
  const space = workspace(t);
  const built = await space.run(["build", join(root, "fixtures/corpus-acme")]);
  assert.equal(built.status, 0, built.stderr);
  const state = () => Object.fromEntries(filesIn(space.home).map((path) => [path, readFileSync(join(space.home, path))]));
  const before = state();
  const result = await space.pull(origin, join(space.cwd, "bundle"));
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(state(), before);
});

test("two pulls of the same catalog are identical", async (t) => {
  const origin = await stub(t, [...corpus().map(approved), approved(workflow())]);
  const space = workspace(t);
  const [first, second] = [join(space.cwd, "first"), join(space.cwd, "second")];
  for (const dest of [first, second]) {
    const result = await space.pull(origin, dest);
    assert.equal(result.status, 0, result.stderr);
  }
  assert.deepEqual(filesIn(first), filesIn(second));
  for (const path of filesIn(first)) assert.deepEqual(readFileSync(join(first, path)), readFileSync(join(second, path)), path);
});

test("pull restarts when the catalog changes mid-export", async (t) => {
  const entries = [...corpus().map(approved), approved(workflow()), ...fillers()];
  const rule = entries.find(({ item }) => item.kind === "rule");
  // Approving a new version of a Rule while the first attempt reads its second page.
  const origin = await stub(t, entries, { onExport: (page) => { if (page === 1) rule.version += 1; } });
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  const result = await space.pull(origin, dest);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(rule.version, 2);
  assert.equal(JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8")).source.catalog, catalogOf(entries));
});

test("pull takes the workflow from the catalog it records", async (t) => {
  const entries = [...corpus().map(approved), approved(workflow()), ...fillers()];
  const feature = entries.find(({ key }) => key === "workflow:feature");
  const reapproved = { ...feature.item, name: "Feature with review, revised" };
  // Approving a new version of the workflow while the first attempt reads its second page.
  const origin = await stub(t, entries, { onExport: (page) => {
    if (page === 1) Object.assign(feature, { version: 2, digest: sha256(JSON.stringify(reapproved)).slice(0, 12), item: reapproved });
  } });
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  const result = await space.pull(origin, dest);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Pulled workflow:feature v2 into /u);
  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
  assert.equal(manifest.source.catalog, catalogOf(entries));
  assert.deepEqual(manifest.workflow, { key: "workflow:feature", version: 2, digest: feature.digest });
  assert.equal(JSON.parse(readFileSync(join(dest, "workflow-config.json"), "utf8")).name, "Feature with review, revised");
});

test("pull gives up when approvals keep changing", async (t) => {
  const entries = [...corpus().map(approved), approved(workflow()), ...fillers()];
  const rule = entries.find(({ item }) => item.kind === "rule");
  const origin = await stub(t, entries, { onExport: (page) => { if (page > 0) rule.version += 1; } });
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  refused(await space.pull(origin, dest), "Approvals kept changing while pulling; try again.");
  assert.equal(existsSync(dest), false);
});

test("pull never writes or prints the token", async (t) => {
  const origin = await stub(t, [...corpus().map(approved), approved(workflow())]);
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  const result = await space.pull(origin, dest);
  assert.equal(result.status, 0, result.stderr);
  for (const output of [result.stdout, result.stderr]) assert.equal(output.includes(token), false);
  for (const path of filesIn(dest)) assert.equal(readFileSync(join(dest, path), "utf8").includes(token), false, path);

  const wrong = `${token}-revoked`;
  const denied = join(space.cwd, "denied");
  const rejected = await space.pull(origin, denied, [], { env: { MUSTER_MCP_TOKEN: wrong } });
  refused(rejected, "The Muster server refused MUSTER_MCP_TOKEN; issue a new token in Connect MCP.");
  assert.equal(rejected.stderr.includes(wrong), false);
  assert.equal(existsSync(denied), false);
});

test("pull needs MUSTER_MCP_TOKEN", async (t) => {
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  refused(await space.pull("http://127.0.0.1:9", dest, [], { env: {} }),
    "Set MUSTER_MCP_TOKEN to a token from Connect MCP in the console.");
  assert.equal(existsSync(dest), false);
});

test("pull refuses plain http to another host", async (t) => {
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  refused(await space.pull("http://muster.example.com", dest), "Use https for a Muster server that is not on this machine.");
  assert.equal(existsSync(dest), false);
});

test("pull by key needs no paths", async (t) => {
  const origin = await stub(t, [...corpus().map(approved), approved(workflow())]);
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  const result = await space.run(["workflow", "pull", "workflow:feature", "--server", origin, "--dest", dest, "--task", task]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8")).assignment.paths, []);
  const [header] = readFileSync(join(dest, "steps/plan/BRIEF.md"), "utf8").split("\n");
  assert.ok(header.includes("| paths none"), header);
  const pinned = join(dest, "asset-inventory.json");
  const started = await space.run(["workflow", "start", "--bundle", dest, "--run", join(space.cwd, "run"), "--inventory", pinned]);
  assert.equal(started.stdout, "Next step: plan (brief: steps/plan/BRIEF.md)\n", started.stderr);
});

test("pull explains a server without an MCP endpoint", async (t) => {
  const worker = createServer((req, res) => res.writeHead(404, { "Content-Type": "text/html" }).end("<h1>Not found</h1>"));
  await new Promise((resolve) => worker.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => worker.close(resolve)));
  const space = workspace(t);
  const origin = `http://127.0.0.1:${worker.address().port}`;
  refused(await space.pull(origin, join(space.cwd, "bundle")),
    `${origin} has no Muster MCP endpoint; pull needs the Nest server (the Worker preview has no MCP).`);
});

test("pull refuses a key that is not an approved workflow", async (t) => {
  const origin = await stub(t, [...corpus().map(approved), approved(workflow())]);
  const space = workspace(t);
  for (const key of ["workflow:missing", "agent:coder"]) {
    const dest = join(space.cwd, key.replace(":", "-"));
    refused(await space.run(["workflow", "pull", key, "--server", origin, "--dest", dest, "--task", task, target]),
      `No approved workflow ${key}.`);
    assert.equal(existsSync(dest), false);
  }
});

test("pull refuses an unenrolled repository without writing", async (t) => {
  const origin = await stub(t, [...corpus().map(approved), approved(workflow())]);
  const space = workspace(t);
  const other = join(space.cwd, "other-repo");
  mkdirSync(join(other, ".git"), { recursive: true });
  mkdirSync(join(other, "app/api"), { recursive: true });
  writeFileSync(join(other, target), "");
  const dest = join(space.cwd, "bundle");
  const result = await space.pull(origin, dest, [], { directory: other });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /no enrolled project/u);
  assert.equal(existsSync(dest), false);
});

test("pull needs a role when the workflow names none", async (t) => {
  const anonymous = workflow("feature", (steps) => steps.map(({ agent, ...step }) => {
    if (!agent) return step;
    const { profile, ...rest } = agent;
    return { ...step, agent: rest };
  }));
  const origin = await stub(t, [...corpus().map(approved), approved(anonymous)]);
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  refused(await space.pull(origin, dest), "Pass --role: workflow workflow:feature names no default role.");
  assert.equal(existsSync(dest), false);
  const named = await space.pull(origin, dest, ["--role", "coder"]);
  assert.equal(named.status, 0, named.stderr);
});

test("pull prints compile errors and writes nothing", async (t) => {
  const origin = await stub(t, [...corpus().filter(({ kind }) => kind !== "settings").map(approved), approved(workflow())]);
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  refused(await space.pull(origin, dest), "error: settings settings: Add the required Settings item.\n" +
    `The approved standards on ${origin} have no Settings item; approve one in the console and pull again.`);
  assert.equal(existsSync(dest), false);
});

test("pull refuses an existing destination before connecting to the server", async (t) => {
  const space = workspace(t);
  const dest = join(space.cwd, "bundle");
  mkdirSync(dest);
  writeFileSync(join(dest, "keep.txt"), "mine\n");
  // Nothing listens on port 9, so reaching the server would fail with a different message.
  refused(await space.pull("http://127.0.0.1:9", dest), `Export destination already exists: ${dest}`);
  assert.deepEqual(filesIn(dest), ["keep.txt"]);
});

/** The approved items the Nest preview seeds from fixtures/authoring-preview.json, as its seed applies the actions. */
function previewApproved() {
  const fixture = JSON.parse(readFileSync(join(root, "fixtures/authoring-preview.json"), "utf8"));
  const drafts = new Map(fixture.items.map((item) => [`${item.kind}:${item.id}`, item]));
  const approvedItems = new Map();
  for (const action of fixture.actions) {
    if (action.type === "revise-rule") drafts.set(action.key, { ...drafts.get(action.key), body: action.body });
    else if (action.status === "approved") for (const key of action.keys) approvedItems.set(key, drafts.get(key));
  }
  return [...approvedItems.values()];
}

test("every approved workflow of the seeded preview pulls without compile errors", async (t) => {
  const items = previewApproved();
  const workflows = items.filter(({ kind }) => kind === "workflow");
  assert.ok(workflows.length >= 3, "the preview approves several workflows");
  const origin = await stub(t, items.map(approved));
  const space = workspace(t);
  // An enrolled checkout of the preview's demo-api project.
  const repo = join(space.cwd, "demo-api");
  mkdirSync(join(repo, ".git"), { recursive: true });
  mkdirSync(join(repo, "src"));
  writeFileSync(join(repo, "src/orders.ts"), "");
  for (const item of workflows) {
    const key = `workflow:${item.id}`;
    const dest = join(space.cwd, item.id.replaceAll("/", "-"));
    const role = item.assignment_defaults?.role ? [] : ["--role", "demo-coder"];
    const result = await space.run(["workflow", "pull", key, "--server", origin, "--dest", dest, "--task", task, ...role, "src/orders.ts"],
      { directory: repo });
    assert.equal(result.status, 0, `${key}: ${result.stderr}`);
    assert.doesNotMatch(result.stderr, /^error/mu, key);
    assert.ok(existsSync(join(dest, "snapshot.json")), key);
    if (key === "workflow:demo/feature-delivery") {
      // The pull request step targets the Git workflow of demo-api, the seeded GitHub flow project.
      const manifest = JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8"));
      assert.deepEqual(manifest.git, { baseBranch: "main", protectedBranches: ["main"] });
      const runbook = readFileSync(join(dest, "RUNBOOK.md"), "utf8").replace(/\s+/gu, " ");
      assert.ok(runbook.includes('Open the pull request against the base branch with --base "main".'), runbook);
    }
  }
  // Feature delivery ends by opening the pull request with the seeded Skill and Template beside its Brief.
  const bundle = join(space.cwd, "demo-feature-delivery");
  const manifest = JSON.parse(readFileSync(join(bundle, "bundle.json"), "utf8"));
  const skill = "steps/open-pr/skills/create-pr/SKILL.md";
  const template = "steps/open-pr/templates/pr-description.md";
  assert.deepEqual(Object.keys(manifest.steps["open-pr"].skills), ["create-pr"]);
  assert.equal(manifest.steps["open-pr"].skills["create-pr"].path, skill);
  assert.equal(manifest.steps["open-pr"].templates["pr-description"].path, template);
  const byId = (kind, id) => items.find((item) => item.kind === kind && item.id === id);
  assert.match(readFileSync(join(bundle, skill), "utf8"), /^---\nname: create-pr\n/u);
  // The Skill arrives with the approved Rule it links; the Template the step also stages is named, not repeated, and the
  // rejected review Rule is listed as not included.
  const decisions = byId("rule", "demo/docs/decision-records");
  const skillText = readFileSync(join(bundle, skill), "utf8");
  const links = skillText.indexOf("\n\n## Rules to follow first\n");
  assert.ok(skillText.slice(0, links).endsWith(byId("skill", "create-pr").body), "the Skill's own text comes first");
  assert.equal(skillText.slice(links), "\n\n" +
    `## Rules to follow first\nFollow these approved Rules before you start.\n### ${decisions.id} (${decisions.level})\n${decisions.body}\n\n` +
    "## Output format\nWrite your output in this format.\n### pr-description — Pull request description\n" +
    "Given with this step as template:pr-description; not repeated here.\n\n" +
    "Not yet approved, so not included: rule:demo/review/visible-diffs.\n");
  assert.equal(readFileSync(join(bundle, template), "utf8"), `${byId("template", "pr-description").body}\n`);
  const runbook = readFileSync(join(bundle, "RUNBOOK.md"), "utf8");
  assert.match(runbook, /^# Muster workflow runbook — revision 6$/mu);
  assert.match(runbook, /^### 6\. Open pull request \(open-pr\)\n\n- Type: agent step that opens a pull request$/mu);
});
