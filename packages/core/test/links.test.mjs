import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import * as core from "@std/core";
import { command, goldenStandards, skill, template } from "../test-support/fixtures.mjs";

const options = { version: 1, today: "2026-01-01" };
const sha256 = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const golden = () => core.loadStandards(goldenStandards());
const agentOf = (items) => items.find(({ kind }) => kind === "agent");
const withAgent = (items, fields) => items.map((item) => item.kind === "agent" ? { ...item, ...fields } : item);

const settingsFile = {
  path: "settings.yaml",
  text: "brief_chars: 6000\nread_chars: 4000\npull_chars: 8000\ncompact_chars: 8000\ninject_on_read: true\ntasks: {exercise: [exercise]}\n",
};
const ruleFile = (id) => ({
  path: `rules/${id}.yaml`,
  text: "when: {paths: [\"example/**\"]}\nlevel: should\nsummary: Example summary\nbody: Keep this example simple.\nowner: sample\nreview_by: 2099-01-01\n",
});
const templateFile = (id) => ({ path: `templates/${id}.md`, text: `---\nname: ${id}\ndescription: The ${id} format.\n---\n\n## Summary\n` });
const skillFile = {
  path: "skills/create-pr/SKILL.md",
  text: `---
name: Create a pull request
description: Use when a step opens the pull request.
rules:
  - team/pr-size
  - team/commits
templates:
  - pr-description
---

Push one new branch, then open the pull request.
`,
};
const commandFile = {
  path: "commands/review-pr.md",
  text: `---
name: Review a pull request
description: Review a pull request against the team standards.
argument_hint: "[pr-number]"
rules:
  - team/commits
templates:
  - review-notes
  - pr-description
---

Review pull request $ARGUMENTS.
`,
};
const agentFile = {
  path: "agents/reviewer.yaml",
  text: "instructions: Review the change.\ndone: []\nrules: [\"team/**\"]\nkits: []\nbrief_cap: 5000\nskip: false\nskills: [create-pr]\ntemplates: [review-notes]\n",
};
const linkedFiles = [settingsFile, ruleFile("team/pr-size"), ruleFile("team/commits"), templateFile("pr-description"),
  templateFile("review-notes"), skillFile, commandFile, agentFile];

test("Skill and Command front matter and Agent Profile YAML carry link lists and export byte for byte", async () => {
  const items = await core.loadStandards(linkedFiles);
  const byKey = Object.fromEntries(items.map((item) => [`${item.kind}:${item.id}`, item]));
  assert.deepEqual(byKey["skill:create-pr"].rules, ["team/pr-size", "team/commits"]);
  assert.deepEqual(byKey["skill:create-pr"].templates, ["pr-description"]);
  assert.deepEqual(byKey["command:review-pr"].rules, ["team/commits"]);
  assert.deepEqual(byKey["command:review-pr"].templates, ["review-notes", "pr-description"]);
  assert.deepEqual(byKey["agent:reviewer"].skills, ["create-pr"]);
  assert.deepEqual(byKey["agent:reviewer"].templates, ["review-notes"]);

  const { snapshot, diagnostics } = await core.compileStandards(items, options);
  assert.ok(snapshot, JSON.stringify(diagnostics));
  const files = core.renderStandards(snapshot);
  for (const file of [skillFile, commandFile]) {
    assert.equal(files.find(({ path }) => path === file.path)?.text, file.text, file.path);
  }
  assert.match(files.find(({ path }) => path === agentFile.path).text, /^skills:\n  - create-pr\n/mu);
  assert.deepEqual(await core.loadStandards(files), items);
});

