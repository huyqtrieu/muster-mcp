import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { authoredItemSchema, lintStandards, loadStandards } from "@std/core";
import { command, goldenStandards, skill, template } from "../test-support/fixtures.mjs";

const corpus = new URL("../../../fixtures/lint/", import.meta.url);
const fixture = (group, path) => ({
  path,
  text: readFileSync(new URL(`${group}/${path}`, corpus), "utf8"),
});

test("lint reports distinct hard diagnostics for hidden Unicode and synthetic secret shapes", async () => {
  const settings = goldenStandards().find(({ path }) => path === "settings.yaml");
  const items = await loadStandards([settings, fixture("bad", "rules/hidden.yaml")]);
  const rule = items.find((item) => item.kind === "rule");
  const dummyKey = "AKIA" + "0".repeat(16);
  rule.body += `\nSynthetic access key ${dummyKey}`;
  const diagnostics = lintStandards(items);
  assert.deepEqual(diagnostics.map(({ code }) => code).sort(), [
    "secret_aws_key", "unicode_bidi", "unicode_format", "variation_selector", "variation_selector_supplementary",
  ]);
  for (const { severity, kind, id, field, message } of diagnostics) {
    assert.deepEqual({ severity, kind, id, field }, { severity: "error", kind: "rule", id: "hidden", field: "body" });
    assert.ok(message.length > 0);
    assert.ok(!message.includes(dummyKey));
  }
});

async function itemsByKind() {
  return Object.fromEntries((await loadStandards(goldenStandards())).map((item) => [item.kind, item]));
}

test("lint reports each authored size limit at its own field", async () => {
  const { rule, agent, stack, kit, project } = await itemsByKind();
  const body = (length) => "x".repeat(length);
  const cases = [
    ["rule_body_limit", "body", { ...rule, body: body(1201) }],
    ["rule_summary_limit", "summary", { ...rule, summary: body(201) }],
    ["keyword_count_limit", "keywords", { ...rule, keywords: Array.from({ length: 13 }, (_, i) => `sample${i}`) }],
    ["keyword_length_limit", "keywords.0", { ...rule, keywords: [body(41)] }],
    ["profile_instructions_limit", "instructions", { ...agent, instructions: body(1001) }],
    ["profile_done_count_limit", "done", { ...agent, done: Array(7).fill("Sample check") }],
    ["profile_done_item_limit", "done.0", { ...agent, done: [body(121)] }],
    ["profile_role_section_limit", "instructions", { ...agent, instructions: body(950), done: [body(120), body(94)] }],
    ["profile_brief_cap", "brief_cap", { ...agent, brief_cap: 6001 }],
    ["native_description_limit", "native.description", { ...agent, native: { ...agent.native, description: body(201) } }],
    ["stack_facts_limit", "facts", { ...stack, facts: body(261) }],
    ["kit_summary_limit", "summary", { ...kit, summary: body(81) }],
    ["kit_index_limit", "summary", { ...kit, id: body(20), summary: body(73) }],
    ["project_config_limit", "config", { ...project, config: { test: body(570) } }],
    ["kit_file_limit", "files.0.body", { ...kit, files: [{ ...kit.files[0], body: body(40001) }] }],
    ["kit_total_limit", "files", {
      ...kit, files: Array.from({ length: 4 }, (_, i) => ({ ...kit.files[0], path: `sample${i}.txt`, body: body(30001) })),
    }],
  ];
  for (const [code, field, item] of cases) {
    const errors = lintStandards([item]).filter(({ severity }) => severity === "error");
    assert.deepEqual(errors.map((error) => [error.code, error.field, error.id]), [[code, field, item.id]], code);
  }
});

