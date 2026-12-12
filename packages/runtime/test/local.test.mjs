import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const cli = fileURLToPath(new URL(process.env.STD_TEST_SOURCE === "1"
  ? "../src/cli.ts" : "../../../plugin/dist/std.mjs", import.meta.url));

function workspace(t) {
  const cwd = join(root, "node_modules", `.std-fixture-${randomUUID()}`);
  mkdirSync(cwd);
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const standards = join(cwd, "standards");
  cpSync(join(root, "fixtures/golden/standards"), standards, { recursive: true });
  const home = join(cwd, "std-home");
  return { cwd, standards, home, std: (...args) => std(cwd, home, args) };
}

function std(cwd, home, args, preload) {
  assert.ok(home.startsWith(root) && home !== root, "CLI tests must use a fake absolute STD_HOME");
  const flags = preload ? ["--import", new URL(`../test-support/${preload}`, import.meta.url).href] : [];
  const result = spawnSync(process.execPath, [...flags, cli, ...args], {
    cwd, env: { ...process.env, STD_HOME: home }, encoding: "utf8",
  });
  assert.ifError(result.error);
  return result;
}

function json(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

test("std build activates a deterministic, unsigned format-2 snapshot in local mode", (t) => {
  const { cwd, home, std: cli } = workspace(t);
  const result = cli("build", "standards");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /local snapshot 1/u);
  assert.equal(json(join(home, "state.json")).mode, "local");
  assert.deepEqual(json(join(home, "current")), { version: 1, local: true });
  assert.deepEqual(readdirSync(join(home, "snapshots")), ["1.json"]);
  const snapshot = json(join(home, "snapshots/1.json"));
  assert.equal(snapshot.format, 2);
  assert.deepEqual(snapshot.roles, { "sample/cafe": ["fixture-author"] });

  const otherHome = join(cwd, "other-home");
  const rebuilt = std(cwd, otherHome, ["build", "standards"]);
  assert.equal(rebuilt.status, 0, rebuilt.stderr);
  assert.equal(readFileSync(join(home, "snapshots/1.json"), "utf8"),
    readFileSync(join(otherHome, "snapshots/1.json"), "utf8"));
});

test("std build refuses cloud mode without modifying its pointer or state", (t) => {
  const { home, std: cli } = workspace(t);
  mkdirSync(home);
  writeFileSync(join(home, "state.json"), '{"mode":"cloud","last_seen_version":43}');
  writeFileSync(join(home, "current"), '{"version":43}');
  const result = cli("build", "standards");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cloud mode.*std build --reset-local/u);
  assert.equal(readFileSync(join(home, "state.json"), "utf8"), '{"mode":"cloud","last_seen_version":43}');
  assert.equal(readFileSync(join(home, "current"), "utf8"), '{"version":43}');
  assert.deepEqual(readdirSync(home).sort(), ["current", "state.json"]);
  const explained = cli("why", "synthetic-file.ts");
  assert.equal(explained.status, 1);
  assert.match(explained.stderr, /cloud mode/u);
});

test("std build checks refusal, source reads, and validation before touching activation state", (t) => {
  const { home, standards, std: cli } = workspace(t);
  const missing = cli("build", "missing-standards");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /missing-standards/u);
  assert.equal(existsSync(home), false, "an unreadable source must not create STD_HOME");

  writeFileSync(join(standards, "fixtures.yaml"), "- id: incomplete-fixture\n");
  const invalid = cli("build", "standards");
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /fixtures\.yaml/u);
  assert.equal(existsSync(home), false, "an invalid source must not create STD_HOME");

  mkdirSync(home);
  writeFileSync(join(home, "state.json"), '{"mode":"cloud"}');
  writeFileSync(join(home, "current"), "not a valid pointer");
  const lock = JSON.stringify({ pid: process.pid, at: Date.now() });
  writeFileSync(join(home, "sync.lock"), lock);
  const cloud = cli("build", "missing-standards");
  assert.equal(cloud.status, 1);
  assert.match(cloud.stderr, /cloud mode/u);
  assert.equal(readFileSync(join(home, "sync.lock"), "utf8"), lock);
});