test("link lists hold Rule IDs and workspace IDs only", () => {
  const parse = (item) => core.authoredItemSchema.safeParse(item).success;
  assert.equal(parse(skill({ rules: ["team/pr-size"], templates: ["pr-description"] })), true);
  assert.equal(parse(command({ rules: ["team/pr-size"], templates: ["pr-description"] })), true);
  assert.equal(parse(skill({ rules: ["/team/pr-size"] })), false);
  assert.equal(parse(skill({ templates: ["PR_Description"] })), false);
  assert.equal(parse(command({ templates: ["team/pr-description"] })), false);
  assert.equal(parse(template({ rules: ["team/pr-size"] })), false);
});

const catalogFor = async (extra) => [...await golden(), template(), template({ id: "review-notes" }), ...extra];
const codes = (diagnostics) => diagnostics.map(({ severity, code, kind, id, field, message }) => [severity, code, `${kind}:${id}`, field, message]);

const danglingCatalog = async () => withAgent(await catalogFor([
  skill({ rules: ["sample/cafe", "team/pr-size"], templates: ["pr-description", "missing"] }),
  command({ rules: ["team/commits"], templates: ["gone"] }),
]), { skills: ["create-pr", "ship-it"], templates: ["review-notes", "summary"] });
const dangling = [
  ["agent_skill_unknown", "agent:fixture-author", "skills.1", "Skill ship-it"],
  ["agent_template_unknown", "agent:fixture-author", "templates.1", "Template summary"],
  ["skill_rule_unknown", "skill:create-pr", "rules.1", "Rule team/pr-size"],
  ["skill_template_unknown", "skill:create-pr", "templates.1", "Template missing"],
  ["command_rule_unknown", "command:review-pr", "rules.0", "Rule team/commits"],
  ["command_template_unknown", "command:review-pr", "templates.0", "Template gone"],
];

test("lint warns about a link the catalog lacks, since delivery lists it as not included", async () => {
  const linked = await danglingCatalog();
  assert.deepEqual(codes(core.lintStandards(linked, { catalog: true })), dangling.map(([code, item, field, named]) =>
    ["warning", code, item, field, `No ${named} in this catalog; delivery lists it as not included.`]));
  // A lone draft can't tell which items exist, so it skips the check.
  assert.deepEqual(core.lintStandards(linked), []);
  assert.deepEqual(core.lintStandards(withAgent(await catalogFor([skill({ rules: ["sample/cafe"], templates: ["pr-description"] })]),
    { skills: ["create-pr"], templates: ["review-notes"] }), { catalog: true }), []);
});

test("lint against the workspace refuses a link to an ID no item has, drafts included", async () => {
  const linking = (await danglingCatalog()).filter(({ kind }) => ["skill", "command", "agent"].includes(kind));
  // Every item key in the workspace, drafts included: team/pr-size and summary exist only as drafts.
  const workspace = ["rule:sample/cafe", "rule:team/pr-size", "template:pr-description", "template:review-notes",
    "template:summary", "skill:create-pr", "command:review-pr", "agent:fixture-author"];
  const absent = dangling.filter(([, , , named]) => !["Rule team/pr-size", "Template summary"].includes(named));
  assert.deepEqual(codes(core.lintStandards(linking, { workspace })), absent.map(([code, item, field, named]) =>
    ["error", code, item, field, `No ${named} in this workspace.`]));
  // A key of another kind doesn't count: a Skill named team/commits is not a Rule.
  assert.deepEqual(codes(core.lintStandards([command({ rules: ["team/commits"] })], { workspace: ["skill:team/commits"] })), [
    ["error", "command_rule_unknown", "command:review-pr", "rules.0", "No Rule team/commits in this workspace."],
  ]);
  assert.deepEqual(core.lintStandards(linking, { workspace: [...workspace, "rule:team/commits", "template:missing", "template:gone",
    "skill:ship-it"] }), []);
});

