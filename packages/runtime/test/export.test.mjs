import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const entry = fileURLToPath(new URL(process.env.STD_TEST_SOURCE === "1"
  ? "../src/cli.ts" : "../../../plugin/dist/std.mjs", import.meta.url));

function workspace(t, corpus = "golden/standards") {
  const cwd = join(root, "node_modules", `.std-export-fixture-${randomUUID()}`);
  const fakeHome = join(cwd, "user-home");
  const home = join(cwd, "std-home");
  const standards = join(cwd, "standards");
  mkdirSync(cwd);
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(fakeHome);
  cpSync(join(root, "fixtures", corpus), standards, { recursive: true });
  const run = (args, cache = home, directory = cwd) => {
    const result = spawnSync(process.execPath, [entry, ...args], {
      cwd: directory, encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: fakeHome, USERPROFILE: fakeHome, STD_HOME: cache,
        CLAUDE_CONFIG_DIR: join(fakeHome, ".claude") },
    });
    assert.ifError(result.error);
    return result;
  };
  return { cwd, home, standards, run };
}

function success(result) {
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function snapshot(home) {
  return JSON.parse(readFileSync(join(home, "snapshots/1.json"), "utf8"));
}

function filesIn(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
}

function addRule(standards, id, fields) {
  writeFileSync(join(standards, "rules", `${id}.yaml`), JSON.stringify({
    when: {}, level: "should", summary: "Example rule.", body: `Synthetic guidance for ${id}.`,
    owner: "fixture-maintainer", review_by: "2099-01-01", ...fields,
  }));
}

function acme(t) {
  const space = workspace(t, "corpus-acme");
  const repo = join(space.cwd, "corpus-acme-repo");
  cpSync(join(root, "fixtures/corpus-acme-repo"), repo, { recursive: true });
  mkdirSync(join(repo, ".git"));
  return { ...space, repo };
}

test("std export --dir rebuilds all seven authored kinds without changing digests or Kit bytes", (t) => {
  const { cwd, home, standards, run } = workspace(t);
  const kitFile = "kits/starter/files/nested/example.txt";
  const bytes = Buffer.from("e\u0301 😀 \t\r\nsecond line\rfinal line", "utf8");
  writeFileSync(join(standards, kitFile), bytes);
  success(run(["build", standards]));
  const original = snapshot(home);
  const dest = join(cwd, "exported-source");
  success(run(["export", "--dir", dest]));
  assert.deepEqual(readdirSync(dest).sort(), [
    "agents", "fixtures.yaml", "kits", "projects", "rules", "settings.yaml", "stacks",
  ]);
  assert.deepEqual(readFileSync(join(dest, kitFile)), bytes);
  // Rebuild uses strict authored schemas, so leaked compiled fields are rejected.
  const rebuiltHome = join(cwd, "rebuilt-home");
  success(run(["build", dest], rebuiltHome));
  assert.deepEqual(snapshot(rebuiltHome), original);
  assert.deepEqual(readdirSync(join(home, "snapshots")), ["1.json"]);
});

test("std export --dir writes Skills and Templates back byte for byte", (t) => {
  const { cwd, home, standards, run } = workspace(t);
  const files = {
    "skills/create-pr/SKILL.md": "---\nname: Create a pull request\ndescription: Use when a step opens the pull request.\n---\n\n" +
      "# Create a pull request\n\nPush one new branch, then open the pull request.\n",
    "templates/pr-description.md": "---\nname: Pull request description\ndescription: The pull request description.\n---\n\n" +
      "## Summary\n\n## Why\n\n## How it was tested\n\n## Risks\n",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(standards, path, ".."), { recursive: true });
    writeFileSync(join(standards, path), text);
  }
  success(run(["build", standards]));
  const original = snapshot(home);
  assert.equal(original.format, 4);
  const dest = join(cwd, "exported-source");
  success(run(["export", "--dir", dest]));
  for (const [path, text] of Object.entries(files)) assert.equal(readFileSync(join(dest, path), "utf8"), text, path);
  const rebuiltHome = join(cwd, "rebuilt-home");
  success(run(["build", dest], rebuiltHome));
  assert.deepEqual(snapshot(rebuiltHome), original);
});

