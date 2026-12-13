import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const entry = fileURLToPath(new URL(process.env.STD_TEST_SOURCE === "1"
  ? "../src/cli.ts" : "../../../plugin/dist/std.mjs", import.meta.url));

function workspace(t) {
  const cwd = join(root, "node_modules", `.std-workflow-fixture-${randomUUID()}`);
  const home = join(cwd, "std-home");
  const standards = join(cwd, "standards");
  const repo = join(cwd, "corpus-acme-repo");
  mkdirSync(cwd);
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync(join(root, "fixtures/corpus-acme"), standards, { recursive: true });
  cpSync(join(root, "fixtures/corpus-acme-repo"), repo, { recursive: true });
  mkdirSync(join(repo, ".git"));
  const run = (args, directory = cwd) => {
    const result = spawnSync(process.execPath, [entry, ...args], {
      cwd: directory, encoding: "utf8", env: { PATH: process.env.PATH, STD_HOME: home },
    });
    assert.ifError(result.error);
    return result;
  };
  return { cwd, home, standards, repo, run };
}

function success(result) {
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function filesIn(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
}

function addRule(standards, id, fields) {
  const path = join(standards, "rules", `${id}.yaml`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({
    when: {}, level: "should", summary: `Fixture ${id}.`, body: `Full body of ${id}.`,
    owner: "fixture-maintainer", review_by: "2099-01-01", ...fields,
  }));
}

test("std workflow prepare stages the golden Brief and a reproducible, verifiable bundle", (t) => {
  const { cwd, home, standards, repo, run } = workspace(t);
  success(run(["build", standards]));
  const task = "implement cursor paging in app/api/orders.py, add tests";
  const assignment = ["--role", "coder", "--task", task];
  success(run(["workflow", "prepare", "--dest", "first", ...assignment, "corpus-acme-repo/app/api/orders.py"]));
  success(run(["workflow", "prepare", "--dest", join(cwd, "second"), ...assignment, join(repo, "app/api/orders.py")], repo));

  const first = join(cwd, "first");
  const second = join(cwd, "second");
  const files = filesIn(first);
  assert.deepEqual(files, ["BRIEF.md", "REFERENCES.md", "RUNBOOK.md", "asset-inventory.json", "bundle.json"]);
  assert.deepEqual(filesIn(second), files);
  for (const path of files) assert.deepEqual(readFileSync(join(first, path)), readFileSync(join(second, path)), path);
  const brief = readFileSync(join(first, "BRIEF.md"));
  assert.deepEqual(brief, readFileSync(join(root, "fixtures/briefs/coder-orders.txt")));
  assert.deepEqual(brief, Buffer.from(success(run(["brief", ...assignment, "corpus-acme-repo/app/api/orders.py"]))));
  const runbook = readFileSync(join(first, "RUNBOOK.md"));
  const reviewed = readFileSync(join(root, "docs/portable-workflow-assets.json"));
  assert.deepEqual(readFileSync(join(first, "asset-inventory.json")), reviewed);
  assert.match(runbook.toString(), /## Plan\n[\s\S]*## Implement and verify\n[\s\S]*## Independently review\n/u);
  assert.match(runbook.toString(), /handoff\.round \+ 1` in both the implementation submission and its\s+verification file/u);
  const manifest = JSON.parse(readFileSync(join(first, "bundle.json"), "utf8"));
  assert.deepEqual(manifest, {
    format: 1,
    assignment: { project: "acme-api", role: "coder", task, paths: ["app/api/orders.py"] },
    snapshot: { org: "local", version: 1, format: 2, sha256: sha256(readFileSync(join(home, "snapshots/1.json"))) },
    runbook: { revision: 3, path: "RUNBOOK.md", sha256: sha256(runbook) },
    brief: { path: "BRIEF.md", sha256: sha256(brief) },
    inventory: { path: "asset-inventory.json", sha256: sha256(reviewed) },
    artifacts: [{ path: "REFERENCES.md", sha256: sha256(readFileSync(join(first, "REFERENCES.md"))) }],
  });
});

test("prepare accepts the editor download and preserves client preferences without changing the Brief", (t) => {
  const { cwd, standards, repo, run } = workspace(t);
  success(run(["build", standards]));
  const task = "implement cursor paging in app/api/orders.py, add tests";
  const config = {
    format: 1, name: "Orders handoff",
    assignment: { role: "coder", task, paths: ["app/api/orders.py"] },
    clients: { plan: "copilot-cli", implement: "claude-code", review: "claude-code" },
  };
  const downloaded = join(cwd, "muster-workflow.json");
  writeFileSync(downloaded, JSON.stringify(config));
  const dest = join(cwd, "configured");
  // Paths in a downloaded definition are relative to the repository, not the working directory.
  success(run(["workflow", "prepare", "--dest", dest, "--config", downloaded], join(repo, "app")));
  const staged = readFileSync(join(dest, "workflow-config.json"));
  assert.deepEqual(JSON.parse(staged), config);
  const manifest = JSON.parse(readFileSync(join(dest, "bundle.json")));
  assert.deepEqual(manifest.artifacts.find(({ path }) => path === "workflow-config.json"),
    { path: "workflow-config.json", sha256: sha256(staged) });
  assert.deepEqual(readFileSync(join(dest, "BRIEF.md")), readFileSync(join(root, "fixtures/briefs/coder-orders.txt")));
  assert.match(success(run(["workflow", "start", "--bundle", dest, "--run", "configured-run",
    "--inventory", join(dest, "asset-inventory.json")])), /Next step: plan/u);

  const invalidDest = join(cwd, "not-created");
  const ambiguous = run(["workflow", "prepare", "--dest", invalidDest, "--config", downloaded, "--role", "main"], repo);
  assert.equal(ambiguous.status, 1);
  assert.match(ambiguous.stderr, /--config.*(?:role|assignment)/u);
  writeFileSync(downloaded, JSON.stringify({ ...config, assignment: { ...config.assignment, paths: ["../elsewhere"] } }));
  const invalid = run(["workflow", "prepare", "--dest", invalidDest, "--config", downloaded], repo);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /assignment\.paths/u);
  assert.equal(existsSync(invalidDest), false);
});

test("references include only supplemental Rules and referenced Kit bytes from the active snapshot", (t) => {
  const { cwd, standards, repo, run } = workspace(t);
  const profile = join(standards, "agents/coder.yaml");
  writeFileSync(profile, readFileSync(profile, "utf8").replace("rules: []", "rules: [reference/role-bound]"));
  const project = join(standards, "projects/acme-api.yaml");
  writeFileSync(project, readFileSync(project, "utf8").replace("ungated: []", 'ungated: ["app/generated/**"]'));
  const when = { paths: ["app/api/**"], stacks: ["fastapi"] };
  addRule(standards, "reference/role-bound", { when, keywords: ["cursor"] });
  addRule(standards, "reference/slot-base", { slot: "style" });
  addRule(standards, "reference/slot-api", { when, slot: "style" });
  addRule(standards, "reference/generated", { when: { paths: ["app/generated/**"] } });
  addRule(standards, "reference/missing-stack", { when: { paths: ["app/api/**"], stacks: ["sqlalchemy"] } });

  const kitPath = "kits/pagination/files/nested/example\u2028chapter\u2029title.txt";
  const authoredFile = join(standards, kitPath);
  mkdirSync(dirname(authoredFile), { recursive: true });
  const kit = join(standards, "kits/pagination/kit.yaml");
  writeFileSync(kit, readFileSync(kit, "utf8").replace("files: []", 'files: [{path: "nested/example\\u2028chapter\\u2029title.txt"}]'));
  const kitBytes = Buffer.from("e\u0301 😀 \t\r\nsecond line\rfinal line", "utf8");
  writeFileSync(authoredFile, kitBytes);
  success(run(["build", standards]));
  writeFileSync(authoredFile, "This newer authored copy has not been activated.");

  function prepare(name, role, task, ...paths) {
    const dest = join(cwd, name);
    success(run(["workflow", "prepare", "--dest", dest, "--role", role, "--task", task, ...paths], repo));
    return {
      dest,
      refs: readFileSync(join(dest, "REFERENCES.md"), "utf8"),
      manifest: JSON.parse(readFileSync(join(dest, "bundle.json"), "utf8")),
    };
  }
  const matching = prepare("matching", "coder", "add cursor paging and tests", "app/generated/new.py", "app/api/orders.py");
  assert.deepEqual(matching.manifest.assignment.paths, ["app/generated/new.py", "app/api/orders.py"]);
  assert.match(matching.refs, /rule:reference\/role-bound@[0-9a-f]{12}\n\nFull body of reference\/role-bound\./u);
  assert.match(matching.refs, /Full body of reference\/slot-api\./u);
  assert.doesNotMatch(matching.refs, /reference\/(?:slot-base|generated|missing-stack)|rule:api\/cursor-pagination/u);
  assert.match(matching.refs, /kit:pagination@[0-9a-f]{12}/u);
  assert.ok(matching.refs.includes(kitPath));
  assert.deepEqual(readFileSync(join(matching.dest, kitPath)), kitBytes);
  assert.deepEqual(matching.manifest.artifacts.find(({ path }) => path === kitPath), { path: kitPath, sha256: sha256(kitBytes) });
  assert.match(success(run(["workflow", "start", "--bundle", matching.dest, "--run", "matching-run",
    "--inventory", join(matching.dest, "asset-inventory.json")], cwd)), /Next step: plan/u);

  const noTaskMatch = prepare("different-task", "coder", "rename a field", "app/api/orders.py");
  assert.doesNotMatch(noTaskMatch.refs, /reference\/role-bound/u);
  const noRoleMatch = prepare("different-role", "main", "add cursor paging", "app/api/orders.py");
  assert.doesNotMatch(noRoleMatch.refs, /reference\/role-bound/u);
  const noPathMatch = prepare("different-path", "main", "add cursor paging", "docs/example.md");
  assert.match(noPathMatch.refs, /Full body of reference\/slot-base\./u);
  assert.doesNotMatch(noPathMatch.refs, /reference\/slot-api|kit:pagination/u);
  assert.ok(!filesIn(noPathMatch.dest).includes(kitPath));
});

test("references retain the body of a selected must with no ID in the overflowed Brief", (t) => {
  const { cwd, standards, repo, run } = workspace(t);
  const profile = join(standards, "agents/coder.yaml");
  writeFileSync(profile, readFileSync(profile, "utf8").replace("brief_cap: 6000", "brief_cap: 380"));
  const added = [];
  for (let index = 0; index < 16; index++) {
    const id = `overflow/${String(index).padStart(2, "0")}-${"fixture".repeat(10)}`;
    const body = `Required action number ${index}.`;
    added.push({ id, body });
    addRule(standards, id, { level: "must", summary: "Overflow fixture.", body });
  }
  success(run(["build", standards]));
  const dest = join(cwd, "overflow");
  success(run(["workflow", "prepare", "--dest", dest, "--role", "coder", "--task", "add a test", "app/api/orders.py"], repo));
  const brief = readFileSync(join(dest, "BRIEF.md"), "utf8");
  const refs = readFileSync(join(dest, "REFERENCES.md"), "utf8");
  assert.match(brief, /more must rules: pull path/u);
  const omitted = added.filter(({ id }) => !brief.includes(id));
  assert.ok(omitted.length > 0);
  for (const { id, body } of omitted) {
    assert.ok(refs.includes(`rule:${id}@`), id);
    assert.ok(refs.includes(body), id);
  }
  assert.doesNotMatch(brief, /^- kit:/mu);
  assert.doesNotMatch(refs, /kit:pagination/u);
});

test("workflow prepare leaves no bundle without an active snapshot or a portable enrolled scope", (t) => {
  const { cwd, home, standards, repo, run } = workspace(t);
  const outsider = join(cwd, "unenrolled");
  mkdirSync(join(outsider, ".git"), { recursive: true });
  const dest = join(cwd, "missing-bundle");
  const args = ["workflow", "prepare", "--dest", dest, "--role", "coder", "--task", "try an example"];
  const missingSnapshot = run([...args, "app/api/orders.py"], repo);
  assert.equal(missingSnapshot.status, 1);
  assert.match(missingSnapshot.stderr, /No active local snapshot.*std build/u);
  assert.equal(existsSync(home), false, "prepare must not create local state");
  assert.equal(existsSync(dest), false);

  success(run(["build", standards]));
  const unenrolled = run([...args, "example.py"], outsider);
  assert.equal(unenrolled.status, 1);
  assert.match(unenrolled.stderr, /no enrolled project.*enrolled repository/u);
  assert.equal(existsSync(dest), false);

  const crossRepository = run([...args, "app/api/orders.py", join(outsider, "example.py")], repo);
  assert.equal(crossRepository.status, 1);
  assert.match(crossRepository.stderr, /target paths.*same enrolled repository/u);
  assert.equal(existsSync(dest), false);

  const nonportable = run([...args, "app/api/non:portable.py"], repo);
  assert.equal(nonportable.status, 1);
  assert.match(nonportable.stderr, /Unsafe target path.*non:portable\.py/u);
  assert.equal(existsSync(dest), false);
});

test("workflow prepare refuses unsafe staging destinations without changing existing files", (t) => {
  const { cwd, standards, run } = workspace(t);
  success(run(["build", standards]));
  const existing = join(cwd, "existing");
  mkdirSync(existing);
  writeFileSync(join(existing, "RUNBOOK.md"), "Unrelated synthetic file.\n");
  symlinkSync(existing, join(cwd, "alias"), "dir");

  for (const dest of ["existing", "existing/../unsafe", "alias", "alias/nested", "missing/nested"]) {
    const result = run(["workflow", "prepare", "--dest", dest, "--role", "coder", "--task", "try an example",
      "corpus-acme-repo/app/api/orders.py"]);
    assert.equal(result.status, 1, dest);
    assert.match(result.stderr, /Export (?:destination|parent)/u);
  }
  assert.deepEqual(readdirSync(existing), ["RUNBOOK.md"]);
  assert.equal(readFileSync(join(existing, "RUNBOOK.md"), "utf8"), "Unrelated synthetic file.\n");
  assert.equal(existsSync(join(cwd, "unsafe")), false);
  assert.equal(existsSync(join(cwd, "missing")), false);
});