test("a draft save lints its links against the workspace and refuses an unknown ID", async () => {
  const { lintAuthoredItems } = await import("@std/core/authoring");
  const draft = skill({ rules: ["sample/cafe", "team/gone"], templates: ["pr-description"] });
  assert.throws(() => lintAuthoredItems([draft], undefined, ["rule:sample/cafe", "template:pr-description"]), (error) => {
    assert.equal(error.status, 422);
    assert.deepEqual(codes(error.diagnostics), [
      ["error", "skill_rule_unknown", "skill:create-pr", "rules.1", "No Rule team/gone in this workspace."],
    ]);
    return true;
  });
  assert.deepEqual(lintAuthoredItems([draft], undefined, ["rule:sample/cafe", "rule:team/gone", "template:pr-description"]), []);
  // Without the workspace (a lone lint), the check is skipped.
  assert.deepEqual(lintAuthoredItems([draft]), []);
});

test("compile delivers despite a link the catalog lacks, with a warning", async () => {
  const base = await golden();
  const { snapshot, diagnostics } = await core.compileStandards([...base, template(),
    skill({ rules: ["sample/cafe", "team/draft-only"], templates: ["pr-description"] })], options);
  assert.ok(snapshot, JSON.stringify(diagnostics));
  assert.equal(snapshot.format, 7);
  assert.deepEqual(codes(diagnostics.filter(({ code }) => code.endsWith("_unknown"))), [
    ["warning", "skill_rule_unknown", "skill:create-pr", "rules.1",
      "No Rule team/draft-only in this catalog; delivery lists it as not included."],
  ]);
  const delivered = core.renderDelivered(snapshot.items.find(({ kind }) => kind === "skill"), snapshot.items);
  assert.match(delivered, /\nNot yet approved, so not included: rule:team\/draft-only\.$/u);
});

test("lint limits link counts and refuses duplicates", async () => {
  const rules = (n) => Array.from({ length: n }, (_, i) => `team/rule-${i}`);
  const ids = (n) => Array.from({ length: n }, (_, i) => `item-${i}`);
  for (const make of [skill, command]) {
    const kind = make().kind;
    assert.deepEqual(core.lintStandards([make({ rules: rules(20), templates: ids(5) })]), [], kind);
    assert.deepEqual(codes(core.lintStandards([make({ rules: rules(21), templates: ids(6) })])), [
      ["error", `${kind}_rule_limit`, `${kind}:${make().id}`, "rules", "Link at most 20 Rules (found 21)."],
      ["error", `${kind}_template_limit`, `${kind}:${make().id}`, "templates", "Link at most 5 Templates (found 6)."],
    ], kind);
    assert.deepEqual(codes(core.lintStandards([make({ rules: ["team/a", "team/b", "team/a"], templates: ["x", "x"] })])), [
      ["error", `${kind}_rule_duplicate`, `${kind}:${make().id}`, "rules.2", "Rule team/a is linked more than once."],
      ["error", `${kind}_template_duplicate`, `${kind}:${make().id}`, "templates.1", "Template x is linked more than once."],
    ], kind);
  }
  const agent = agentOf(await golden());
  assert.deepEqual(core.lintStandards([{ ...agent, skills: ids(10), templates: ids(5) }]), []);
  assert.deepEqual(codes(core.lintStandards([{ ...agent, skills: ids(11), templates: ids(6) }])), [
    ["error", "agent_skill_limit", "agent:fixture-author", "skills", "Link at most 10 Skills (found 11)."],
    ["error", "agent_template_limit", "agent:fixture-author", "templates", "Link at most 5 Templates (found 6)."],
  ]);
  assert.deepEqual(codes(core.lintStandards([{ ...agent, skills: ["a", "a"], templates: ["b", "c", "b"] }])), [
    ["error", "agent_skill_duplicate", "agent:fixture-author", "skills.1", "Skill a is linked more than once."],
    ["error", "agent_template_duplicate", "agent:fixture-author", "templates.2", "Template b is linked more than once."],
  ]);
});