test("std build rechecks mode and version once it holds the lock", (t) => {
  const { cwd, home } = workspace(t);
  const competing = join(cwd, "competing-state.json");
  const build = () => std(cwd, home, ["build", "standards"], "activation-fixture.mjs?publish");

  writeFileSync(competing, '{"mode":"cloud"}');
  const refused = build();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /cloud mode/u);
  assert.deepEqual(readdirSync(home), ["state.json"]);

  writeFileSync(join(home, "state.json"), '{"mode":"local","local_version":1}');
  writeFileSync(competing, '{"mode":"local","local_version":9}');
  const built = build();
  assert.equal(built.status, 0, built.stderr);
  assert.deepEqual(json(join(home, "current")), { version: 10, local: true });
  assert.deepEqual(readdirSync(join(home, "snapshots")), ["10.json"]);
});

test("std build --reset-local explicitly switches modes without deleting cloud files", (t) => {
  const { home, std: cli } = workspace(t);
  mkdirSync(join(home, "snapshots"), { recursive: true });
  writeFileSync(join(home, "state.json"), '{"mode":"cloud","last_seen_version":43}');
  writeFileSync(join(home, "current"), '{"version":43}');
  writeFileSync(join(home, "snapshots/43.json"), "synthetic cloud payload");
  writeFileSync(join(home, "snapshots/43.sig"), "synthetic signature marker");

  const reset = cli("build", "--reset-local");
  assert.equal(reset.status, 0, reset.stderr);
  assert.equal(json(join(home, "state.json")).mode, "local");
  const explained = cli("why", "synthetic-file.ts");
  assert.equal(explained.status, 1);
  assert.match(explained.stderr, /No active local snapshot/u);
  const rebuilt = cli("build", "standards");
  assert.equal(rebuilt.status, 0, rebuilt.stderr);
  assert.deepEqual(json(join(home, "current")), { version: 1, local: true });
  assert.equal(readFileSync(join(home, "snapshots/43.json"), "utf8"), "synthetic cloud payload");
  assert.equal(readFileSync(join(home, "snapshots/43.sig"), "utf8"), "synthetic signature marker");
});

test("std build advances the local version across resets and skips an occupied snapshot number", (t) => {
  const { home, std: cli } = workspace(t);
  const first = cli("build", "standards");
  assert.equal(first.status, 0, first.stderr);
  const previous = readFileSync(join(home, "snapshots/1.json"), "utf8");
  writeFileSync(join(home, "snapshots/2.json"), "do not overwrite this cached version");

  const reset = cli("build", "--reset-local");
  assert.equal(reset.status, 0, reset.stderr);
  const second = cli("build", "standards");
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(json(join(home, "current")), { version: 3, local: true });
  assert.equal(json(join(home, "snapshots/3.json")).version, 3);
  assert.equal(readFileSync(join(home, "snapshots/1.json"), "utf8"), previous);
  assert.equal(readFileSync(join(home, "snapshots/2.json"), "utf8"), "do not overwrite this cached version");

  writeFileSync(join(home, "state.json"), '{"mode":"local"}');
  const third = cli("build", "standards");
  assert.equal(third.status, 0, third.stderr);
  assert.deepEqual(json(join(home, "current")), { version: 4, local: true });
});

