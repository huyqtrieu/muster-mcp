import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadStandards } from "../../core/src/index.ts";
import { startStubMcp } from "../../server/test-support/mcp-stub.mjs";

// std pull runs through the std CLI: the built plugin by default, or the source with STD_TEST_SOURCE=1.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const entry = fileURLToPath(new URL(process.env.STD_TEST_SOURCE === "1"
  ? "../src/cli.ts" : "../../../plugin/dist/std.mjs", import.meta.url));
const token = `std-pull-test-token-${randomUUID()}`;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const task = "implement cursor paging in app/api/orders.py, add tests";
const target = "app/api/orders.py";
const inventory = join(root, "docs/portable-workflow-assets.json");
const usage = "Usage: std pull --bundle <dir> (--id <rule:id|kit:id|skill:id|template:id|command:id> | --role <role> (--path <file> | --task <text>))\n";
const unavailable = "This bundle's standards are not available here; pull or prepare the bundle again.\n";

function filesIn(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((found) => found.isFile())
    .map((found) => relative(dir, join(found.parentPath, found.name)))
    .sort();
}

const acme = join(root, "fixtures/corpus-acme");
const acmeItems = await loadStandards(filesIn(acme).map((path) => ({ path: path.split("\\").join("/"), text: readFileSync(join(acme, path), "utf8") })));
const cursorHelper = "def encode(offset: int) -> str:\n    return str(offset)\n";