test("lint reserves the team-standards Skill ID for the generated standards skill", () => {
  assert.deepEqual(codes(core.lintStandards([skill({ id: "team-standards" })])), [
    ["error", "skill_reserved_id", "skill:team-standards", "id",
      "The Skill ID team-standards is reserved for the generated team standards. Choose another ID."],
  ]);
  assert.deepEqual(core.lintStandards([template({ id: "team-standards" }), command({ id: "team-standards" })]), []);
  // A catalog that already approved it still compiles: a warning there, never a failed build or pull.
  assert.deepEqual(codes(core.lintStandards([skill({ id: "team-standards" })], { catalog: true })), [
    ["warning", "skill_reserved_id", "skill:team-standards", "id",
      "The Skill ID team-standards is reserved for the generated team standards, so native export leaves this Skill out. Choose another ID."],
  ]);
});

test("linkedKeys names every linked item once, by key, in authored order", () => {
  assert.deepEqual(core.linkedKeys(skill({ rules: ["team/a", "team/b"], templates: ["pr-description"] })),
    ["rule:team/a", "rule:team/b", "template:pr-description"]);
  assert.deepEqual(core.linkedKeys({ kind: "agent", id: "x", rules: ["team/**"], skills: ["create-pr"], templates: ["t"] }),
    ["skill:create-pr", "template:t"]);
  assert.deepEqual(core.linkedKeys(template({ id: "x" })), []);
});

test("canonical JSON leaves out empty link lists, so existing digests keep their pins", async () => {
  // Pins from canonical.test.mjs and the golden Agent Profile: absent and empty links are the same item.
  for (const [item, hash] of [[skill(), "8a03f4afd8e0"], [command(), "e868b3d879eb"]]) {
    const empty = { ...item, rules: [], templates: [] };
    assert.equal(core.canonicalize(empty), core.canonicalize(item), item.kind);
    assert.equal(await core.digest(empty), hash, item.kind);
  }
  const agent = agentOf(await golden());
  assert.equal(core.canonicalize({ ...agent, skills: [], templates: [] }), core.canonicalize(agent));
  assert.equal(await core.digest({ ...agent, skills: [], templates: [] }), await core.digest(agent));
});

test("canonical JSON keeps links in authored order, and they count toward the digest", async () => {
  const linked = skill({ rules: ["team/pr-size", "team/commits"], templates: ["pr-description"] });
  assert.equal(core.canonicalize(linked), '{"body":"# Create a pull request\\n\\nPush one new branch, then open the pull request.\\n",'
    + '"description":"Use when a step opens the pull request.","id":"create-pr","kind":"skill","name":"Create a pull request",'
    + '"rules":["team/pr-size","team/commits"],"templates":["pr-description"]}');
  const hash = await core.digest(linked);
  assert.notEqual(hash, await core.digest(skill()));
  assert.notEqual(await core.digest({ ...linked, rules: ["team/commits", "team/pr-size"] }), hash);
  assert.notEqual(await core.digest({ ...linked, templates: ["review-notes"] }), hash);
  const linkedCommand = command({ rules: ["team/commits"], templates: ["review-notes", "pr-description"] });
  assert.match(core.canonicalize(linkedCommand), /"rules":\["team\/commits"\],"templates":\["review-notes","pr-description"\]\}$/u);
  const agent = agentOf(await golden());
  const linkedAgent = { ...agent, skills: ["ship-it", "create-pr"], templates: ["review-notes"] };
  assert.match(core.canonicalize(linkedAgent), /"skills":\["ship-it","create-pr"\],"skip":false,"templates":\["review-notes"\]\}$/u);
  assert.notEqual(await core.digest(linkedAgent), await core.digest(agent));
});

test("usesLinks is true only for a Skill, Command or Agent Profile with a non-empty link list", async () => {
  const agent = agentOf(await golden());
  for (const item of [skill({ rules: ["a/b"] }), skill({ templates: ["x"] }), command({ rules: ["a/b"] }), command({ templates: ["x"] }),
    { ...agent, skills: ["x"] }, { ...agent, templates: ["x"] }]) {
    assert.equal(core.usesLinks(item), true, JSON.stringify(item));
  }
  for (const item of [skill(), skill({ rules: [], templates: [] }), command(), template(), agent, { ...agent, skills: [], templates: [] }]) {
    assert.equal(core.usesLinks(item), false, JSON.stringify(item));
  }
});