test("std export --dir writes Commands back byte for byte", (t) => {
  const { cwd, home, standards, run } = workspace(t);
  const path = "commands/review-pr.md";
  const text = "---\nname: Review a pull request\ndescription: Review a pull request against the team standards.\n" +
    'argument_hint: "[pr-number]"\n---\n\nReview pull request $ARGUMENTS.\n';
  mkdirSync(join(standards, "commands"));
  writeFileSync(join(standards, path), text);
  success(run(["build", standards]));
  const original = snapshot(home);
  assert.equal(original.format, 6);
  assert.equal(original.min_runtime, "0.0.5");
  // This std reads the snapshots it builds.
  const version = success(run(["--version"])).trim();
  assert.ok(version.localeCompare(original.min_runtime, "en", { numeric: true }) >= 0, `${version} reads ${original.min_runtime}`);
  const dest = join(cwd, "exported-source");
  success(run(["export", "--dir", dest]));
  assert.equal(readFileSync(join(dest, path), "utf8"), text);
  const rebuiltHome = join(cwd, "rebuilt-home");
  success(run(["build", dest], rebuiltHome));
  assert.deepEqual(snapshot(rebuiltHome), original);

  const lean = join(cwd, "lean");
  success(run(["export", "--native-lean", lean]));
  assert.equal(readFileSync(join(lean, ".claude/commands/review-pr.md"), "utf8"),
    '---\ndescription: Review a pull request against the team standards.\nargument-hint: "[pr-number]"\n---\n\n' +
    "Review pull request $ARGUMENTS.\n");
});

test("authored export preserves the Fixture prompt at the task-matching cutoff", (t) => {
  const { cwd, home, standards, run } = workspace(t);
  // Trimming the first line would bring the keyword inside the 8,000-character window.
  const task = `${" ".repeat(8000)}\nExercise a sample.`;
  writeFileSync(join(standards, "fixtures.yaml"), JSON.stringify([{
    id: "sample-at-cutoff", project: "sample-project", role: "fixture-author", path: "example/input.txt",
    stacks: ["sample-stack"], task, expect: [], absent: ["sample/cafe"],
  }]));
  success(run(["build", standards]));
  const dest = join(cwd, "exported-fixture");
  success(run(["export", "--dir", dest]));
  const rebuiltHome = join(cwd, "rebuilt-home");
  success(run(["build", dest], rebuiltHome));
  assert.equal(snapshot(rebuiltHome).fixtures[0].task, task);
  assert.equal(snapshot(rebuiltHome).fixtures[0].digest, snapshot(home).fixtures[0].digest);
});

test("std build rejects a non-UTF-8 Kit payload instead of silently replacing its bytes", (t) => {
  const { home, standards, run } = workspace(t);
  writeFileSync(join(standards, "kits/starter/files/snippet.txt"), Buffer.from([0x61, 0xff, 0x62]));
  const result = run(["build", standards]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /kits\/starter\/files\/snippet\.txt.*UTF-8/u);
  assert.equal(existsSync(home), false);
});

test("directory exports refuse existing destinations and symlinked ancestors without touching their contents", (t) => {
  const { cwd, standards, run } = workspace(t);
  success(run(["build", standards]));
  const existing = join(cwd, "existing");
  mkdirSync(existing);
  writeFileSync(join(existing, "CLAUDE.md"), "leave these synthetic instructions alone\n");
  symlinkSync(existing, join(cwd, "alias"), "dir");

  for (const destination of ["alias/nested", "alias", "existing", "existing/../new-export"]) {
    const result = run(["export", "--dir", destination]);
    assert.equal(result.status, 1, `${destination} must be refused`);
    assert.match(result.stderr, /export destination|export parent/iu);
  }
  assert.deepEqual(readdirSync(existing), ["CLAUDE.md"]);
  assert.equal(readFileSync(join(existing, "CLAUDE.md"), "utf8"), "leave these synthetic instructions alone\n");
  assert.equal(existsSync(join(cwd, "new-export")), false);
});