test("std build preserves the active local snapshot on failed validation or busy activation", (t) => {
  const { home, standards, std: cli } = workspace(t);
  const first = cli("build", "standards");
  assert.equal(first.status, 0, first.stderr);
  const current = readFileSync(join(home, "current"), "utf8");
  const state = readFileSync(join(home, "state.json"), "utf8");
  const active = readFileSync(join(home, "snapshots/1.json"), "utf8");
  const lock = join(home, "sync.lock");
  writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now() }));
  const busy = cli("build", "standards");
  assert.equal(busy.status, 1);
  assert.match(busy.stderr, /activation.*sync\.lock/u);
  assert.equal(readFileSync(join(home, "current"), "utf8"), current);
  rmSync(lock);

  writeFileSync(join(standards, "fixtures.yaml"), `
- id: bad-expectation
  project: sample-project
  role: main
  path: src/example.ts
  stacks: []
  expect: [not-authored]
`);
  const invalid = cli("build", "standards");
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /bad-expectation.*expect.*not-authored/u);
  assert.equal(readFileSync(join(home, "current"), "utf8"), current);
  assert.equal(readFileSync(join(home, "state.json"), "utf8"), state);
  assert.equal(readFileSync(join(home, "snapshots/1.json"), "utf8"), active);
  assert.deepEqual(readdirSync(join(home, "snapshots")), ["1.json"]);
});

test("std build rolls back its counter and new file when publishing current fails", (t) => {
  const { cwd, home, std: cli } = workspace(t);
  const first = cli("build", "standards");
  assert.equal(first.status, 0, first.stderr);
  const statePath = join(home, "state.json");
  const previousState = '{ "mode": "local", "local_version": 1, "metadata": "keep" }\n';
  writeFileSync(statePath, previousState);
  const previousPointer = readFileSync(join(home, "current"), "utf8");

  const failed = std(cwd, home, ["build", "standards"], "activation-fixture.mjs");
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /synthetic current rename failure/u);
  assert.equal(readFileSync(join(home, "current"), "utf8"), previousPointer);
  assert.equal(readFileSync(statePath, "utf8"), previousState);
  assert.deepEqual(readdirSync(join(home, "snapshots")), ["1.json"]);
  assert.deepEqual(readdirSync(home).sort(), ["current", "snapshots", "state.json"]);
  const retried = cli("build", "standards");
  assert.equal(retried.status, 0, retried.stderr);
  assert.deepEqual(json(join(home, "current")), { version: 2, local: true });
});

test("std build recovers dead-owner and expired locks but preserves unverifiable locks", (t) => {
  const { cwd, home, std: cli } = workspace(t);
  mkdirSync(home);
  const lock = join(home, "sync.lock");
  const owner = spawnSync(process.execPath, ["-e", ""], { cwd, env: { ...process.env, STD_HOME: home } });
  assert.equal(owner.status, 0);
  assert.throws(() => process.kill(owner.pid, 0), { code: "ESRCH" });

  for (const [index, info] of [
    { pid: owner.pid, at: Date.now() },
    { pid: process.pid, at: Date.now() - 121_000 },
  ].entries()) {
    writeFileSync(lock, JSON.stringify(info));
    const recovered = cli("build", "standards");
    assert.equal(recovered.status, 0, recovered.stderr);
    assert.deepEqual(json(join(home, "current")), { version: index + 1, local: true });
    assert.equal(existsSync(lock), false);
  }

  const malformed = JSON.stringify({ pid: 0, at: Date.now() - 121_000 });
  writeFileSync(lock, malformed);
  const refused = cli("build", "standards");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /activation.*sync\.lock/u);
  assert.equal(readFileSync(lock, "utf8"), malformed);
  assert.deepEqual(json(join(home, "current")), { version: 2, local: true });
});

