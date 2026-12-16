import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { canonicalize, digest, loadStandards } from "@std/core";
import { command, golden, goldenStandards, skill, template } from "../test-support/fixtures.mjs";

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

const workflowItem = () => ({
  kind: "workflow", id: "team/flow", name: "Flow",
  steps: [{ id: "plan", label: "Plan", type: "agent", agent: { provider: "claude-code", model: "claude-opus-5-5" } }],
  edges: [],
  layout: { plan: { x: 1, y: 1 } },
});

test("layout does not change the workflow digest", async () => {
  const a = workflowItem();
  assert.equal(await digest(a), await digest({ ...a, layout: { plan: { x: 9, y: 9 } } }));
  assert.equal(await digest(a), await digest({ ...a, classification: { tags: ["x"] } }));
});

test("a model change does change the workflow digest", async () => {
  const a = workflowItem();
  const b = { ...a, steps: [{ ...a.steps[0], agent: { ...a.steps[0].agent, model: "claude-sonnet-5-5" } }] };
  assert.notEqual(await digest(a), await digest(b));
});

test("canonical vocabulary keys sort lexically but cannot become duplicate JSON keys", async () => {
  const settings = (await loadStandards(goldenStandards())).find((item) => item.kind === "settings");
  assert.ok(canonicalize({ ...settings, tasks: { 2: ["two"], 10: ["ten"] } }).endsWith('"tasks":{"10":["ten"],"2":["two"]}}'));
  assert.throws(() => canonicalize({ ...settings, tasks: { "café": ["sample"], "cafe\u0301 ": ["other"] } }),
    /duplicate key after normalization.*tasks/u);
});

test("canonical digest of a skill covers name, description and body only", async () => {
  // Golden entries for the Skill and Template kinds, added deliberately; existing digests above are unchanged.
  const golden = [
    [skill(), '{"body":"# Create a pull request\\n\\nPush one new branch, then open the pull request.\\n",'
      + '"description":"Use when a step opens the pull request.","id":"create-pr","kind":"skill","name":"Create a pull request"}',
    "8a03f4afd8e0"],
    [template(), '{"body":"## Summary\\n\\n## Why\\n\\n## How it was tested\\n\\n## Risks\\n",'
      + '"description":"The pull request description.","id":"pr-description","kind":"template","name":"Pull request description"}',
    "3095e859a0fb"],
  ];
  for (const [item, canonical, hash] of golden) {
    assert.equal(canonicalize(item), canonical, item.kind);
    assert.equal(await digest(item), hash, item.kind);
    assert.equal(await digest({ ...item, classification: { tags: ["other"], roles: ["reviewer"] } }), hash, item.kind);
    assert.equal(await digest({ ...item, classification: undefined }), hash, item.kind);
    assert.equal(await digest({ ...item, owner: "sample-owner", review_by: "2099-03-03" }), hash, item.kind);
    for (const field of ["name", "description", "body"]) {
      assert.notEqual(await digest({ ...item, [field]: `${item[field]}changed` }), hash, `${item.kind} ${field}`);
    }
  }
});

test("canonical digest of a command covers name, description, argument hint and body", async () => {
  // Golden entry for the Command kind, added deliberately; existing digests above are unchanged.
  const item = command();
  const hash = "e868b3d879eb";
  assert.equal(canonicalize(item), '{"argument_hint":"[pr-number]","body":"Review pull request $ARGUMENTS.\\n\\nList blocking findings first.\\n",'
    + '"description":"Review a pull request against the team standards.","id":"review-pr","kind":"command","name":"Review a pull request"}');
  assert.equal(await digest(item), hash);
  assert.equal(await digest({ ...item, classification: { tags: ["other"], roles: ["reviewer"] } }), hash);
  assert.equal(await digest({ ...item, classification: undefined }), hash);
  for (const field of ["name", "description", "argument_hint", "body"]) {
    assert.notEqual(await digest({ ...item, [field]: `${item[field]}changed` }), hash, field);
  }
  // Without a hint the canonical text has no argument_hint key at all.
  const bare = command({ argument_hint: undefined });
  assert.equal(canonicalize(bare).includes("argument_hint"), false);
  assert.notEqual(await digest(bare), hash);
});

test("canonical digest of a project covers its Git workflow only when set", async () => {
  // Golden entry for the project's Git workflow, added deliberately; a project without one keeps its digest above.
  const project = (await loadStandards(goldenStandards())).find((item) => item.kind === "project");
  const hash = await digest(project);
  assert.equal(canonicalize(project).includes('"git"'), false);
  assert.equal(await digest({ ...project, git: undefined }), hash);
  const git = { base_branch: "develop", protected_branches: ["main", "develop", "release/*", "hotfix/*"] };
  const withGit = { ...project, git };
  assert.ok(canonicalize(withGit).includes(
    '"git":{"base_branch":"develop","protected_branches":["develop","hotfix/*","main","release/*"]}'), canonicalize(withGit));
  assert.equal(await digest(withGit), "51a31464cb0b");
  assert.equal(await digest({ ...project, git: { ...git, protected_branches: [...git.protected_branches].reverse() } }),
    await digest(withGit), "protected branch order");
  for (const [label, changed] of [
    ["base branch", { ...git, base_branch: "main" }],
    ["protected branches", { ...git, protected_branches: ["main", "develop"] }],
  ]) {
    assert.notEqual(await digest({ ...project, git: changed }), await digest(withGit), label);
  }
});
