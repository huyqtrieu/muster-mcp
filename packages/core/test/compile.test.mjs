import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as core from "@std/core";
import { command, goldenStandards, skill, template } from "../test-support/fixtures.mjs";
import { compileSample, fixture, rule } from "../test-support/resolve.mjs";

const options = { version: 1, today: "2026-01-01" };

test("compile is deterministic and Profile rule-ID globs bind Roles without changing the Rule digest", async () => {
  const items = await core.loadStandards(goldenStandards());
  const first = await core.compileStandards(items, options);
  const reordered = await core.compileStandards([...items].reverse(), options);
  assert.ok(first.snapshot, JSON.stringify(first.diagnostics));
  assert.equal(first.snapshot.format, 2);
  assert.equal(JSON.stringify(first.snapshot), JSON.stringify(reordered.snapshot));
  assert.deepEqual(first.snapshot.roles, { "sample/cafe": ["fixture-author"] });

  const unbound = await core.compileStandards(items.map((item) =>
    item.kind === "agent" ? { ...item, rules: [] } : item), options);
  assert.deepEqual(unbound.snapshot.roles, {});
  const rule = (snapshot) => snapshot.items.find(({ kind }) => kind === "rule");
  assert.equal(rule(first.snapshot).digest, await core.digest(items.find(({ kind }) => kind === "rule")));
  assert.equal(rule(first.snapshot).digest, rule(unbound.snapshot).digest);
  assert.equal(Object.hasOwn(rule(first.snapshot), "roles"), false);
});

test("native effort is only written in the new snapshot format", async () => {
  const items = await core.loadStandards(goldenStandards());
  const legacy = (await core.compileStandards(items, options)).snapshot;
  assert.equal(legacy.format, 2);
  assert.equal(legacy.min_runtime, "0.0.1");
  assert.deepEqual(core.snapshotSchema.parse(legacy), legacy);

  const withEffort = items.map((item) => item.kind === "agent" ? {
    ...item, native: { ...item.native, description: "Fixture author", effort: "high" },
  } : item);
  const current = (await core.compileStandards(withEffort, { ...options, version: 2 })).snapshot;
  assert.equal(current.format, 3);
  assert.equal(current.min_runtime, "0.0.2");
  assert.equal(core.snapshotSchema.parse(current).items.find(({ kind }) => kind === "agent").native.effort, "high");
  assert.equal(core.snapshotSchema.safeParse({ ...current, format: 2 }).success, false);
  assert.equal(core.snapshotSchema.safeParse({ ...current, min_runtime: "0.0.1" }).success, false);
});

test("compile rejects a hard lint finding and identifies the authored field", async () => {
  const items = (await core.loadStandards(goldenStandards())).map((item) =>
    item.kind === "rule" ? { ...item, body: "x".repeat(1201) } : item);
  const result = await core.compileStandards(items, options);
  assert.ok(!result.snapshot, "hard lint errors must prevent a snapshot");
  assert.ok(result.diagnostics.some(({ kind, id, field, code }) =>
    kind === "rule" && id === "sample/cafe" && field === "body" && code === "rule_body_limit"));
});

test("compile orders equal authored IDs of different kinds deterministically", async () => {
  const items = [...await core.loadStandards(goldenStandards()), rule("fixture-author")];
  const first = await core.compileStandards(items, options);
  const second = await core.compileStandards([...items].reverse(), options);
  assert.ok(first.snapshot, JSON.stringify(first.diagnostics));
  assert.ok(second.snapshot, JSON.stringify(second.diagnostics));
  assert.deepEqual(first.snapshot.items.filter(({ id }) => id === "fixture-author").map(({ kind }) => kind),
    ["agent", "rule"]);
  assert.equal(JSON.stringify(first.snapshot), JSON.stringify(second.snapshot));
});

test("compile rejects unknown vocabulary tags on a Rule and an Agent Profile", async () => {
  const items = (await core.loadStandards(goldenStandards())).map((item) =>
    item.kind === "rule" ? { ...item, tasks: ["missing-rule-tag"] }
      : item.kind === "agent" ? { ...item, default_task: "missing-role-tag" } : item);
  const result = await core.compileStandards(items, options);
  assert.ok(!result.snapshot, "unknown tags must prevent a snapshot");
  assert.deepEqual(result.diagnostics.filter(({ code }) => code === "unknown_task").map(
    ({ id, field, severity }) => [id, field, severity],
  ), [
    ["fixture-author", "default_task", "error"],
    ["sample/cafe", "tasks.0", "error"],
  ]);
  assert.match(result.diagnostics.map(({ message }) => message).join("\n"), /missing-rule-tag/u);
  assert.match(result.diagnostics.map(({ message }) => message).join("\n"), /missing-role-tag/u);
});

