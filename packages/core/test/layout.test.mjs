import assert from "node:assert/strict";
import { test } from "node:test";
import { compileStandards, loadStandards, renderStandards } from "@std/core";
import { goldenStandards } from "../test-support/fixtures.mjs";

const settings = {
  path: "settings.yaml",
  text: `brief_chars: 6000
read_chars: 4000
pull_chars: 8000
compact_chars: 8000
inject_on_read: true
tasks: {exercise: [exercise]}
`,
};

const rule = {
  path: "rules/sample/cafe.yaml",
  text: `when: {paths: ["example/**"]}
level: should
tasks: [exercise]
keywords: [sample]
summary: Example summary
body: Keep this example simple.
owner: yes
review_by: 2099-01-01
`,
};

test("layout derives a nested Rule ID and reads YAML 1.2 core scalars", async () => {
  const items = await loadStandards([settings, rule]);
  assert.deepEqual(items.map(({ kind, id }) => [kind, id]), [
    ["rule", "sample/cafe"], ["settings", "settings"],
  ]);
  assert.equal(items[0].owner, "yes");
  assert.equal(items[0].review_by, "2099-01-01");
  assert.deepEqual(items[1].tasks, { exercise: ["exercise"] });
});

test("layout reports the field and source of a Rule without its required summary", async () => {
  const incomplete = { ...rule, text: rule.text.replace("summary: Example summary\n", "") };
  await assert.rejects(loadStandards([settings, incomplete]), /rules\/sample\/cafe\.yaml: summary\b/);
});

test("layout loads an authored package with all seven kinds and assembles ordered Kit files", async () => {
  const files = goldenStandards();
  const items = await loadStandards(files);
  assert.deepEqual(items, await loadStandards(files.reverse()));
  assert.deepEqual(items.map(({ kind, id }) => [kind, id]), [
    ["agent", "fixture-author"], ["fixture", "sample-edit"], ["kit", "starter"],
    ["project", "sample-project"], ["rule", "sample/cafe"], ["settings", "settings"],
    ["stack", "sample-stack"],
  ]);
  const kit = items.find((item) => item.kind === "kit");
  assert.deepEqual(kit.files.map(({ path }) => path), ["snippet.txt", "nested/example.txt"]);
  assert.equal(kit.files[0].body, "A café example.\n");
  assert.equal(kit.files[0].bytes, 17);
  assert.match(kit.files[0].sha256, /^[0-9a-f]{64}$/);
  assert.equal(items.find((item) => item.kind === "project").log_paths, false);
});

test("layout requires Settings and rejects unknown files and mismatched authored identities", async () => {
  await assert.rejects(loadStandards([rule]), /settings\.yaml: required/u);
  await assert.rejects(loadStandards([settings, { path: "notes.yaml", text: "{}" }]),
    /notes\.yaml: unknown standards file/u);
  await assert.rejects(loadStandards([settings, { ...rule, text: `id: sample/wrong\n${rule.text}` }]),
    /rules\/sample\/cafe\.yaml: id must match "sample\/cafe"/u);
  await assert.rejects(loadStandards([settings, { ...rule, text: `kind: stack\n${rule.text}` }]),
    /rules\/sample\/cafe\.yaml: kind must be "rule"/u);
});

test("layout rejects unsafe, duplicate and conflicting input paths", async () => {
  for (const path of [
    "/rules/cafe.yaml", "../rules/cafe.yaml", "rules/a/../cafe.yaml", "rules/./cafe.yaml",
    "rules//cafe.yaml", "rules\\cafe.yaml", "C:/rules/cafe.yaml", "rules/cafe.yaml\0",
  ]) {
    await assert.rejects(loadStandards([settings, { ...rule, path }]), /unsafe relative path/u);
  }
  await assert.rejects(loadStandards([settings, rule, rule]), /rules\/sample\/cafe\.yaml: duplicate/u);
  await assert.rejects(loadStandards([settings, ...["café", "cafe\u0301"].map((id) => ({
    ...rule, path: `rules/${id}.yaml`,
  }))]), /rules\/café\.yaml: duplicate/u);
  await assert.rejects(loadStandards([settings, rule, { ...rule, path: `${rule.path}/nested.yaml` }]),
    /rules\/sample\/cafe\.yaml.*both a file and a directory/u);
});