test("authored export preflights unsafe and conflicting Kit output paths before creating its destination", (t) => {
  const { cwd, home, standards, run } = workspace(t);
  success(run(["build", standards]));
  const dest = join(cwd, "invalid-export");
  for (const [path, error] of [
    ["nested", /conflicting export path/iu], // Directory needed by nested/example.txt.
    ["SNIPPET.txt", /conflicting export path/iu],
    ["snippet.txt", /conflicting export path/iu],
    ["../escape.txt", /unsafe export path/iu],
    ["/escape.txt", /unsafe export path/iu],
    ["C:\\escape.txt", /unsafe export path/iu],
    ["odd\uD800.txt", /unsafe export path/iu],
  ]) {
    const active = snapshot(home);
    const kit = active.items.find(({ kind }) => kind === "kit");
    const originalFiles = kit.files.slice(0, 2);
    kit.files = [...originalFiles, { ...originalFiles[0], path }];
    writeFileSync(join(home, "snapshots/1.json"), JSON.stringify(active));

    const result = run(["export", "--dir", dest]);
    assert.equal(result.status, 1, `must refuse ${path}`);
    assert.equal(existsSync(dest), false, `must not write partial output for ${path}`);
    assert.match(result.stderr, error);
  }
});

test("scoped native rules match offline why's selected IDs and ranking without broadening empty scope", (t) => {
  const { cwd, home, standards, repo, run } = acme(t);
  const profile = join(standards, "agents/coder.yaml");
  writeFileSync(profile, readFileSync(profile, "utf8").replace("rules: []", "rules: [api/role-specific]"));
  const project = join(standards, "projects/acme-api.yaml");
  writeFileSync(project, readFileSync(project, "utf8").replace("ungated: []", 'ungated: ["app/generated/**"]'));
  const when = { paths: ["app/api/**"] };
  addRule(standards, "api/role-specific", { when });
  addRule(standards, "api/plain", { when, slot: "style" });
  addRule(standards, "api/preferred", { when: { ...when, stacks: ["fastapi"] }, slot: "style" });
  mkdirSync(join(repo, "app/api/isolated"));
  writeFileSync(join(repo, "app/api/isolated/pyproject.toml"), "# No synthetic stack here.\n");
  const outside = join(cwd, "unenrolled");
  mkdirSync(join(outside, ".git"), { recursive: true });
  success(run(["build", standards]));

  const fixture = snapshot(home).fixtures[0];
  for (const [index, [directory, path, role, stacks, expected, emptyReason]] of [
    [repo, fixture.path, fixture.role, ["fastapi", "python"],
      ["python/tooling", "acme-api/http-errors", "api/role-specific", "api/preferred"]],
    [repo, fixture.path, "main", ["fastapi", "python"], ["python/tooling", "acme-api/http-errors", "api/preferred"]],
    [repo, "app/api/isolated/new.py", "coder", [], ["api/plain", "api/role-specific"]],
    [repo, "app/generated/new.py", "coder", [], [], "ungated by app/generated/**"],
    [outside, "app/api/new.py", "coder", [], [], "no enrolled project"],
  ].entries()) {
    const target = join(directory, path);
    const roleArg = role === "main" ? [] : ["--role", role];
    const why = success(run(["why", target, ...roleArg]));
    const selected = [...why.matchAll(/^selected \w+ (\S+) —/gmu)].map(([, id]) => id);
    assert.deepEqual(selected, expected);
    const dest = join(cwd, `scoped-${index}`);
    const exported = JSON.parse(success(run(["export", "--native-rules", dest, "--path", target, ...roleArg])));
    assert.deepEqual(exported.scope, {
      project: directory === repo ? "acme-api" : null, path: directory === repo ? path : target,
      role, stacks, ...(emptyReason ? { emptyReason } : {}),
    });
    assert.deepEqual(exported.rules, selected);
    assert.deepEqual(filesIn(dest), expected.map((id) => `.claude/rules/${id}.md`).sort());
    if (index === 0) {
      assert.match(why, /^indexed must api\/cursor-pagination.*no task supplied/mu);
      const markdown = readFileSync(join(dest, ".claude/rules/acme-api/http-errors.md"), "utf8");
      assert.match(markdown, /^---\npaths:\n  - app\/api\/\*\*\n---\n/u);
      assert.match(markdown, /Handlers raise ApiError/u);
    }
  }

  const dest = join(cwd, "unfiltered");
  const all = JSON.parse(success(run(["export", "--native-rules", dest])));
  assert.equal(all.scope, null);
  assert.ok(all.rules.includes("api/cursor-pagination"), "an explicitly unfiltered export includes task-gated Rules");
  assert.deepEqual(filesIn(dest), snapshot(home).items.filter(({ kind }) => kind === "rule")
    .map(({ id }) => `.claude/rules/${id}.md`).sort());
});