test("compile checks fixture expect and absent against slot winners, even with a task sentence", async () => {
  const rules = [
    rule("fallback", { slot: "style" }),
    rule("override", { slot: "style", when: { paths: ["src/**"] } }),
  ];
  const valid = await compileSample(...rules, fixture({ expect: ["override"], absent: ["fallback"] }));
  assert.ok(valid.snapshot, JSON.stringify(valid.diagnostics));
  const invalid = await compileSample(...rules, fixture({
    task: "Try an example.", expect: ["fallback", "missing"], absent: ["override"],
  }));
  assert.ok(!invalid.snapshot, "failed fixture expectations must prevent compilation");
  const messages = invalid.diagnostics.filter(({ severity }) => severity === "error").map(
    ({ id, field, message }) => `${id} ${field} ${message}`,
  ).join("\n");
  assert.match(messages, /sample-edit expect.*fallback.*lower rank than override/u);
  assert.match(messages, /sample-edit expect.*missing/u);
  assert.match(messages, /sample-edit absent.*override.*selected/u);
});

test("compile checks Fixture expectations against actual task-selected slot winners", async () => {
  const rules = [
    rule("fallback", { slot: "style" }),
    rule("by-task", { slot: "style", when: { paths: ["src/**"] }, tasks: ["exercise"], keywords: ["cursor paging"] }),
    rule("other-path", { slot: "style", when: { paths: ["docs/**"] }, tasks: ["exercise"] }),
  ];
  const task = "Try CURSOR paging.";
  const result = await compileSample(...rules, fixture({ task, expect: ["by-task"], absent: ["fallback"] }));
  assert.ok(result.snapshot, JSON.stringify(result.diagnostics));
  assert.deepEqual(result.diagnostics, []);
  const wrongPhrase = await compileSample(...rules,
    fixture({ task: "Try paging cursor.", expect: ["by-task"], absent: ["fallback"] }));
  assert.equal(wrongPhrase.snapshot, undefined);
  assert.deepEqual(wrongPhrase.diagnostics.map(({ code }) => code), ["fixture_expect", "fixture_absent"]);
  assert.match(wrongPhrase.diagnostics[0].message, /by-task.*keyword/u);
  const impossible = await compileSample(...rules, fixture({ task, expect: ["other-path"] }));
  assert.ok(!impossible.snapshot, "task matching cannot make an out-of-scope Rule applicable");
  assert.match(impossible.diagnostics.find(({ code }) => code === "fixture_expect").message, /other-path.*path/u);
});

test("compile matches literal Unicode words after cutting the original task to 8,000 characters", async () => {
  const rules = [
    rule("phrase", { keywords: ["café ٢_δ"] }),
    rule("partial", { keywords: ["café ٢"] }),
    rule("after-cutoff", { keywords: ["implement"] }),
    rule("paging", { keywords: ["paging"] }),
  ];
  // The space after Δ is character 8,000; the emoji counts as one character.
  const task = "e\u0301 ".repeat(2663) + "😀CAFE\u0301 ٢_Δ implement";
  const { snapshot, diagnostics } = await compileSample(...rules,
    fixture({ task, expect: ["phrase"], absent: ["partial", "after-cutoff"] }),
    fixture({ id: "whole-words", task: "Re-IMPLEMENT pages.", expect: ["after-cutoff"], absent: ["paging"] }));
  assert.ok(snapshot, JSON.stringify(diagnostics));
  assert.deepEqual(diagnostics, []);
});