test("layout rejects incomplete or ambiguous Kit file lists", async () => {
  const sources = goldenStandards();
  const header = "kits/starter/kit.yaml";
  const snippet = "kits/starter/files/snippet.txt";
  const editHeader = (replacement) => sources.map((file) => file.path === header
    ? { ...file, text: file.text.replace("path: snippet.txt", replacement) }
    : file);
  await assert.rejects(loadStandards(sources.filter((file) => file.path !== snippet)),
    /kits\/starter\/kit\.yaml: missing Kit file .*snippet\.txt/u);
  await assert.rejects(loadStandards(sources.filter((file) => file.path !== header)),
    /kits\/starter\/files\/.*missing Kit descriptor.*kits\/starter\/kit\.yaml/u);
  await assert.rejects(loadStandards([...sources, { path: "kits/starter/files/extra.txt", text: "sample" }]),
    /extra\.txt: not listed in kits\/starter\/kit\.yaml/u);
  for (const path of ["/snippet.txt", "../snippet.txt", "nested/../../snippet.txt"]) {
    await assert.rejects(loadStandards(editHeader(`path: "${path}"`)), /files\.0\.path: unsafe relative path/u);
  }
  await assert.rejects(loadStandards(editHeader("path: nested/example.txt")), /files\.1\.path: duplicate/u);
  await assert.rejects(loadStandards(editHeader("path: snippet.txt\n    bytes: 17")), /files\.0:.*bytes/u);
});

test("layout requires Fixture list entries to identify distinct fixtures", async () => {
  const sources = goldenStandards();
  const entry = sources.find(({ path }) => path === "fixtures.yaml");
  const withFixtures = (text) => sources.map((file) => file === entry ? { ...file, text } : file);
  await assert.rejects(loadStandards(withFixtures("{}")), /fixtures\.yaml: expected a YAML sequence/u);
  await assert.rejects(loadStandards(withFixtures(entry.text.replace("id: sample-edit", "kind: rule"))),
    /fixtures\.yaml\[0\]: kind must be "fixture"/u);
  await assert.rejects(loadStandards(withFixtures(entry.text.replace("  path: example/input.txt\n", "  path: ../input.txt\n"))),
    /fixtures\.yaml\[0\]: path:.*safe relative path/u);
  await assert.rejects(loadStandards(withFixtures(entry.text + entry.text)),
    /fixtures\.yaml\[1\]: duplicate Fixture id "sample-edit"/u);
});

test("layout rejects unknown fields, floats and permission-bearing Agent Profile fields", async () => {
  const sources = goldenStandards();
  const mutate = (path, edit) => sources.map((file) =>
    file.path === path ? { ...file, text: edit(file.text) } : file);
  await assert.rejects(loadStandards(mutate(rule.path, (text) => `${text}extra: true\n`)),
    /rules\/sample\/cafe\.yaml:.*extra/u);
  await assert.rejects(loadStandards(mutate("stacks/sample-stack.yaml", (text) => text.replace("major: 2", "major: 2.5"))),
    /stacks\/sample-stack\.yaml:.*detect\.1\.major/u);
  await assert.rejects(loadStandards(mutate("stacks/sample-stack.yaml", (text) => text.replace("file: example.txt", "file: ../example.txt"))),
    /stacks\/sample-stack\.yaml:.*detect\.0\.file:.*safe relative path/u);
  for (const key of ["permissionMode", "hooks", "mcpServers"]) {
    await assert.rejects(loadStandards(mutate("agents/fixture-author.yaml", (text) => `${text}  ${key}: {}\n`)),
      new RegExp(`agents/fixture-author\\.yaml: native:.*${key}`, "u"));
  }
});

test("layout rejects malformed YAML, duplicate keys, custom tags, and aliases", async () => {
  for (const text of [
    `${rule.text}when: {}\n`,
    `${rule.text}---\n{}`,
    rule.text.replace("summary: Example summary", "summary: !custom sample"),
    rule.text.replace("summary: Example summary", "summary: *unknown"),
    rule.text.replace("summary: Example summary", "summary: &sample Example summary")
      .replace("body: Keep this example simple.", "body: *sample"),
  ]) {
    await assert.rejects(loadStandards([settings, { ...rule, text }]), /rules\/sample\/cafe\.yaml:/u);
  }
});

