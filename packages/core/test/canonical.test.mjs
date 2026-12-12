import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { canonicalize, digest, loadStandards } from "@std/core";
import { golden, goldenStandards } from "../test-support/fixtures.mjs";

test("canonical JSON and 12-hex authored digests match the goldens for all seven kinds", async () => {
  const items = await loadStandards(goldenStandards());
  const expected = JSON.parse(readFileSync(new URL("authored.json", golden), "utf8"));
  assert.deepEqual(items.map(canonicalize), expected.map((item) => JSON.stringify(item)));
  const ids = await Promise.all(items.map(async (item) => {
    const hash = await digest(item);
    assert.match(hash, /^[0-9a-f]{12}$/u);
    return `${item.kind}:${item.id}@${hash}`;
  }));
  assert.equal(ids.join("\n") + "\n", readFileSync(new URL("authored.digest", golden), "utf8"));
});

test("canonical Rule digest ignores equivalent text, map order, set order and metadata edits", async () => {
  const rule = (await loadStandards(goldenStandards())).find((item) => item.kind === "rule");
  const expected = await digest(rule);
  for (const [label, change] of Object.entries({
    "shuffled keys": Object.fromEntries(Object.entries({
      ...rule,
      when: Object.fromEntries(Object.entries(rule.when).reverse()),
    }).reverse()),
    "line endings": { ...rule, body: rule.body.replaceAll("\n", "\r\n") },
    "trailing spaces": { ...rule, body: rule.body.replaceAll("\n", " \t\n"), summary: `${rule.summary} \t` },
    "NFD text": { ...rule, body: rule.body.normalize("NFD"), summary: rule.summary.normalize("NFD") },
    "metadata": { ...rule, owner: "sample-owner", review_by: "2099-03-03" },
    "paths": { ...rule, when: { ...rule.when, paths: [...rule.when.paths].reverse() } },
    "keywords": { ...rule, keywords: [...rule.keywords].reverse() },
    "keyword case": { ...rule, keywords: rule.keywords.map((keyword) => keyword.toUpperCase()) },
    "duplicate keywords after normalization": { ...rule, keywords: [...rule.keywords, "CAFÉ"] },
  })) {
    assert.equal(await digest(change), expected, label);
  }
});

test("canonical digests exclude metadata and do not absorb Agent Profile rule bindings", async () => {
  const withoutBinding = goldenStandards().map((file) => file.path === "agents/fixture-author.yaml"
    ? { ...file, text: file.text.replace('rules: ["sample/**"]', "rules: []") }
    : file);
  const items = await loadStandards(goldenStandards());
  const original = (await loadStandards(withoutBinding)).find((item) => item.kind === "rule");
  assert.equal(await digest(original), await digest(items.find((item) => item.kind === "rule")));
  for (const item of items) {
    assert.equal(await digest({ ...item, author: "fixture-author", created_at: "2099-01-01", roles: ["fixture-author"] }),
      await digest(item), item.kind);
  }
  const kit = items.find((item) => item.kind === "kit");
  const files = kit.files.map((file) => ({ ...file, bytes: 0, body: "ignored when the file hash is fixed" }));
  assert.equal(await digest({ ...kit, files }), await digest(kit));
});

test("canonical Kit digest uses the hash of the verbatim UTF-8 file", async () => {
  const source = goldenStandards();
  const kit = (items) => items.find((item) => item.kind === "kit");
  const original = kit(await loadStandards(source));
  const rewrite = (body) => source.map((file) => file.path.endsWith("/files/snippet.txt") ? { ...file, text: body } : file);
  const body = "A cafe\u0301 example. \t\r\n";
  const changed = kit(await loadStandards(rewrite(body)));
  assert.deepEqual(changed.files[0], {
    path: "snippet.txt",
    body,
    bytes: 21,
    sha256: "a082c92c2f986cc63794897bb7fd4f8653a4dfa29d891b4550e156e463bd78af",
  });
  const before = await digest(original);
  assert.notEqual(await digest(changed), before);
  const whitespaceOnly = kit(await loadStandards(rewrite("A café example. \n")));
  assert.notEqual(await digest(whitespaceOnly), before);
});

test("canonical digests distinguish behavior edits and ordered arrays", async () => {
  const byKind = Object.fromEntries((await loadStandards(goldenStandards())).map((item) => [item.kind, item]));
  const variants = [
    ["body", { ...byKind.rule, body: "Different sample.\n" }],
    ["summary", { ...byKind.rule, summary: "Another summary" }],
    ["task tags", { ...byKind.rule, tasks: [...byKind.rule.tasks, "inspect"] }],
    ["Kit file order", { ...byKind.kit, files: [...byKind.kit.files].reverse() }],
    ["Agent Profile done order", { ...byKind.agent, done: [...byKind.agent.done].reverse() }],
    ["detector order", { ...byKind.stack, detect: [...byKind.stack.detect].reverse() }],
    ["project config", { ...byKind.project, config: { ...byKind.project.config, test: "different-example" } }],
    ["native option", { ...byKind.agent, native: { ...byKind.agent.native, omit_claude_md: false } }],
    ["Settings vocabulary", { ...byKind.settings, tasks: { exercise: ["different"] } }],
    ["Fixture absent list", { ...byKind.fixture, absent: ["sample/replaced"] }],
  ];
  for (const [label, item] of variants) {
    assert.notEqual(await digest(item), await digest(byKind[item.kind]), label);
  }
  assert.equal(await digest({ ...byKind.settings, tasks: { exercise: ["EXERCISE", "try"] } }),
    await digest(byKind.settings));
});

test("canonical vocabulary keys sort lexically but cannot become duplicate JSON keys", async () => {
  const settings = (await loadStandards(goldenStandards())).find((item) => item.kind === "settings");
  assert.ok(canonicalize({ ...settings, tasks: { 2: ["two"], 10: ["ten"] } }).endsWith('"tasks":{"10":["ten"],"2":["two"]}}'));
  assert.throws(() => canonicalize({ ...settings, tasks: { "café": ["sample"], "cafe\u0301 ": ["other"] } }),
    /duplicate key after normalization.*tasks/u);
});