test("compile rejects a fixture that reaches a rank tie or an overlay that weakens a must", async () => {
  const when = { paths: ["src/**"] };
  const result = await compileSample(
    rule("tie-a", { slot: "style", when }),
    rule("tie-b", { slot: "style", when }),
    rule("mandatory", { slot: "checks", level: "must" }),
    rule("weak-overlay", { slot: "checks", when }),
    fixture(),
  );
  assert.ok(!result.snapshot, "fixture slot problems must prevent a snapshot");
  const errors = result.diagnostics.filter(({ severity }) => severity === "error").map(
    ({ id, message }) => `${id} ${message}`,
  ).join("\n");
  assert.match(errors, /sample-edit.*CONFLICT.*style.*tie-a.*tie-b/u);
  assert.match(errors, /sample-edit.*weakens must.*checks.*weak-overlay.*mandatory/u);
});

test("compile rejects task-selected slot conflicts and failed winner assertions", async () => {
  const [example] = (await core.loadStandards([
    ...goldenStandards().filter(({ path }) => path === "settings.yaml"),
    { path: "fixtures.yaml", text: readFileSync(new URL(
      "../../../fixtures/task/slot-conflict.yaml", import.meta.url,
    ), "utf8") },
  ])).filter(({ kind }) => kind === "fixture");
  const when = { paths: ["src/**"] };
  const result = await compileSample(
    rule("tie-a", { slot: "style", when }),
    rule("tie-b", { slot: "style", when, keywords: ["example"] }),
    rule("lower-style", { slot: "style", tasks: ["exercise"] }),
    rule("required-check", { slot: "checks", level: "must" }),
    rule("weak-check", { slot: "checks", when, tasks: ["exercise"] }),
    example,
  );
  const errors = result.diagnostics.filter(({ severity }) => severity === "error").map(
    ({ id, field, message }) => `${id} ${field} ${message}`,
  ).join("\n");
  assert.match(errors, /task-slot-conflict.*CONFLICT.*style.*tie-a.*tie-b/u);
  assert.match(errors, /task-slot-conflict.*weakens must.*weak-check/u);
  assert.match(errors, /task-slot-conflict expect.*weak-check.*cannot/u);
  assert.match(errors, /task-slot-conflict expect.*lower-style/u);
  assert.match(errors, /task-slot-conflict absent.*required-check/u);
  assert.ok(!result.snapshot);
});

test("compile rejects a fixture with 2,801 characters of selected musts, but accepts 2,800", async () => {
  const build = (length) => compileSample(
    rule("must-a", { level: "must", body: "a".repeat(1200) }),
    rule("must-b", { level: "must", body: "b".repeat(1200) }),
    rule("must-c", { level: "must", body: "c".repeat(length), slot: "last", when: { paths: ["src/**"] } }),
    rule("must-fallback", { level: "must", body: "d".repeat(1200), slot: "last" }),
    fixture(),
  );
  const under = await build(400);
  assert.ok(under.snapshot, JSON.stringify(under.diagnostics));
  const over = await build(401);
  assert.ok(!over.snapshot, "fixture must budget overflow must prevent a snapshot");
  const error = over.diagnostics.find(({ code }) => code === "fixture_must_budget");
  assert.equal(error.id, "sample-edit");
  assert.match(error.message, /2801.*2800.*must-a.*must-b.*must-c/u);
  assert.doesNotMatch(error.message, /must-fallback/u);
});

test("compile budgets the actual task-selected must winner", async () => {
  const required = [
    rule("must-a", { level: "must", body: "a".repeat(1200) }),
    rule("must-b", { level: "must", body: "b".repeat(1200) }),
    rule("must-c", { slot: "last", level: "must", body: "c".repeat(401), when: { paths: ["src/**"] } }),
  ];
  const gated = { slot: "last", level: "must", tasks: ["exercise"], body: "Short check." };
  const example = fixture({ task: "Try an example." });
  const overflow = await compileSample(...required, rule("lower-must", gated), example);
  assert.ok(!overflow.snapshot, "a lower-ranked indexed must cannot shrink the budget");
  assert.match(overflow.diagnostics.find(({ code }) => code === "fixture_must_budget").message, /2801.*2800.*must-c/u);

  const higher = rule("higher-must", { ...gated, keywords: ["example"], when: { projects: ["sample-project"] } });
  const fits = await compileSample(...required, higher, example);
  assert.ok(fits.snapshot, JSON.stringify(fits.diagnostics));
  const tooLarge = await compileSample(...required, higher, example,
    fixture({ id: "different-task", task: "Try something else." }));
  assert.equal(tooLarge.snapshot, undefined);
  assert.deepEqual(tooLarge.diagnostics.filter(({ severity }) => severity === "error").map(({ id, code }) =>
    [id, code]), [["different-task", "fixture_must_budget"]]);
});