test("std build keeps only five owned unsigned snapshots, always including the active one", (t) => {
  const { cwd, home, std: cli } = workspace(t);
  const first = cli("build", "standards");
  assert.equal(first.status, 0, first.stderr);
  const dir = join(home, "snapshots");
  const local = json(join(dir, "1.json"));
  const protectedFiles = {
    "2.json": JSON.stringify({ ...local, version: 2 }),
    "2.sig": "synthetic signature marker",
    "3.json": JSON.stringify({ ...local, version: 3 }),
    "3.manifest": "synthetic manifest marker",
    "4.json": JSON.stringify({ ...local, version: 4, org: "synthetic-cloud" }),
    "5.json": '{"format":2,"org":"local","version":5}',
    "6.json": "unknown cached data",
  };
  for (const [name, body] of Object.entries(protectedFiles)) writeFileSync(join(dir, name), body);
  const foreign = join(cwd, "synthetic-snapshot-target");
  writeFileSync(foreign, JSON.stringify({ ...local, version: 8 }));
  symlinkSync(foreign, join(dir, "8.json"));
  for (let version = 100; version <= 105; version++) {
    writeFileSync(join(dir, `${version}.json`), JSON.stringify({ ...local, version }));
  }

  const built = cli("build", "standards");
  assert.equal(built.status, 0, built.stderr);
  assert.deepEqual(json(join(home, "current")), { version: 7, local: true });
  assert.deepEqual(readdirSync(dir).sort(),
    [...Object.keys(protectedFiles), "7.json", "8.json", "102.json", "103.json", "104.json", "105.json"].sort());
  for (const [name, body] of Object.entries(protectedFiles)) assert.equal(readFileSync(join(dir, name), "utf8"), body);
  assert.equal(readFileSync(join(dir, "8.json"), "utf8"), readFileSync(foreign, "utf8"));
});

function addRule(standards, id, fields = {}) {
  const file = join(standards, "rules", `${id}.yaml`);
  writeFileSync(file, JSON.stringify({
    when: {}, level: "should", summary: "Example rule.",
    body: "Example guidance.", owner: "fixture-maintainer", review_by: "2099-01-01",
    ...fields,
  }));
}

test("std why matches the file's Git root and uses the project-relative path for a Role's Rules", (t) => {
  const { cwd, standards, std: cli } = workspace(t);
  writeFileSync(join(standards, "projects/root-project.yaml"), `
match: { remotes: [], roots: ["**/root-enrolled"] }
mode: inject
ungated: []
stack_overrides: {}
`);
  mkdirSync(join(cwd, "root-enrolled", ".git"), { recursive: true });
  mkdirSync(join(cwd, "not-enrolled", ".git"), { recursive: true });
  addRule(standards, "sample/scoped", {
    when: { paths: ["src/**/*.ts"], projects: ["root-project"] }, level: "must",
  });
  const built = cli("build", "standards");
  assert.equal(built.status, 0, built.stderr);

  const explained = cli("why", "root-enrolled/src/deep/new.ts", "--role", "fixture-author");
  assert.equal(explained.status, 0, explained.stderr);
  assert.match(explained.stdout, /^std \| root-project \| src\/deep\/new\.ts.*fixture-author.*snapshot 1/mu);
  assert.match(explained.stdout, /^selected must sample\/scoped\b/mu);
  const main = cli("why", "root-enrolled/src/deep/new.ts");
  assert.match(main.stdout, /^dropped must sample\/scoped.*requires Role fixture-author/mu);
  const outside = cli("why", "not-enrolled/src/deep/new.ts");
  assert.equal(outside.status, 0, outside.stderr);
  assert.match(outside.stdout, /EMPTY.*no enrolled project/u);
  assert.doesNotMatch(outside.stdout, /^selected /mu);
});

test("std why matches the same normalized local remote in a checkout and a linked worktree", (t) => {
  const { cwd, standards, std: cli } = workspace(t);
  const git = join(cwd, "checkout", ".git");
  const linked = join(cwd, "branch checkout");
  mkdirSync(join(git, "worktrees/branch"), { recursive: true });
  mkdirSync(linked);
  writeFileSync(join(git, "HEAD"), "ref: refs/heads/main\n");
  writeFileSync(join(git, "config"), `
[remote "origin"]
  url = https://SAMPLE.invalid/demo/project.git/
`);
  writeFileSync(join(linked, ".git"), "gitdir: ../checkout/.git/worktrees/branch\n");
  writeFileSync(join(git, "worktrees/branch/commondir"), "../..\n");
  writeFileSync(join(git, "worktrees/branch/HEAD"), "ref: refs/heads/branch\n");
  addRule(standards, "root-relative", { when: { paths: ["src/**"], projects: ["sample-project"] } });
  const built = cli("build", "standards");
  assert.equal(built.status, 0, built.stderr);

  for (const directory of ["checkout", "branch checkout"]) {
    const explained = cli("why", `${directory}/src/future.ts`);
    assert.equal(explained.status, 0, explained.stderr);
    assert.match(explained.stdout, /^std \| sample-project \| src\/future\.ts.*project match remote/mu);
    assert.match(explained.stdout, /^selected should root-relative\b/mu);
  }
});