test("native lean stages each Rule once with shared context and four thin Role files, not injection config", (t) => {
  const { cwd, home, standards, run } = acme(t);
  for (const role of ["reviewer", "tester", "docs", "skipped"]) {
    writeFileSync(join(standards, `agents/${role}.yaml`), JSON.stringify({
      instructions: "This long standing instruction is not part of a thin Role file.",
      done: [], rules: [], kits: [], brief_cap: 6000, skip: role === "skipped",
      native: { description: `Synthetic ${role}: reviews an example.`, model: "inherit", omit_claude_md: false,
        ...(role === "reviewer" ? { effort: "high" } : {}) },
    }));
  }
  addRule(standards, "empty-paths", { when: { paths: [] } });
  addRule(standards, "blank-advisory", { body: "" });
  success(run(["build", standards]));
  const compiled = snapshot(home);
  assert.equal(compiled.format, 3);
  assert.equal(compiled.min_runtime, "0.0.2");
  // This std reads the snapshots it builds.
  const version = success(run(["--version"])).trim();
  assert.ok(version.localeCompare(compiled.min_runtime, "en", { numeric: true }) >= 0, `${version} reads ${compiled.min_runtime}`);
  const dest = join(cwd, "lean");
  success(run(["export", "--native-lean", dest]));
  const skillFile = ".claude/skills/team-standards/SKILL.md";
  const ruleIds = ["acme-api/http-errors", "api/bulk-import", "api/cursor-pagination", "sql/query-style"];
  const roles = ["coder", "docs", "reviewer", "tester"];
  const paths = filesIn(dest);
  assert.deepEqual(paths, [
    skillFile, ...ruleIds.map((id) => `.claude/rules/${id}.md`), ...roles.map((id) => `.claude/agents/${id}.md`),
  ].sort());
  const contents = new Map(paths.map((path) => [path, readFileSync(join(dest, path), "utf8")]));
  for (const { id, body, when } of snapshot(home).items.filter(({ kind }) => kind === "rule")) {
    const marker = body || `## should ${id}\n`;
    const locations = [...contents].flatMap(([path, text]) => Array(text.split(marker).length - 1).fill(path));
    assert.deepEqual(locations, [when.paths?.length ? `.claude/rules/${id}.md` : skillFile], id);
  }

  const skill = contents.get(skillFile);
  assert.match(skill, /^---\nname: team-standards\n/u);
  assert.match(skill, /Stack: fastapi[\s\S]*FastAPI 0.115 uses Pydantic v2 models\./u);
  assert.match(skill, /Stack: python[\s\S]*Python 3.12: uv for packages/u);
  assert.match(skill, /Project: acme-api[\s\S]*test: uv run pytest -q/u);
  assert.match(skill, /folders: app\/api = HTTP handlers only/u);
  assert.match(skill, /do not touch: .*migrations\/versions/u);
  assert.doesNotMatch(skill, /disable-model-invocation|inject_on_read/u);
  for (const role of roles) {
    const agent = contents.get(`.claude/agents/${role}.md`);
    assert.match(agent, new RegExp(`^---\\nname: ${role}\\n`, "u"));
    assert.match(agent, /^skills: \[team-standards\]$/mu);
    assert.match(agent, /^omitClaudeMd: true$/mu);
    assert.doesNotMatch(agent, /hooks:|mcpServers:|permissionMode:|standing instruction/u);
    if (role === "reviewer") assert.match(agent, /^effort: high$/mu);
    else assert.doesNotMatch(agent, /^effort:/mu);
  }
});