test("compile rejects an empty must rather than treating it as a switch-off rule", async () => {
  const result = await compileSample(rule("no-checks", { level: "must", slot: "checks", body: " \n" }));
  assert.ok(!result.snapshot, "a must cannot switch off a slot");
  assert.ok(result.diagnostics.some(({ id, field, message }) =>
    id === "no-checks" && field === "body" && /must.*empty/u.test(message)));
});

test("compile requires a task-bearing Fixture that actually selects each keyword-gated must", async () => {
  const required = rule("sample/gated", { level: "must", keywords: ["example"], when: { paths: ["src/**"] } });
  const noCoverage = await compileSample(required,
    fixture({ task: "example", role: "main" }),
    fixture({ id: "no-task", task: "  " }),
    fixture({ id: "wrong-keyword", task: "Unrelated sentence." }),
  );
  assert.ok(!noCoverage.snapshot);
  const error = noCoverage.diagnostics.find(({ code }) => code === "must_keyword_fixture");
  assert.equal(error?.id, "sample/gated");
  assert.match(error.message, /task-bearing Fixture in scope/u);

  const displaced = await compileSample(required,
    rule("replacement", { level: "must", slot: required.id, when: { projects: ["sample-project"] } }),
    fixture({ task: "example", expect: ["replacement"], absent: [required.id] }));
  assert.equal(displaced.snapshot, undefined);
  assert.deepEqual(displaced.diagnostics.filter(({ severity }) => severity === "error").map(({ code }) =>
    code), ["must_keyword_fixture"]);

  const covered = await compileSample(required, fixture({ task: "An example.", expect: ["sample/gated"] }));
  assert.ok(covered.snapshot, JSON.stringify(covered.diagnostics));
  assert.deepEqual(covered.diagnostics.map(({ code }) => code), ["must_keyword_gate"]);
});

test("compile decides keyword-must coverage once, after all Fixtures", async () => {
  const required = rule("required-by-keyword", { level: "must", keywords: ["example"] });
  const empty = await compileSample(required);
  assert.equal(empty.snapshot, undefined, "a keyword-gated must needs a Fixture");
  assert.equal(empty.diagnostics.filter(({ code }) => code === "must_keyword_fixture").length, 1);

  const covered = await compileSample(required,
    fixture({ id: "a-no-task" }),
    fixture({ id: "b-with-task", task: "example", expect: [required.id] }),
  );
  assert.ok(covered.snapshot, JSON.stringify(covered.diagnostics));
  assert.equal(covered.diagnostics.filter(({ code }) => code === "must_keyword_fixture").length, 0);
});

test("compile rejects a snapshot that exceeds the format-2 byte cap", async () => {
  const rules = Array.from({ length: 400 }, (_, index) => rule(`large/${index}`, { body: "例".repeat(900) }));
  const result = await compileSample(...rules);
  assert.ok(!result.snapshot, "an oversized snapshot must not be published");
  assert.match(result.diagnostics.find(({ code }) => code === "snapshot_size").message, /UTF-8 bytes.*limit/u);
});

test("compileStandards records the requested org and defaults to local", async () => {
  const items = await core.loadStandards(goldenStandards());
  const named = await core.compileStandards(items, { version: 7, org: "muster" });
  assert.ok(named.snapshot, JSON.stringify(named.diagnostics));
  assert.equal(named.snapshot.org, "muster");
  assert.equal(named.snapshot.version, 7);
  const local = await core.compileStandards(items, options);
  assert.equal(local.snapshot?.org, "local");
});

const sha256 = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const withNativeEffort = (items) => items.map((item) => item.kind === "agent" ? {
  ...item, native: { ...item.native, description: "Fixture author", effort: "high" },
} : item);