test("lint counts padding in authored text that can reach delivery", async () => {
  const { rule, agent, stack, kit, project } = await itemsByKind();
  const padded = (length) => `example${" ".repeat(length - 7)}`;
  const cases = [
    ["rule_body_limit", { ...rule, body: padded(1207) }],
    ["rule_summary_limit", { ...rule, summary: padded(201) }],
    ["native_description_limit", { ...agent, native: { ...agent.native, description: padded(201) } }],
    ["stack_facts_limit", { ...stack, facts: padded(261) }],
    ["kit_file_limit", { ...kit, files: [{ ...kit.files[0], body: padded(40001) }] }],
    ["project_config_limit", { ...project, config: { do_not_touch: [padded(601)] } }],
  ];
  for (const [code, item] of cases) {
    const errors = lintStandards([item]).filter(({ severity }) => severity === "error");
    assert.ok(errors.some((error) => error.code === code), `${code}: ${JSON.stringify(errors)}`);
  }
});

test("lint accepts exactly the ROLE and rendered PROJECT character budgets", async () => {
  const { agent, project } = await itemsByKind();
  assert.deepEqual(lintStandards([
    { ...agent, instructions: "x".repeat(950), done: ["x".repeat(120), "x".repeat(93)] },
    { ...project, config: { test: "x".repeat(569) } },
  ]), []);
});

test("lint rejects a Stack line already over budget without a detected version", async () => {
  const { stack } = await itemsByKind();
  const facts = "x".repeat(260);
  const id = "s".repeat(50);
  const diagnostics = lintStandards([{ ...stack, id, facts }]);
  assert.deepEqual(diagnostics.map(({ severity, code, kind, id, field }) => [severity, code, kind, id, field]),
    [["error", "stack_line_limit", "stack", id, "facts"]]);
  assert.match(diagnostics[0].message, /at least 318 characters/u);
  assert.deepEqual(lintStandards([{ ...stack, id: "s".repeat(32), facts }]), []);
  assert.deepEqual(lintStandards([{ ...stack, id: "s".repeat(295), facts: undefined }])
    .map(({ code, field }) => [code, field]), [["stack_line_limit", "id"]]);
});

test("lint rejects unsafe Kit paths and malformed globs in each scoped field", async () => {
  const { rule, agent, kit, project } = await itemsByKind();
  const bad = "example/[unfinished";
  const kitWithPath = (path) => ({ ...kit, files: [{ ...kit.files[0], path }] });
  const cases = [
    ["kit_path_parent", "files.0.path", kitWithPath("example/../snippet.txt")],
    ["kit_path_absolute", "files.0.path", kitWithPath("/snippet.txt")],
    ["kit_path_invalid", "files.0.path", kitWithPath("example\\snippet.txt")],
    ["invalid_glob", "when.paths.0", { ...rule, when: { paths: [bad] } }],
    ["invalid_glob", "when.paths.0", { ...kit, when: { paths: [bad] } }],
    ["invalid_glob", "rules.0", { ...agent, rules: [bad] }],
    ["invalid_glob", "match.roots.0", { ...project, match: { ...project.match, roots: ["/fixture/[bad"] } }],
    ["invalid_glob", "ungated.0", { ...project, ungated: [bad] }],
    ["invalid_glob", "config.do_not_touch.0", { ...project, config: { do_not_touch: [bad] } }],
  ];
  for (const [code, field, item] of cases) {
    const errors = lintStandards([item]).filter(({ severity }) => severity === "error");
    assert.deepEqual(errors.map((error) => [error.code, error.field]), [[code, field]], field);
  }
  assert.deepEqual(lintStandards([{ ...project, match: { ...project.match, roots: ["/fixture/**"] } }]), []);
});

test("lint rejects nonliteral keywords and contradictions in a Fixture without selecting rules", async () => {
  const { rule, fixture, settings } = await itemsByKind();
  const diagnostics = lintStandards([
    { ...rule, keywords: ["sample.*"] },
    { ...fixture, absent: fixture.expect },
    { ...settings, tasks: { exercise: [""] } },
  ]);
  assert.deepEqual(diagnostics.map(({ severity, code, kind, field }) => [severity, code, kind, field]), [
    ["error", "keyword_format", "rule", "keywords.0"],
    ["error", "fixture_expect_absent", "fixture", "absent.0"],
    ["error", "keyword_format", "settings", "tasks.exercise.0"],
  ]);
});

