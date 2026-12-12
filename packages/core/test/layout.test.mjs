import assert from "node:assert/strict";
import { test } from "node:test";
import { loadStandards } from "@std/core";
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