test("compileStandards keeps skills and templates in a format 4 snapshot", async () => {
  const golden = await core.loadStandards(goldenStandards());
  const { snapshot, diagnostics } = await core.compileStandards([...golden, template(), skill()], options);
  assert.ok(snapshot, JSON.stringify(diagnostics));
  assert.equal(snapshot.format, 4);
  assert.equal(snapshot.min_runtime, "0.0.3");
  assert.deepEqual(core.snapshotSchema.parse(snapshot), snapshot);
  assert.deepEqual(snapshot.items.filter(({ kind }) => kind === "skill" || kind === "template"), [{
    kind: "skill", id: "create-pr", name: "Create a pull request", description: "Use when a step opens the pull request.",
    body: "# Create a pull request\n\nPush one new branch, then open the pull request.\n", digest: await core.digest(skill()),
  }, {
    kind: "template", id: "pr-description", name: "Pull request description", description: "The pull request description.",
    body: "## Summary\n\n## Why\n\n## How it was tested\n\n## Risks\n", digest: await core.digest(template()),
  }]);
  const legacy = (await core.compileStandards(golden, options)).snapshot;
  assert.deepEqual(snapshot.items.filter(({ kind }) => kind !== "skill" && kind !== "template"), legacy.items);
  assert.deepEqual({ ...snapshot, format: legacy.format, min_runtime: legacy.min_runtime, items: legacy.items }, legacy);

  for (const extra of [[skill()], [template()]]) {
    assert.equal((await core.compileStandards([...golden, ...extra], options)).snapshot.format, 4, extra[0].kind);
  }
  const effort = (await core.compileStandards([...withNativeEffort(golden), skill()], options)).snapshot;
  assert.equal(effort.format, 4);
  assert.equal(core.snapshotSchema.parse(effort).items.find(({ kind }) => kind === "agent").native.effort, "high");

  for (const older of [{ format: 3, min_runtime: "0.0.2" }, { format: 2, min_runtime: "0.0.1" }]) {
    assert.equal(core.snapshotSchema.safeParse({ ...snapshot, ...older }).success, false, JSON.stringify(older));
  }
  assert.equal(core.snapshotSchema.safeParse({ ...snapshot, min_runtime: "0.0.2" }).success, false);
});

const gitFlow = { base_branch: "develop", protected_branches: ["main", "develop", "release/*", "hotfix/*"] };
const withGitWorkflow = (items, git = gitFlow) => items.map((item) => item.kind === "project" ? { ...item, git } : item);

test("catalogs without project git compile unchanged", async () => {
  // Snapshot bytes captured before Projects could declare a Git workflow (formats 2 and 3 before Skills and Templates).
  const golden = await core.loadStandards(goldenStandards());
  const legacy = (await core.compileStandards(golden, options)).snapshot;
  assert.equal(legacy.format, 2);
  assert.equal(sha256(legacy), "76f4faf7c67565166159f9c9d32c0fd5a2699ba06dde1a2a08caa830a45ab8de");
  const effort = (await core.compileStandards(withNativeEffort(golden), options)).snapshot;
  assert.equal(effort.format, 3);
  assert.equal(sha256(effort), "8e045f8c44ed29275e40c3d79affed6400508b82b90b3a6dd814d04470844634");
  const skills = (await core.compileStandards([...withNativeEffort(golden), template(), skill()], options)).snapshot;
  assert.equal(skills.format, 4);
  assert.equal(sha256(skills), "94d1c5ee82c2ab345c8a5eeffdff1380f8fec0bdddcaca9573a3bbc56bafd94b");
});