test("lint leaves URL, shell-pipe, overdue, common-keyword and must-keyword findings advisory", async () => {
  const settings = goldenStandards().find(({ path }) => path === "settings.yaml");
  const items = await loadStandards([settings, fixture("good", "rules/advisory.yaml")]);
  const warnings = lintStandards(items, { today: "2026-12-11" });
  assert.ok(warnings.every(({ severity, id }) => severity === "warning" && id === "advisory"));
  assert.deepEqual(warnings.map(({ code, field }) => `${code}:${field}`).sort(), [
    "keyword_stop_word:keywords.0",
    "keyword_stop_word:keywords.1",
    "keyword_stop_word:keywords.2",
    "must_keyword_gate:keywords",
    "review_overdue:review_by",
    "shell_pipe:body",
    "url:body",
  ]);
  const rule = items.find((item) => item.kind === "rule");
  assert.ok(!lintStandards([rule], { today: rule.review_by }).some(({ code }) => code === "review_overdue"));
});

test("lint warns about Rule tags and Agent Profile defaults missing from an available vocabulary", async () => {
  const { rule, agent, settings } = await itemsByKind();
  const items = [
    { ...rule, tasks: ["unlisted"] },
    { ...agent, default_task: "unlisted" },
  ];
  assert.deepEqual(lintStandards(items), []);
  assert.deepEqual(lintStandards([...items, settings]).map(({ severity, code, kind, field }) =>
    [severity, code, kind, field]), [
    ["warning", "unknown_task", "rule", "tasks.0"],
    ["warning", "unknown_task", "agent", "default_task"],
  ]);
  assert.deepEqual(lintStandards([{ ...settings, tasks: { exercise: ["add", "new"] } }]), []);
});

test("lint warns only after eight native Agent Profiles (OD6)", async () => {
  const { agent } = await itemsByKind();
  const native = Array.from({ length: 9 }, (_, i) => ({ ...agent, id: `sample-profile-${i + 1}` }));
  const nonNative = { ...agent, id: "sample-nonnative", native: undefined };
  assert.deepEqual(lintStandards([...native.slice(0, 8), nonNative]), []);
  const diagnostics = lintStandards([nonNative, ...native.reverse()]);
  assert.deepEqual(diagnostics.map(({ severity, code, id, field }) => [severity, code, id, field]), [
    ["warning", "native_role_count", "sample-profile-9", "native.description"],
  ]);
});

test("lint accepts the complete synthetic golden package without diagnostics", async () => {
  assert.deepEqual(lintStandards(await loadStandards(goldenStandards()), { today: "2026-12-11" }), []);
});

test("lint requires a Skill or Template body of 1 to 20,000 characters", () => {
  for (const item of [skill(), template(), command()]) {
    assert.deepEqual(lintStandards([item]), [], item.kind);
    for (const [body, code] of [["", `${item.kind}_body`], [" \n\t", `${item.kind}_body`],
      ["x".repeat(20001), `${item.kind}_body_limit`], ["😀".repeat(20001), `${item.kind}_body_limit`]]) {
      const errors = lintStandards([{ ...item, body }]).filter(({ severity }) => severity === "error");
      assert.deepEqual(errors.map((error) => [error.code, error.kind, error.id, error.field]),
        [[code, item.kind, item.id, "body"]], `${item.kind} ${body.length}`);
    }
    assert.deepEqual(lintStandards([{ ...item, body: "😀".repeat(20000) }]), [], item.kind);
  }
});

test("lint requires a Skill or Template name that is not blank", () => {
  for (const item of [skill(), template(), command()]) {
    for (const name of [" ", " \n\t"]) {
      const errors = lintStandards([{ ...item, name }]).filter(({ severity }) => severity === "error");
      assert.deepEqual(errors.map((error) => [error.code, error.kind, error.id, error.field]),
        [[`${item.kind}_name`, item.kind, item.id, "name"]], `${item.kind} ${JSON.stringify(name)}`);
    }
  }
});

