import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const skillUrl = new URL("../../../plugin/skills/run-workflow/SKILL.md", import.meta.url);

test("the skill pulls standards per file", async () => {
  const text = await readFile(skillUrl, "utf8");
  assert.ok(text.includes("std pull --bundle"));
  const pulls = [...text.matchAll(/std pull ([^\n`]*)/gu)].map((found) => found[1]);
  assert.ok(pulls.length > 0);
  for (const pull of pulls) {
    const flags = [...pull.matchAll(/(?:^|\s)(--[a-z-]+)/gu)].map((found) => found[1]);
    assert.ok(flags.includes("--bundle"), `std pull without --bundle: ${pull}`);
    for (const flag of flags) assert.match(flag, /^--(?:bundle|role|path|task|id)$/u, `unexpected flag ${flag}`);
  }
  for (const [line] of text.matchAll(/^.*std workflow pull .*$/gmu)) {
    assert.doesNotMatch(line, /<paths?\.*>|\.\.\.>/u, "no positional paths in the pull example");
  }
});

test("the plugin skill names only real std commands", async () => {
  const text = await readFile(skillUrl, "utf8");
  const match = /^---\n([\s\S]*?)\n---\n/u.exec(text);
  assert.ok(match, "SKILL.md starts with frontmatter");
  const name = /^name:\s*(.+)$/mu.exec(match[1])?.[1]?.trim();
  const description = /^description:\s*(.+)$/mu.exec(match[1])?.[1]?.trim();
  assert.equal(name, "run-workflow");
  assert.ok(description, "description is not empty");
  const subcommands = new Set([...text.matchAll(/std workflow (\S+)/gu)].map((found) => found[1]));
  assert.ok(subcommands.size > 0);
  for (const sub of subcommands) assert.match(sub, /^(?:pull|prepare|start|validate)$/u, `unknown std workflow ${sub}`);
  // Every command the skill tells the agent to run is a std command; Git and forge commands belong to a step's Skill.
  const blocks = [...text.matchAll(/^ *```sh\n([\s\S]*?)^ *```$/gmu)].map((found) => found[1]);
  assert.ok(blocks.length > 0);
  for (const line of blocks.flatMap((block) => block.split("\n")).map((entry) => entry.trim()).filter(Boolean)) {
    assert.match(line, /^std (?:pull|workflow) /u, `unexpected command ${line}`);
  }
});

test("the skill hands a step its Skills and Templates and stops a pull request without credentials", async () => {
  const text = await readFile(skillUrl, "utf8");
  assert.ok(text.includes("steps/<id>/skills/<skill>/SKILL.md"), "names where a step's Skills are staged");
  assert.ok(text.includes("steps/<id>/templates/<template>.md"), "names where a step's Templates are staged");
  assert.match(text, /std pull --bundle <bundle> --id <[^>\n]*skill:id[^>\n]*template:id>/u);
  assert.match(text, /pull-request/u);
  assert.match(text, /credentials[^\n]*missing[^\n]*stop and ask the user/iu);
  // Before the push: the commit's tree is the one recorded after applying the patch, and its only parent the approved base.
  const prePush = text.split("\n").find((line) => line.includes("Before pushing"));
  assert.ok(prePush, "names the check before the push");
  for (const taught of ["git write-tree", "git apply --index", "--no-verify", "git rev-parse HEAD^{tree}", "git rev-parse HEAD^@", "do not push"]) {
    assert.ok(prePush.includes(taught), taught);
  }
  assert.doesNotMatch(text, /--force|git merge|gh pr merge/u);
});

test("the skill opens the pull request against the base branch the runbook states and leaves protection to the Git host", async () => {
  const text = await readFile(skillUrl, "utf8");
  assert.match(text, /Git workflow[^\n]*--base/u);
  assert.match(text, /baseBranch[^\n]*handoff\.json/u);
  assert.match(text, /protected branch/u);
  assert.match(text, /branch protection[^\n]*Git host/u);
  assert.match(text, /enrolls[^\n]*remote or root/u);
});