test("a project's Git workflow is only written in a format 5 snapshot", async () => {
  const golden = await core.loadStandards(goldenStandards());
  const legacy = (await core.compileStandards(golden, options)).snapshot;
  const { snapshot, diagnostics } = await core.compileStandards(withGitWorkflow(golden), options);
  assert.ok(snapshot, JSON.stringify(diagnostics));
  assert.equal(snapshot.format, 5);
  assert.equal(snapshot.min_runtime, "0.0.4");
  assert.deepEqual(core.snapshotSchema.parse(snapshot), snapshot);
  const [project] = snapshot.projects;
  // Protected branches are a set, so the snapshot holds them in canonical order.
  assert.deepEqual(project.git, { base_branch: "develop", protected_branches: ["develop", "hotfix/*", "main", "release/*"] });
  assert.equal(project.digest, await core.digest(withGitWorkflow(golden).find(({ kind }) => kind === "project")));
  const { git, digest, ...rest } = project;
  const { digest: legacyDigest, ...legacyRest } = legacy.projects[0];
  assert.notEqual(digest, legacyDigest);
  assert.deepEqual(rest, legacyRest);
  assert.deepEqual({ ...snapshot, format: legacy.format, min_runtime: legacy.min_runtime, projects: legacy.projects }, legacy);

  const everything = (await core.compileStandards([...withGitWorkflow(withNativeEffort(golden)), skill(), template()], options)).snapshot;
  assert.equal(everything.format, 5);
  const parsed = core.snapshotSchema.parse(everything);
  assert.equal(parsed.items.find(({ kind }) => kind === "agent").native.effort, "high");
  assert.deepEqual(parsed.items.filter(({ kind }) => kind === "skill" || kind === "template").map(({ id }) => id),
    ["create-pr", "pr-description"]);

  for (const older of [{ format: 4, min_runtime: "0.0.3" }, { format: 3, min_runtime: "0.0.2" }, { format: 2, min_runtime: "0.0.1" }]) {
    const result = core.snapshotSchema.safeParse({ ...snapshot, ...older });
    assert.equal(result.success, false, JSON.stringify(older));
    assert.ok(result.error.issues.some(({ path }) => path.join(".") === "projects.0.git"), JSON.stringify(result.error.issues));
  }
  assert.equal(core.snapshotSchema.safeParse({ ...snapshot, min_runtime: "0.0.3" }).success, false);
  // Format 5 is a superset: a catalog without Git workflows still parses at format 5.
  assert.equal(core.snapshotSchema.safeParse({ ...legacy, format: 5, min_runtime: "0.0.4" }).success, true);
});

test("a Command is only written in a format 6 snapshot", async () => {
  const golden = await core.loadStandards(goldenStandards());
  const legacy = (await core.compileStandards(golden, options)).snapshot;
  const { snapshot, diagnostics } = await core.compileStandards([...golden, command()], options);
  assert.ok(snapshot, JSON.stringify(diagnostics));
  assert.equal(snapshot.format, 6);
  assert.equal(snapshot.min_runtime, "0.0.5");
  assert.deepEqual(core.snapshotSchema.parse(snapshot), snapshot);
  // Discovery classification is versioned by authoring only; the body is canonical text.
  assert.deepEqual(snapshot.items.filter(({ kind }) => kind === "command"), [{
    kind: "command", id: "review-pr", name: "Review a pull request",
    description: "Review a pull request against the team standards.", argument_hint: "[pr-number]",
    body: "Review pull request $ARGUMENTS.\n\nList blocking findings first.\n", digest: await core.digest(command()),
  }]);
  assert.deepEqual({ ...snapshot, format: legacy.format, min_runtime: legacy.min_runtime,
    items: snapshot.items.filter(({ kind }) => kind !== "command") }, legacy);
  assert.equal(sha256(snapshot), "7f57dc846ebfda233f1d514ad9a685572fbefb572a65dac58295540e51af8883");

  // Format 6 is a superset: it also carries native effort, Skills, Templates and a project's Git workflow.
  const everything = (await core.compileStandards([...withGitWorkflow(withNativeEffort(golden)), skill(), template(), command()],
    options)).snapshot;
  assert.equal(everything.format, 6);
  const parsed = core.snapshotSchema.parse(everything);
  assert.equal(parsed.items.find(({ kind }) => kind === "agent").native.effort, "high");
  assert.deepEqual(parsed.items.flatMap(({ kind, id }) => kind === "skill" || kind === "template" || kind === "command"
    ? [`${kind}:${id}`] : []).sort(), ["command:review-pr", "skill:create-pr", "template:pr-description"]);
  assert.equal(parsed.projects[0].git.base_branch, "develop");
  assert.equal(core.snapshotSchema.safeParse({ ...legacy, format: 6, min_runtime: "0.0.5" }).success, true);

  for (const older of [{ format: 5, min_runtime: "0.0.4" }, { format: 4, min_runtime: "0.0.3" }, { format: 3, min_runtime: "0.0.2" },
    { format: 2, min_runtime: "0.0.1" }]) {
    const result = core.snapshotSchema.safeParse({ ...snapshot, ...older });
    assert.equal(result.success, false, JSON.stringify(older));
    const index = snapshot.items.findIndex(({ kind }) => kind === "command");
    assert.ok(result.error.issues.some(({ path, message }) => path.join(".") === `items.${index}.kind` && /format 6/u.test(message)),
      JSON.stringify(result.error.issues));
  }
  assert.equal(core.snapshotSchema.safeParse({ ...snapshot, min_runtime: "0.0.4" }).success, false);
});