test("CLAUDE.md fallback is static stdout with every must body, including task-gated Rules", (t) => {
  const { cwd, home, standards, run } = acme(t);
  success(run(["build", standards]));
  const before = filesIn(cwd);
  const markdown = success(run(["export", "--claude-md"]));
  const musts = snapshot(home).items.filter((item) => item.kind === "rule" && item.level === "must");
  assert.ok(musts.some(({ keywords }) => keywords?.length));
  for (const { id, body } of musts) assert.ok(markdown.includes(body), `must include all of ${id}`);
  assert.match(markdown, /FastAPI 0.115 uses Pydantic v2 models\./u);
  assert.match(markdown, /test: uv run pytest -q/u);
  assert.doesNotMatch(markdown, /\bpull\b|team-standards\/SKILL\.md/u);
  assert.deepEqual(filesIn(cwd), before);
});

test("the explicit CLAUDE.md pull hint is one line of at most 200 characters without activation", (t) => {
  const { cwd, home, run } = workspace(t);
  const before = filesIn(cwd);
  const [line, ...rest] = success(run(["export", "--claude-md-line"])).split("\n");
  assert.deepEqual(rest, [""]);
  assert.match(line, /\bpull\b.*\bpath\b.*\btask\b/u);
  assert.ok([...line].length <= 200);
  assert.deepEqual(filesIn(cwd), before);
  assert.equal(existsSync(home), false);
});

test("export rejects conflicting destinations and invalid scope before writing anything", (t) => {
  const { cwd, home, standards, run } = workspace(t);
  success(run(["build", standards]));
  const before = filesIn(cwd);
  for (const args of [
    ["--dir", "one", "--dir", "two"],
    ["--dir", "one", "--native-rules", "two"],
    ["--native-lean", "one", "--path", "example/input.txt"],
    ["--native-rules", "one", "--role", "fixture-author"],
    ["--claude-md", "--claude-md-line"],
  ]) {
    const result = run(["export", ...args]);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /Usage: std export/u);
  }
  assert.deepEqual(filesIn(cwd), before);
  assert.equal(existsSync(join(cwd, "one")), false);
  assert.equal(existsSync(join(cwd, "two")), false);
  assert.deepEqual(readdirSync(join(home, "snapshots")), ["1.json"]);
  const help = success(run(["export", "--help"]));
  assert.match(help, /fresh staging directory/u);
  assert.match(help, /same offline context as.*std why/u);
  assert.match(help, /Installed native rules.*not dynamic/u);
});

test("doctor warns once for a duplicate native rule body beneath the repo root and ignores symlinks", (t) => {
  const { cwd, home, standards, repo, run } = acme(t);
  addRule(standards, "keep-off", { body: "" });
  success(run(["build", standards]));
  const { body } = snapshot(home).items.find(({ id }) => id === "api/cursor-pagination");
  const rules = join(repo, ".claude/rules");
  mkdirSync(join(rules, "nested"), { recursive: true });
  writeFileSync(join(rules, "nested/copied.md"), `---\r\npaths: [app/api/**]\r\n---\r\n\r\n${body}\r\n`);
  writeFileSync(join(rules, "different.md"), `---\nAdditional synthetic guidance.\n---\n\n${body}\n`);
  writeFileSync(join(rules, "indented.md"), `    ${body}\n`);
  writeFileSync(join(rules, "empty.md"), "---\npaths: [app/api/**]\n---\n\n");
  const fakeUserRules = join(cwd, "user-home/.claude/rules");
  mkdirSync(fakeUserRules, { recursive: true });
  writeFileSync(join(fakeUserRules, "outside.md"), body);
  symlinkSync(join(fakeUserRules, "outside.md"), join(rules, "alias.md"));
  symlinkSync(fakeUserRules, join(rules, "linked-dir"), "dir");

  const doctor = () => run(["doctor"], home, join(repo, "app/api"));
  const checked = doctor();
  success(checked);
  const report = checked.stdout + checked.stderr;
  assert.equal([...report.matchAll(/duplicate native rule/giu)].length, 1);
  assert.match(report, /\.claude\/rules\/nested\/copied\.md.*api\/cursor-pagination/u);

  rmSync(rules, { recursive: true });
  symlinkSync(fakeUserRules, rules, "dir");
  const linked = doctor();
  success(linked);
  assert.doesNotMatch(linked.stdout + linked.stderr, /warning:/iu);
  assert.equal(readFileSync(join(fakeUserRules, "outside.md"), "utf8"), body);
});