/** The approved items of fixtures/corpus-acme, with one file in the pagination Kit, and a workflow, as the stub serves them. */
function catalog(extra = []) {
  const items = structuredClone(acmeItems).map((item) => item.kind === "kit" && item.id === "pagination"
    ? { ...item, files: [{ path: "cursor.py", bytes: Buffer.byteLength(cursorHelper), sha256: sha256(cursorHelper), body: cursorHelper }] }
    : item);
  const workflow = {
    kind: "workflow", id: "feature", name: "Feature with review",
    steps: [
      { id: "plan", label: "Plan", type: "agent", agent: { provider: "copilot-cli", assets: ["planning"], output: "plan", produces: "plan" } },
      { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
      { id: "implement", label: "Implement", type: "agent", inputs: ["plan"],
        agent: { provider: "claude-code", profile: "coder", assets: ["tdd", "verification"], output: "patch", produces: "patch" } },
      { id: "review", label: "Review", type: "agent", inputs: ["patch"], independent_of: "implement",
        agent: { provider: "codex", assets: ["review"], output: "review", produces: "review" } },
    ],
    edges: [
      { from: "plan", to: "approve-plan" },
      { from: "approve-plan", to: "implement", when: "approved" },
      { from: "implement", to: "review" },
      { from: "review", to: "implement", when: "changes_requested", max_rounds: 3 },
    ],
  };
  const skill = { kind: "skill", id: "create-pr", name: "Create a pull request", description: "Use when a step opens the pull request.",
    body: "Push a branch and open the pull request." };
  const template = { kind: "template", id: "pr-description", name: "Pull request description",
    description: "The description a pull request opens with.", body: "## Summary\n\n## Why" };
  return [...items, skill, template, workflow, ...extra].map((item) => ({ key: `${item.kind}:${item.id}`, version: 1, digest: sha256(JSON.stringify(item)).slice(0, 12), item }));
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

/** A fresh enrolled repository and STD_HOME, and a bundle pulled into it from a stub server, by key with the given paths. */
async function pulled(t, paths = [], extra = []) {
  const cwd = join(root, "node_modules", `.std-pull-${randomUUID()}`);
  const home = join(cwd, "std-home");
  const repo = join(cwd, "corpus-acme-repo");
  const bundle = join(cwd, "bundle");
  mkdirSync(cwd);
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync(join(root, "fixtures/corpus-acme-repo"), repo, { recursive: true });
  // The smallest Git directory Git accepts, so std workflow start can ask it for the branch HEAD points to.
  mkdirSync(join(repo, ".git/objects"), { recursive: true });
  mkdirSync(join(repo, ".git/refs"));
  writeFileSync(join(repo, ".git/HEAD"), "ref: refs/heads/main\n");
  const run = (args, directory = repo) => std(args, { cwd: directory, env: { STD_HOME: home, MUSTER_MCP_TOKEN: token } });
  const server = await startStubMcp({ items: catalog(extra), token });
  try {
    const result = await run(["workflow", "pull", "workflow:feature", "--server", new URL(server.url).origin, "--dest", bundle,
      "--task", task, ...paths]);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    await server.close();
  }
  const pull = (...args) => run(["pull", "--bundle", bundle, ...args]);
  return { cwd, home, repo, bundle, run, pull };
}

function refused(result, message) {
  assert.equal(result.status, 1, result.stdout);
  assert.equal(result.stderr, message);
  assert.equal(result.stdout, "");
}

const snapshotOf = (bundle) => JSON.parse(readFileSync(join(bundle, "snapshot.json"), "utf8"));

test("std pull answers a file from the pinned standards", async (t) => {
  const space = await pulled(t);
  const result = await space.pull("--role", "coder", "--path", target);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.ok(result.stdout.startsWith("[standards brief] role coder"), result.stdout);
  assert.match(result.stdout, /\| paths app\/api\/orders\.py\n/u);
  // Composed from the pulled snapshot and the run's task, not the local one.
  assert.match(result.stdout, new RegExp(`snapshot v${snapshotOf(space.bundle).version} \\| task feature,test \\|`, "u"));
  assert.match(result.stdout, /\[must api\/cursor-pagination@/u);

  const other = await space.pull("--role", "coder", "--task", "fix a bug in the orders handler");
  assert.equal(other.status, 0, other.stderr);
  assert.match(other.stdout, /^\[standards brief\] role coder \| project acme-api \| snapshot v\d+ \| task [^|]+ \| paths none\n/u);
});

test("std pull composes the Brief a step was staged with", async (t) => {
  const space = await pulled(t, [target]);
  const result = await space.pull("--role", "coder", "--path", target);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, readFileSync(join(space.bundle, "steps/implement/BRIEF.md"), "utf8"));
});

test("std pull answers an id", async (t) => {
  const space = await pulled(t);
  const { items } = snapshotOf(space.bundle);
  const rule = items.find(({ kind, id }) => kind === "rule" && id === "python/tooling");
  const answered = await space.pull("--id", "rule:python/tooling");
  assert.equal(answered.status, 0, answered.stderr);
  assert.equal(answered.stdout, `### rule:python/tooling@${rule.digest}\n\n${rule.body}\n`);

  const kit = items.find(({ kind, id }) => kind === "kit" && id === "pagination");
  const kitAnswer = await space.pull("--id", "kit:pagination");
  assert.equal(kitAnswer.status, 0, kitAnswer.stderr);
  assert.equal(kitAnswer.stdout, `### kit:pagination@${kit.digest}\n\nPagination sample\nA synthetic pagination starter for the example corpus.\n\n` +
    `#### cursor.py\n\n${cursorHelper}\n`);

  // A key as a Brief or REFERENCES.md prints it, with its digest.
  const withDigest = await space.pull("--id", `rule:python/tooling@${rule.digest}`);
  assert.equal(withDigest.status, 0, withDigest.stderr);
  assert.equal(withDigest.stdout, answered.stdout);
  const kitWithDigest = await space.pull("--id", `kit:pagination@${kit.digest}`);
  assert.equal(kitWithDigest.stdout, kitAnswer.stdout);

  refused(await space.pull("--id", "rule:python/nope"), "No rule, kit, skill, template or command rule:python/nope in this bundle's standards.\n");
  refused(await space.pull("--id", "agent:coder"), "No rule, kit, skill, template or command agent:coder in this bundle's standards.\n");
});

test("std pull answers a Skill or a Template by id", async (t) => {
  const space = await pulled(t);
  const skill = await space.pull("--id", "skill:create-pr");
  assert.equal(skill.status, 0, skill.stderr);
  assert.equal(skill.stderr, "");
  assert.equal(skill.stdout, "---\nname: create-pr\ndescription: Use when a step opens the pull request.\n---\n\n" +
    "Push a branch and open the pull request.\n");
  const template = await space.pull("--id", "template:pr-description");
  assert.equal(template.status, 0, template.stderr);
  assert.equal(template.stdout, "## Summary\n\n## Why\n");
  const { items } = snapshotOf(space.bundle);
  const { digest } = items.find(({ kind }) => kind === "skill");
  assert.equal((await space.pull("--id", `skill:create-pr@${digest}`)).stdout, skill.stdout);

  refused(await space.pull("--id", "skill:nope"), "No rule, kit, skill, template or command skill:nope in this bundle's standards.\n");
  refused(await space.pull("--id", "template:nope"), "No rule, kit, skill, template or command template:nope in this bundle's standards.\n");
});

test("std pull answers a Command by id with its prompt", async (t) => {
  const command = { kind: "command", id: "review-pr", name: "Review a pull request",
    description: "Review a pull request against the team standards.", argument_hint: "[pr-number]",
    body: "Review pull request $ARGUMENTS.\n\nList blocking findings first." };
  const space = await pulled(t, [], [command]);
  const { format, items } = snapshotOf(space.bundle);
  assert.equal(format, 6);
  const answered = await space.pull("--id", "command:review-pr");
  assert.equal(answered.status, 0, answered.stderr);
  assert.equal(answered.stderr, "");
  assert.equal(answered.stdout, "Review pull request $ARGUMENTS.\n\nList blocking findings first.\n");
  const { digest } = items.find(({ kind }) => kind === "command");
  assert.equal((await space.pull("--id", `command:review-pr@${digest}`)).stdout, answered.stdout);
  refused(await space.pull("--id", "command:nope"), "No rule, kit, skill, template or command command:nope in this bundle's standards.\n");
});

test("std pull answers a linked Skill or Command with its Rules and output format", async (t) => {
  const reviewNotes = { kind: "template", id: "review-notes", name: "Review notes", description: "What a review hands on.",
    body: "## Blocking\n\n## Suggestions" };
  const reviewChange = { kind: "skill", id: "review-change", name: "Review a change", description: "Use when a step reviews a change.",
    body: "Read the patch, then write the review.", rules: ["python/tooling"], templates: ["review-notes"] };
  const command = { kind: "command", id: "review-pr", name: "Review a pull request", description: "Review a pull request.",
    body: "Review pull request $ARGUMENTS.", rules: ["python/tooling"], templates: ["pr-description"] };
  const space = await pulled(t, [], [reviewNotes, reviewChange, command]);
  const { format, items } = snapshotOf(space.bundle);
  assert.equal(format, 7);
  const tooling = items.find(({ kind, id }) => kind === "rule" && id === "python/tooling");
  const rules = `## Rules to follow first\nFollow these approved Rules before you start.\n### python/tooling (must)\n${tooling.body}`;
  const skill = await space.pull("--id", "skill:review-change");
  assert.equal(skill.status, 0, skill.stderr);
  assert.equal(skill.stderr, "");
  assert.equal(skill.stdout, "---\nname: review-change\ndescription: Use when a step reviews a change.\n---\n\n" +
    `Read the patch, then write the review.\n\n${rules}\n\n## Output format\nWrite your output in this format.\n` +
    "### review-notes — Review notes\n## Blocking\n\n## Suggestions\n");
  const answered = await space.pull("--id", "command:review-pr");
  assert.equal(answered.status, 0, answered.stderr);
  assert.equal(answered.stdout, `Review pull request $ARGUMENTS.\n\n${rules}\n\n## Output format\nWrite your output in this format.\n` +
    "### pr-description — Pull request description\n## Summary\n\n## Why\n");
  // A Skill without links prints as before.
  assert.equal((await space.pull("--id", "skill:create-pr")).stdout,
    "---\nname: create-pr\ndescription: Use when a step opens the pull request.\n---\n\nPush a branch and open the pull request.\n");
});

test("std pull resolves a relative path from the repository root", async (t) => {
  const space = await pulled(t);
  const fromRoot = await space.pull("--role", "coder", "--path", target);
  assert.equal(fromRoot.status, 0, fromRoot.stderr);
  const fromSubdirectory = await space.run(["pull", "--bundle", space.bundle, "--role", "coder", "--path", target], join(space.repo, "app/api"));
  assert.equal(fromSubdirectory.status, 0, fromSubdirectory.stderr);
  assert.equal(fromSubdirectory.stderr, "");
  assert.equal(fromSubdirectory.stdout, fromRoot.stdout);
  assert.match(fromSubdirectory.stdout, /\| paths app\/api\/orders\.py\n/u);
  // An absolute path is unchanged.
  const absolute = await space.run(["pull", "--bundle", space.bundle, "--role", "coder", "--path", join(space.repo, target)], join(space.repo, "app"));
  assert.equal(absolute.status, 0, absolute.stderr);
  assert.equal(absolute.stdout, fromRoot.stdout);
});

test("std pull notes a Role no step of the workflow uses", async (t) => {
  const space = await pulled(t);
  const result = await space.pull("--role", "auditor", "--path", target);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.startsWith("[standards brief] role auditor"), result.stdout);
  assert.equal(result.stderr, "note: role auditor is not a Role this workflow's steps use.\n");
  const byTask = await space.pull("--role", "auditor", "--task", "add tests");
  assert.equal(byTask.status, 0, byTask.stderr);
  assert.equal(byTask.stderr, "note: role auditor is not a Role this workflow's steps use.\n");
  const known = await space.pull("--role", "coder", "--task", "add tests");
  assert.equal(known.stderr, "");
});

test("std pull asks for a format 2 bundle", async (t) => {
  const space = await pulled(t);
  assert.equal((await space.run(["build", join(root, "fixtures/corpus-acme")])).status, 0);
  const formatOne = join(space.cwd, "format-1");
  const prepared = await space.run(["workflow", "prepare", "--dest", formatOne, "--role", "coder", "--task", task, target]);
  assert.equal(prepared.status, 0, prepared.stderr);
  assert.equal(JSON.parse(readFileSync(join(formatOne, "bundle.json"), "utf8")).format, 1);
  const message = "std pull needs a format 2 bundle; prepare or pull it again.\n";
  refused(await space.run(["pull", "--bundle", formatOne, "--role", "coder", "--path", target]), message);
  refused(await space.run(["pull", "--bundle", formatOne, "--id", "rule:python/tooling"]), message);
});

test("std pull refuses standards the bundle did not pin", async (t) => {
  const space = await pulled(t);
  const file = join(space.bundle, "snapshot.json");
  const bytes = readFileSync(file);
  const edited = Buffer.from(bytes);
  edited[edited.indexOf("uv only")] = "U".charCodeAt(0);
  writeFileSync(file, edited);
  refused(await space.pull("--role", "coder", "--path", target), unavailable);
  refused(await space.pull("--id", "rule:python/tooling"), unavailable);
  rmSync(file);
  refused(await space.pull("--role", "coder", "--task", "add tests"), unavailable);
  writeFileSync(file, bytes);
  assert.equal((await space.pull("--id", "rule:python/tooling")).status, 0);

  // A bundle prepared locally answers from the active local snapshot only while it is the one the bundle pinned.
  const standards = join(space.cwd, "standards");
  cpSync(join(root, "fixtures/corpus-acme"), standards, { recursive: true });
  assert.equal((await space.run(["build", standards])).status, 0);
  const config = join(space.cwd, "config.json");
  writeFileSync(config, readFileSync(join(space.bundle, "workflow-config.json")));
  const local = join(space.cwd, "local");
  const prepared = await space.run(["workflow", "prepare", "--dest", local, "--config", config]);
  assert.equal(prepared.status, 0, prepared.stderr);
  const answered = await space.run(["pull", "--bundle", local, "--role", "coder", "--path", target]);
  assert.equal(answered.status, 0, answered.stderr);
  assert.match(answered.stdout, /^\[standards brief\] role coder \| project acme-api \| snapshot v1 \|/u);
  assert.equal((await space.run(["build", standards])).status, 0);
  refused(await space.run(["pull", "--bundle", local, "--role", "coder", "--path", target]), unavailable);
  refused(await space.run(["pull", "--bundle", local, "--id", "rule:python/tooling"]), unavailable);
});

test("std pull refuses a path outside the enrolled repository", async (t) => {
  const space = await pulled(t);
  refused(await space.pull("--role", "coder", "--path", "../outside.py"),
    "std pull: ../outside.py is not in a repository this bundle's standards enroll.\n");
  // Another repository on this machine that no project of the pinned standards enrolls.
  const other = join(space.cwd, "other");
  mkdirSync(join(other, ".git"), { recursive: true });
  const elsewhere = join(other, "main.py");
  refused(await space.pull("--role", "coder", "--path", elsewhere),
    `std pull: ${elsewhere} is not in a repository this bundle's standards enroll.\n`);
  refused(await space.run(["pull", "--bundle", space.bundle, "--role", "coder", "--task", "add tests"], other),
    "std pull: . is not in a repository this bundle's standards enroll.\n");
});

test("std pull needs exactly one mode", async (t) => {
  const space = await pulled(t);
  for (const args of [
    [], ["--role", "coder"], ["--path", target], ["--task", "add tests"], ["--role", "coder", "--path", target, "--task", "add tests"],
    ["--id", "rule:python/tooling", "--role", "coder", "--path", target], ["--id", "rule:python/tooling", "--path", target],
    ["--role", " ", "--path", target], ["--role", "coder", "--task", " "], ["--id", ""], ["--id", "rule:python/tooling", "--id", "kit:pagination"],
    ["--id", "rule:python/tooling", "extra"], ["--id", "rule:python/tooling", "--server", "http://127.0.0.1:8789"],
  ]) {
    refused(await space.pull(...args), usage);
  }
  refused(await space.run(["pull", "--id", "rule:python/tooling"]), usage);
});

test("std pull never writes", async (t) => {
  const space = await pulled(t);
  assert.equal((await space.run(["build", join(root, "fixtures/corpus-acme")])).status, 0);
  const runDir = join(space.cwd, "run");
  const started = await space.run(["workflow", "start", "--bundle", space.bundle, "--run", runDir, "--inventory", inventory]);
  assert.equal(started.status, 0, started.stderr);
  const state = () => Object.fromEntries([space.bundle, runDir, space.home, space.repo].flatMap((dir) =>
    filesIn(dir).map((path) => [join(dir, path), readFileSync(join(dir, path))])));
  const before = state();
  const statuses = [];
  for (const args of [["--role", "coder", "--path", target], ["--role", "coder", "--path", "app/api/new_module.py"],
    ["--role", "coder", "--task", "add tests"], ["--id", "rule:python/tooling"], ["--id", "kit:pagination"], ["--id", "rule:nope"],
    ["--role", "coder", "--path", "../outside.py"]]) {
    statuses.push((await space.pull(...args)).status);
  }
  assert.deepEqual(statuses, [0, 0, 0, 0, 0, 1, 1]);
  assert.deepEqual(state(), before);
});