test("std why resolves a new file after symlink and parent segments against its physical Git root", (t) => {
  const { cwd, standards, std: cli } = workspace(t);
  const ordinary = join(cwd, "ordinary");
  const enrolled = join(cwd, "enrolled");
  mkdirSync(join(ordinary, ".git"), { recursive: true });
  mkdirSync(join(enrolled, ".git"), { recursive: true });
  mkdirSync(join(enrolled, "subdir"));
  symlinkSync(join(enrolled, "subdir"), join(ordinary, "alias"));
  writeFileSync(join(standards, "projects/root-project.yaml"), JSON.stringify({
    match: { remotes: [], roots: ["**/enrolled"] }, mode: "inject", ungated: [], stack_overrides: {},
  }));
  addRule(standards, "physical-root", { when: { paths: ["src/**"], projects: ["root-project"] } });
  const built = cli("build", "standards");
  assert.equal(built.status, 0, built.stderr);

  const explained = cli("why", "ordinary/alias/../src/not-yet.ts");
  assert.equal(explained.status, 0, explained.stderr);
  assert.match(explained.stdout, /^std \| root-project \| src\/not-yet\.ts/mu);
  assert.match(explained.stdout, /^selected should physical-root\b/mu);
});

function monorepo(t, overrides = {}) {
  const workspaceFiles = workspace(t);
  const { cwd, standards } = workspaceFiles;
  const repo = join(cwd, "monorepo");
  mkdirSync(join(repo, ".git"), { recursive: true });
  writeFileSync(join(standards, "projects/sample-project.yaml"), JSON.stringify({
    match: { remotes: [], roots: ["**/monorepo"] }, mode: "inject", ungated: ["notes/**"],
    stack_overrides: overrides,
  }));
  addRule(standards, "by-stack", { when: { stacks: ["sample-stack"] } });
  return { ...workspaceFiles, repo };
}

test("std why uses the nearest manifest of each detector, not a matching parent manifest", (t) => {
  const { repo, std: cli } = monorepo(t);
  mkdirSync(join(repo, "packages/web"), { recursive: true });
  mkdirSync(join(repo, "packages/text"), { recursive: true });
  writeFileSync(join(repo, "package.json"), '{"dependencies":{"sample-tool":"^2.4.0"}}');
  writeFileSync(join(repo, "packages/web/package.json"), '{"devDependencies":{"sample-tool":"~3.1.0"}}');
  writeFileSync(join(repo, "packages/text/package.json"), "{}");
  writeFileSync(join(repo, "packages/text/example.txt"), "literal alpha and beta\n");
  const built = cli("build", "standards");
  assert.equal(built.status, 0, built.stderr);

  const root = cli("why", "monorepo/src/future.js");
  assert.equal(root.status, 0, root.stderr);
  assert.match(root.stdout, /^selected should by-stack\b/mu);
  assert.match(root.stdout, /sample-stack.*package\.json.*matched/u);
  const web = cli("why", "monorepo/packages/web/src/future.js");
  assert.equal(web.status, 0, web.stderr);
  assert.match(web.stdout, /^dropped should by-stack.*missing stack sample-stack/mu);
  assert.match(web.stdout, /sample-stack.*packages\/web\/package\.json.*not matched/u);
  const text = cli("why", "monorepo/packages/text/src/future.js");
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^selected should by-stack\b/mu);
  assert.match(text.stdout, /sample-stack.*packages\/text\/example\.txt.*matched/u);
});

