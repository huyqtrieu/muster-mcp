import assert from "node:assert/strict";
import { test } from "node:test";
import * as core from "@std/core";
import { command, goldenStandards } from "../test-support/fixtures.mjs";

const options = { version: 1, today: "2026-01-01" };

test("native lean export writes each Command as a Claude Code command file", async () => {
  const golden = await core.loadStandards(goldenStandards());
  const before = core.renderNativeLean((await core.compileStandards(golden, options)).snapshot);
  const tidy = command({ id: "tidy", description: "Tidy up the branch.", argument_hint: undefined, body: "Tidy the branch." });
  const { snapshot, diagnostics } = await core.compileStandards([...golden, command(), tidy], options);
  assert.ok(snapshot, JSON.stringify(diagnostics));
  const files = core.renderNativeLean(snapshot);
  // Claude Code spells the key argument-hint, and leaves it out when there is no hint.
  assert.deepEqual(files.filter(({ path }) => path.startsWith(".claude/commands/")), [{
    path: ".claude/commands/review-pr.md",
    text: '---\ndescription: Review a pull request against the team standards.\nargument-hint: "[pr-number]"\n---\n\n'
      + "Review pull request $ARGUMENTS.\n\nList blocking findings first.\n",
  }, {
    path: ".claude/commands/tidy.md",
    text: "---\ndescription: Tidy up the branch.\n---\n\nTidy the branch.\n",
  }]);
  // Everything else is exactly what a catalog without Commands exports.
  assert.deepEqual(files.filter(({ path }) => !path.startsWith(".claude/commands/")), before);
});

const linkedFiles = [
  { path: "settings.yaml", text: "brief_chars: 6000\nread_chars: 4000\npull_chars: 8000\ncompact_chars: 8000\ninject_on_read: true\ntasks: {}\n" },
  { path: "rules/team/pr-size.yaml", text: "when: {}\nlevel: should\nsummary: Pull request size\nbody: Keep a pull request under 400 changed lines.\nowner: sample\nreview_by: 2099-01-01\n" },
  { path: "rules/team/commits.yaml", text: "when: {paths: [\"**/*\"]}\nlevel: must\nsummary: Commit subjects\nbody: Write commit subjects in the imperative.\nowner: sample\nreview_by: 2099-01-01\n" },
  { path: "templates/pr-description.md", text: "---\nname: Pull request description\ndescription: The pull request description.\n---\n\n## Summary\n" },
  { path: "templates/review-notes.md", text: "---\nname: Review notes\ndescription: What a review hands on.\n---\n\n## Blocking\n" },
  { path: "skills/create-pr/SKILL.md", text: "---\nname: Create a pull request\ndescription: Use when a step opens the pull request.\n" +
    "rules: [team/pr-size, team/commits]\ntemplates: [pr-description]\n---\n\nPush one new branch, then open the pull request.\n" },
  { path: "skills/plain/SKILL.md", text: "---\nname: Plain\ndescription: A Skill with no links.\n---\n\nDo the plain thing.\n" },
  { path: "commands/review-pr.md", text: "---\nname: Review a pull request\ndescription: Review a pull request against the team standards.\n" +
    "argument_hint: \"[pr-number]\"\nrules: [team/commits]\ntemplates: [review-notes]\n---\n\nReview pull request $ARGUMENTS.\n" },
  { path: "agents/reviewer.yaml", text: "instructions: Review the change.\ndone: []\nrules: [\"team/**\"]\nkits: []\nbrief_cap: 5000\nskip: false\n" +
    "skills: [create-pr]\ntemplates: [review-notes]\n" },
  { path: "agents/coder.yaml", text: "instructions: Write the change.\ndone: []\nrules: []\nkits: []\nbrief_cap: 5000\nskip: false\n" },
];

test("native lean export writes every Skill, and Commands and Agent Profiles with what they link", async () => {
  const { snapshot, diagnostics } = await core.compileStandards(await core.loadStandards(linkedFiles), options);
  assert.ok(snapshot, JSON.stringify(diagnostics));
  const files = core.renderNativeLean(snapshot);
  assert.deepEqual(files.map(({ path }) => path), [
    ".claude/rules/team/commits.md", ".claude/skills/team-standards/SKILL.md", ".claude/skills/create-pr/SKILL.md",
    ".claude/skills/plain/SKILL.md", ".claude/agents/coder.md", ".claude/agents/reviewer.md", ".claude/commands/review-pr.md",
  ]);
  const text = (path) => files.find((file) => file.path === path).text;
  assert.equal(text(".claude/skills/create-pr/SKILL.md"), `---
name: create-pr
description: Use when a step opens the pull request.
---

Push one new branch, then open the pull request.

## Rules to follow first
Follow these approved Rules before you start.
### team/pr-size (should)
Keep a pull request under 400 changed lines.

### team/commits (must)
Write commit subjects in the imperative.

## Output format
Write your output in this format.
### pr-description — Pull request description
## Summary
`);
  assert.equal(text(".claude/skills/plain/SKILL.md"), "---\nname: plain\ndescription: A Skill with no links.\n---\n\nDo the plain thing.\n");
  assert.equal(text(".claude/commands/review-pr.md"), `---
description: Review a pull request against the team standards.
argument-hint: "[pr-number]"
---

Review pull request $ARGUMENTS.

## Rules to follow first
Follow these approved Rules before you start.
### team/commits (must)
Write commit subjects in the imperative.

## Output format
Write your output in this format.
### review-notes — Review notes
## Blocking
`);
  // The profile preloads its Skills after the team standards; its Skills bring their own Rules and Templates.
  assert.equal(text(".claude/agents/reviewer.md"), `---
name: reviewer
description: Performs this team Role using the generated standards.
omitClaudeMd: true
skills: [team-standards, create-pr]
---

Carry out the assigned task using the preloaded team standards.

## Output format
Write your output in this format.
### review-notes — Review notes
## Blocking
`);
  assert.equal(text(".claude/agents/coder.md"), "---\nname: coder\ndescription: Performs this team Role using the generated standards.\n" +
    "omitClaudeMd: true\nskills: [team-standards]\n---\n\nCarry out the assigned task using the preloaded team standards.\n");
});

test("a catalog with a Skill named team-standards still compiles, and native export keeps the generated one", async () => {
  const reserved = { path: "skills/team-standards/SKILL.md", text: "---\nname: Mine\ndescription: An old Skill.\n---\n\nOld text.\n" };
  const withReserved = linkedFiles.map((file) => file.path === "agents/coder.yaml"
    ? { ...file, text: file.text + "skills: [team-standards]\n" } : file);
  const { snapshot, diagnostics } = await core.compileStandards(await core.loadStandards([...withReserved, reserved]), options);
  assert.ok(snapshot, JSON.stringify(diagnostics));
  assert.deepEqual(diagnostics.filter(({ code }) => code === "skill_reserved_id").map(({ severity }) => severity), ["warning"]);
  const files = core.renderNativeLean(snapshot);
  const standards = files.filter(({ path }) => path === ".claude/skills/team-standards/SKILL.md");
  assert.equal(standards.length, 1);
  assert.match(standards[0].text, /^---\nname: team-standards\n/u);
  assert.match(files.find(({ path }) => path === ".claude/agents/coder.md").text, /\nskills: \[team-standards\]\n/u);
});