test("compile writes format 7 only when an item uses links, and formats up to 6 refuse them", async () => {
  const base = await golden();
  const plain = [...base, skill(), template(), command()];
  const before = (await core.compileStandards(plain, options)).snapshot;
  assert.equal(before.format, 6);
  // Empty link lists change nothing: same format, same bytes.
  const empty = (await core.compileStandards([...withAgent(base, { skills: [], templates: [] }), skill({ rules: [], templates: [] }),
    template(), command({ rules: [], templates: [] })], options)).snapshot;
  assert.equal(JSON.stringify(empty), JSON.stringify(before));
  // The Skills-only catalog keeps its pinned bytes from compile.test.mjs.
  const skillsOnly = (await core.compileStandards([...base, skill({ templates: [] }), template()], options)).snapshot;
  assert.equal(skillsOnly.format, 4);

  const cases = [
    [[...base, skill({ rules: ["sample/cafe"] })], "skill", "rules"],
    [[...base, template(), skill({ templates: ["pr-description"] })], "skill", "templates"],
    [[...base, command({ rules: ["sample/cafe"] })], "command", "rules"],
    [[...base, template(), command({ templates: ["pr-description"] })], "command", "templates"],
    [[...withAgent(base, { skills: ["create-pr"] }), skill()], "agent", "skills"],
    [[...withAgent(base, { templates: ["pr-description"] }), template()], "agent", "templates"],
  ];
  for (const [items, kind, field] of cases) {
    const { snapshot, diagnostics } = await core.compileStandards(items, options);
    assert.ok(snapshot, JSON.stringify(diagnostics));
    assert.equal(snapshot.format, 7, `${kind}.${field}`);
    assert.equal(snapshot.min_runtime, "0.0.6");
    assert.deepEqual(core.snapshotSchema.parse(snapshot), snapshot);
    const index = snapshot.items.findIndex((item) => item.kind === kind);
    assert.equal(snapshot.items[index][field].length, 1);
    for (const older of [{ format: 6, min_runtime: "0.0.5" }, { format: 5, min_runtime: "0.0.4" }, { format: 4, min_runtime: "0.0.3" },
      { format: 3, min_runtime: "0.0.2" }, { format: 2, min_runtime: "0.0.1" }]) {
      const result = core.snapshotSchema.safeParse({ ...snapshot, ...older });
      assert.equal(result.success, false, JSON.stringify(older));
      assert.ok(result.error.issues.some(({ path, message }) => path.join(".") === `items.${index}.${field}` && /format 7/u.test(message)),
        JSON.stringify(result.error.issues));
    }
    assert.equal(core.snapshotSchema.safeParse({ ...snapshot, min_runtime: "0.0.5" }).success, false);
  }

  // Format 7 keeps link order as authored and is a superset of format 6.
  const all = (await core.compileStandards([...withAgent(base, { skills: ["create-pr"], templates: ["pr-description"] }),
    skill({ rules: ["sample/cafe"], templates: ["pr-description"] }), template(), template({ id: "review-notes" }),
    command({ rules: ["sample/cafe"], templates: ["review-notes", "pr-description"] })], options)).snapshot;
  assert.equal(all.format, 7);
  assert.deepEqual(all.items.find(({ kind }) => kind === "command").templates, ["review-notes", "pr-description"]);
  assert.equal(core.snapshotSchema.safeParse({ ...before, format: 7, min_runtime: "0.0.6" }).success, true);
  assert.deepEqual(core.snapshotCompatibility.links, { format: 7, min_runtime: "0.0.6" });
  assert.notEqual(sha256(all), sha256(before));
});