test("layout accepts a Core Kit sequence tag but rejects the non-Core pairs tag", async () => {
  const sources = goldenStandards();
  const tagFiles = (tag) => sources.map((file) => file.path === "kits/starter/kit.yaml"
    ? { ...file, text: file.text.replace("files:\n", `files: ${tag}\n`) }
    : file);
  assert.deepEqual(await loadStandards(tagFiles("!!seq")), await loadStandards(sources));
  await assert.rejects(loadStandards(tagFiles("!!pairs")), /kits\/starter\/kit\.yaml:.*\bpairs\b/u);
});

test("layout will not silently merge or discard Settings vocabulary keys", async () => {
  const edit = (tasks) => [{ ...settings, text: settings.text.replace("tasks: {exercise: [exercise]}", tasks) }];
  await assert.rejects(loadStandards(edit('tasks: {"café": [sample], "cafe\u0301 ": [other]}')),
    /settings\.yaml: tasks.*duplicate key after normalization/u);
  await assert.rejects(loadStandards(edit('tasks: {"__proto__": [sample]}')),
    /settings\.yaml: tasks.*reserved key/u);
});

const workflowFile = {
  path: "workflows/team/feature-delivery.yaml",
  text: `name: Feature delivery
description: Plan, build, review.
assignment_defaults:
  role: main
steps:
  - id: plan
    label: Plan
    type: agent
    agent:
      provider: claude-code
      model: opus
      effort: high
  - id: review
    label: Review
    type: gate
edges:
  - from: plan
    to: review
layout:
  plan:
    x: 10
    y: 20
  review:
    x: 200
    y: 20
`,
};

test("a workflow file round-trips through load and export", async () => {
  const items = await loadStandards([settings, workflowFile]);
  const workflow = items.find(({ kind }) => kind === "workflow");
  assert.equal(workflow.id, "team/feature-delivery");
  const { snapshot } = await compileStandards(items, { version: 1 });
  assert.equal(snapshot.items.some(({ kind }) => kind === "workflow"), false);
  const files = renderStandards(snapshot, items.filter(({ kind }) => kind === "workflow"));
  assert.equal(files.find(({ path }) => path === workflowFile.path)?.text, workflowFile.text);
});

const skillFile = {
  path: "skills/create-pr/SKILL.md",
  text: `---
name: Create a pull request
description: "Use when a step opens the pull request: push one branch, then open it."
---

# Create a pull request

Push one new branch, then open the pull request.
`,
};

const templateFile = {
  path: "templates/pr-description.md",
  text: `---
name: Pull request description
description: The pull request description.
---

## Summary

## Why
`,
};

test("a Skill and a Template load from Markdown with front matter and export byte for byte", async () => {
  const items = await loadStandards([settings, skillFile, templateFile]);
  assert.deepEqual(items.filter(({ kind }) => kind === "skill" || kind === "template"), [
    { kind: "skill", id: "create-pr", name: "Create a pull request",
      description: "Use when a step opens the pull request: push one branch, then open it.",
      body: "# Create a pull request\n\nPush one new branch, then open the pull request." },
    { kind: "template", id: "pr-description", name: "Pull request description", description: "The pull request description.",
      body: "## Summary\n\n## Why" },
  ]);
  const { snapshot } = await compileStandards(items, { version: 1 });
  const files = renderStandards(snapshot);
  assert.equal(files.find(({ path }) => path === skillFile.path)?.text, skillFile.text);
  assert.equal(files.find(({ path }) => path === templateFile.path)?.text, templateFile.text);
  assert.deepEqual(await loadStandards(files), items);
});

test("Skill and Template files keep classification, blank edges and a missing final newline", async () => {
  const text = `---
name: Sample
description: Sample description.
classification:
  tags: [delivery]
---


Indented first line.

`;
  const item = (await loadStandards([settings, { path: "skills/sample/SKILL.md", text }])).find(({ kind }) => kind === "skill");
  assert.deepEqual(item, { kind: "skill", id: "sample", name: "Sample", description: "Sample description.",
    classification: { tags: ["delivery"] }, body: "\nIndented first line.\n" });
  const bare = await loadStandards([settings, { path: "templates/sample.md", text: "---\nname: Sample\ndescription: Sample.\n---\nBody" }]);
  assert.equal(bare.find(({ kind }) => kind === "template").body, "Body");
});