test("std why treats a nearest manifest over 64 KiB as non-matching without falling back", (t) => {
  const { repo, std: cli } = monorepo(t);
  mkdirSync(join(repo, "packages/large"), { recursive: true });
  const marker = "alpha beta";
  const atLimit = marker + "é".repeat((65536 - marker.length) / 2);
  writeFileSync(join(repo, "example.txt"), marker);
  const nearest = join(repo, "packages/large/example.txt");
  writeFileSync(nearest, atLimit);
  const built = cli("build", "standards");
  assert.equal(built.status, 0, built.stderr);

  const explain = () => cli("why", "monorepo/packages/large/src/future.js");
  assert.match(explain().stdout, /^selected should by-stack\b/mu);
  writeFileSync(nearest, `${atLimit}!`);
  const over = explain();
  assert.equal(over.status, 0, over.stderr);
  assert.match(over.stdout, /^dropped should by-stack.*missing stack/mu);
  assert.match(over.stdout, /packages\/large\/example\.txt.*over 64 KiB/u);
});

test("std why uses the longest directory override, including an empty override", (t) => {
  const { repo, std: cli } = monorepo(t, {
    "packages/web": ["sample-stack"], "packages/web/nested/": [],
  });
  mkdirSync(join(repo, "packages/web/nested"), { recursive: true });
  writeFileSync(join(repo, "packages/web/nested/example.txt"), "alpha beta");
  const built = cli("build", "standards");
  assert.equal(built.status, 0, built.stderr);

  const web = cli("why", "monorepo/packages/web/src/future.js");
  assert.match(web.stdout, /stack override packages\/web\b/u);
  assert.match(web.stdout, /^selected should by-stack\b/mu);
  const nested = cli("why", "monorepo/packages/web/nested/future.js");
  assert.match(nested.stdout, /stack override packages\/web\/nested\b/u);
  assert.match(nested.stdout, /^dropped should by-stack.*missing stack/mu);
  const sibling = cli("why", "monorepo/packages/web-other/future.js");
  assert.doesNotMatch(sibling.stdout, /stack override/u);
  assert.match(sibling.stdout, /^dropped should by-stack.*missing stack/mu);
});

test("std why reports an ungated path without trying to read its manifests", (t) => {
  const { cwd, repo, std: cli } = monorepo(t);
  mkdirSync(join(repo, "notes"));
  const outside = join(cwd, "synthetic-outside-manifest");
  writeFileSync(outside, "alpha beta");
  symlinkSync(outside, join(repo, "notes/example.txt"));
  const built = cli("build", "standards");
  assert.equal(built.status, 0, built.stderr);

  const explained = cli("why", "monorepo/notes/.future.js");
  assert.equal(explained.status, 0, explained.stderr);
  assert.match(explained.stdout, /EMPTY.*ungated by notes\/\*\*/u);
  assert.doesNotMatch(explained.stdout, /^(selected|dropped|indexed|stack) /mu);
});

test("std why preserves literal Rule IDs in Role bindings and explains every candidate disposition", (t) => {
  const { standards, std: cli } = monorepo(t, { example: ["sample-stack"] });
  const profile = join(standards, "agents/fixture-author.yaml");
  writeFileSync(profile, readFileSync(profile, "utf8").replace('rules: ["sample/**"]', 'rules: ["sample/**", "__proto__"]'));
  const when = { paths: ["example/live/**"] };
  addRule(standards, "__proto__", { when, level: "must" });
  addRule(standards, "old-notes", { slot: "notes" });
  addRule(standards, "no-notes", { slot: "notes", when, body: "" });
  addRule(standards, "tie-a", { slot: "style", when });
  addRule(standards, "tie-b", { slot: "style", when });
  const built = cli("build", "standards");
  assert.equal(built.status, 0, built.stderr);

  const target = "monorepo/example/live/future.ts";
  const author = cli("why", target, "--role", "fixture-author");
  assert.equal(author.status, 0, author.stderr);
  assert.match(author.stdout, /^selected must __proto__\b/mu);
  assert.match(author.stdout, /^CONFLICT.*style.*tie-a.*tie-b/mu);
  assert.match(author.stdout, /^disabled should no-notes.*switches off slot/mu);
  assert.match(author.stdout, /^dropped should old-notes.*switched off by no-notes/mu);
  assert.match(author.stdout, /^indexed should sample\/cafe.*no task supplied/mu);
  const main = cli("why", target);
  assert.match(main.stdout, /^dropped must __proto__.*requires Role fixture-author/mu);
});