test("lint requires a Skill or Template description that is not blank", () => {
  for (const item of [skill(), template(), command()]) {
    for (const description of [" ", " \n\t"]) {
      const errors = lintStandards([{ ...item, description }]).filter(({ severity }) => severity === "error");
      assert.deepEqual(errors.map((error) => [error.code, error.kind, error.id, error.field]),
        [[`${item.kind}_description`, item.kind, item.id, "description"]], `${item.kind} ${JSON.stringify(description)}`);
    }
  }
});

test("Skill and Template IDs are one lowercase-hyphen segment of at most 64 characters", () => {
  for (const make of [skill, template, command]) {
    const kind = make().kind;
    for (const id of ["create-pr", "a", "pr2", "x".repeat(64)]) {
      assert.ok(authoredItemSchema.safeParse(make({ id })).success, `${kind} ${id}`);
    }
    for (const id of ["", "Create-PR", "create_pr", "team/create-pr", "-create", "create-", "create--pr", "x".repeat(65), "créer"]) {
      const result = authoredItemSchema.safeParse(make({ id }));
      assert.equal(result.success, false, `${kind} ${id}`);
      assert.deepEqual(result.error.issues.map(({ path }) => path.join(".")), ["id"], `${kind} ${id}`);
    }
    assert.ok(authoredItemSchema.safeParse(make({ name: "n".repeat(120) })).success, kind);
    for (const invalid of [{ name: "" }, { name: "n".repeat(121) }, { description: undefined }, { body: undefined }, { extra: true }]) {
      assert.equal(authoredItemSchema.safeParse(make(invalid)).success, false, `${kind} ${JSON.stringify(invalid)}`);
    }
  }
});

test("lint names the Command in plain language", () => {
  const messages = (fields) => lintStandards([command(fields)]).filter(({ severity }) => severity === "error")
    .map(({ code, field, message }) => [code, field, message]);
  assert.deepEqual(messages({ name: " " }), [["command_name", "name", "Name the Command."]]);
  assert.deepEqual(messages({ description: " " }), [["command_description", "description", "Describe what the Command does."]]);
  assert.deepEqual(messages({ body: " " }), [["command_body", "body", "Write the Command's prompt."]]);
});

test("lint keeps a Command's argument hint to one short line", () => {
  assert.deepEqual(lintStandards([command({ argument_hint: undefined })]), []);
  assert.deepEqual(lintStandards([command({ argument_hint: "a".repeat(100) })]), []);
  for (const [argument_hint, code] of [["", "command_argument_hint"], [" ", "command_argument_hint"],
    ["[pr]\n[branch]", "command_argument_hint"], ["a".repeat(101), "command_argument_hint_limit"]]) {
    const errors = lintStandards([command({ argument_hint })]).filter(({ severity }) => severity === "error");
    assert.deepEqual(errors.map((error) => [error.code, error.kind, error.id, error.field]),
      [[code, "command", "review-pr", "argument_hint"]], JSON.stringify(argument_hint));
  }
});

test("lint warns when no protected branch matches a project's base branch", async () => {
  const { project } = await itemsByKind();
  const findings = (git) => lintStandards([{ ...project, git }]);
  const [warning, ...rest] = findings({ base_branch: "develop", protected_branches: ["main", "release/*"] });
  assert.deepEqual(rest, []);
  assert.deepEqual({ ...warning, message: undefined }, {
    severity: "warning", code: "project_base_unprotected", kind: "project", id: project.id, field: "git.protected_branches",
    message: undefined,
  });
  assert.match(warning.message, /"develop"/u);
  for (const protectedBranches of [["main", "develop"], ["Develop"], ["dev*"], ["**"]]) {
    assert.deepEqual(findings({ base_branch: "develop", protected_branches: protectedBranches }), [], protectedBranches.join());
  }
  assert.deepEqual(lintStandards([project]), []);
});