test("layout rejects Skill and Template files that are not front matter and a body at their exact paths", async () => {
  const load = (path, text) => loadStandards([settings, { path, text }]);
  await assert.rejects(load("skills/create-pr/SKILL.md", "# No front matter\n"), /skills\/create-pr\/SKILL\.md: .*front matter/u);
  await assert.rejects(load("templates/pr-description.md", "---\nname: Sample\ndescription: Sample.\n"),
    /templates\/pr-description\.md: .*front matter/u);
  await assert.rejects(load("templates/pr-description.md", "---\nname: Sample\ndescription: Sample.\nbody: Inline.\n---\n\nBody\n"),
    /templates\/pr-description\.md: .*body/u);
  await assert.rejects(load("skills/create-pr/SKILL.md", "---\nname: Sample\n---\n\nBody\n"),
    /skills\/create-pr\/SKILL\.md: description/u);
  await assert.rejects(load("skills/create-pr/SKILL.md", "---\nname: Sample\ndescription: Sample.\nid: other\n---\n\nBody\n"),
    /skills\/create-pr\/SKILL\.md: id must match "create-pr"/u);
  await assert.rejects(load("skills/Create_PR/SKILL.md", "---\nname: Sample\ndescription: Sample.\n---\n\nBody\n"),
    /skills\/Create_PR\/SKILL\.md: id/u);
  for (const path of ["skills/create-pr.md", "skills/create-pr/notes.md", "skills/create-pr/SKILL.yaml", "templates/team/pr.md"]) {
    await assert.rejects(load(path, "---\nname: Sample\ndescription: Sample.\n---\n\nBody\n"), /unknown standards file/u, path);
  }
});

const commandFile = {
  path: "commands/review-pr.md",
  text: `---
name: Review a pull request
description: Review a pull request against the team standards.
argument_hint: "[pr-number]"
---

Review pull request $ARGUMENTS.

List blocking findings first.
`,
};

test("a Command loads from Markdown with front matter and exports byte for byte", async () => {
  const items = await loadStandards([settings, commandFile, { path: "commands/tidy.md", text: "---\nname: Tidy\ndescription: Tidy up.\n---\n\nTidy the branch.\n" }]);
  assert.deepEqual(items.filter(({ kind }) => kind === "command"), [
    { kind: "command", id: "review-pr", name: "Review a pull request",
      description: "Review a pull request against the team standards.", argument_hint: "[pr-number]",
      body: "Review pull request $ARGUMENTS.\n\nList blocking findings first." },
    { kind: "command", id: "tidy", name: "Tidy", description: "Tidy up.", body: "Tidy the branch." },
  ]);
  const { snapshot, diagnostics } = await compileStandards(items, { version: 1 });
  assert.ok(snapshot, JSON.stringify(diagnostics));
  const files = renderStandards(snapshot);
  assert.equal(files.find(({ path }) => path === commandFile.path)?.text, commandFile.text);
  assert.equal(files.find(({ path }) => path === "commands/tidy.md")?.text, "---\nname: Tidy\ndescription: Tidy up.\n---\n\nTidy the branch.\n");
  assert.deepEqual(await loadStandards(files), items);
});

test("layout rejects Command files that are not front matter and a body at their exact paths", async () => {
  const load = (path, text) => loadStandards([settings, { path, text }]);
  await assert.rejects(load("commands/review-pr.md", "# No front matter\n"), /commands\/review-pr\.md: .*front matter/u);
  await assert.rejects(load("commands/review-pr.md", "---\nname: Sample\n---\n\nBody\n"), /commands\/review-pr\.md: description/u);
  // Claude's own spelling is argument-hint; the authored layout uses argument_hint, so a typo fails loudly.
  await assert.rejects(load("commands/review-pr.md", "---\nname: Sample\ndescription: Sample.\nargument-hint: x\n---\n\nBody\n"),
    /commands\/review-pr\.md: .*argument-hint/u);
  await assert.rejects(load("commands/Review_PR.md", "---\nname: Sample\ndescription: Sample.\n---\n\nBody\n"),
    /commands\/Review_PR\.md: id/u);
  for (const path of ["commands/team/review-pr.md", "commands/review-pr.yaml", "commands/review-pr/COMMAND.md"]) {
    await assert.rejects(load(path, "---\nname: Sample\ndescription: Sample.\n---\n\nBody\n"), /unknown standards file/u, path);
  }
});

test("a workflow file whose id disagrees with its path is rejected", async () => {
  await assert.rejects(
    loadStandards([settings, { ...workflowFile, text: "id: team/other\n" + workflowFile.text }]),
    /workflows\/team\/feature-delivery\.yaml: id must match "team\/feature-delivery"/u);
});