test("std brief renders the coder orders assignment byte for byte", (t) => {
  const { cwd, std: cli } = workspace(t);
  const repo = join(cwd, "corpus-acme-repo");
  cpSync(join(root, "fixtures/corpus-acme-repo"), repo, { recursive: true });
  mkdirSync(join(repo, ".git"));
  const built = cli("build", join(root, "fixtures/corpus-acme"));
  assert.equal(built.status, 0, built.stderr);

  const brief = cli("brief", "--role", "coder", "--task",
    "implement cursor paging in app/api/orders.py, add tests", "corpus-acme-repo/app/api/orders.py");
  assert.equal(brief.status, 0, brief.stderr);
  assert.equal(brief.stderr, "");
  assert.deepEqual(Buffer.from(brief.stdout), readFileSync(join(root, "fixtures/briefs/coder-orders.txt")));
});

test("std brief summarizes target paths without losing scope on the undisplayed paths", (t) => {
  const { standards, std: cli } = monorepo(t, { example: ["sample-stack"], db: [] });
  addRule(standards, "db-scoped", { when: { paths: ["db/**"] } });
  addRule(standards, "cross-target", { when: { paths: ["db/**"], stacks: ["sample-stack"] } });
  const built = cli("build", "standards");
  assert.equal(built.status, 0, built.stderr);

  const brief = cli("brief", "--role", "fixture-author", "--task", "Try a change.",
    ...["example/first.ts", "other/second.ts", "example/third.ts", "db/fourth.ts", "docs/fifth.ts"]
      .map((path) => `monorepo/${path}`));
  assert.equal(brief.status, 0, brief.stderr);
  assert.match(brief.stdout.split("\n")[0],
    /paths example\/first\.ts, other\/second\.ts, example\/third\.ts \(\+2 more\)$/u);
  assert.match(brief.stdout, /^\[should db-scoped@/mu);
  assert.match(brief.stdout, /^\[should by-stack@/mu);
  assert.doesNotMatch(brief.stdout, /\[should cross-target@/u);
});

test("std brief without target paths detects the cwd stack without path-scoping Rules", (t) => {
  const { home, repo, standards, std: cli } = monorepo(t);
  const cwd = join(repo, "nested");
  mkdirSync(cwd);
  writeFileSync(join(cwd, "package.json"), '{"dependencies":{"sample-tool":"2.4.0"}}');
  addRule(standards, "path-only", { when: { paths: ["**"] } });
  addRule(standards, "default-task", { tasks: ["exercise"] });
  const built = cli("build", "standards");
  assert.equal(built.status, 0, built.stderr);

  const brief = std(cwd, home, ["brief", "--role", "fixture-author", "--task", "Reconcile priorities."]);
  assert.equal(brief.status, 0, brief.stderr);
  assert.match(brief.stdout, /^.*task exercise \| paths none$/mu);
  assert.match(brief.stdout, /^STACK sample-stack 2\.4\.0: Use the sample tooling\.$/mu);
  assert.match(brief.stdout, /^\[should by-stack@/mu);
  assert.match(brief.stdout, /^\[should default-task@/mu);
  assert.doesNotMatch(brief.stdout, /\[should path-only@/u);
});
