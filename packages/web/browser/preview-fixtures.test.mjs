import assert from "node:assert/strict";
import { test } from "node:test";
import { authoredItemSchema, lintStandards, producedKind, workflowEdges } from "@std/core";
import fixtures from "../../../fixtures/authoring-preview.json" with { type: "json" };

const keyFor = ({ kind, id }) => `${kind}:${id}`;
const workflows = fixtures.items.filter(({ kind }) => kind === "workflow");
const changes = fixtures.actions.filter(({ type }) => type === "change");
const statusOf = (key) => changes.find(({ keys }) => keys.includes(key))?.status ?? "draft";

test("every preview item matches the schema and lints without errors", () => {
  for (const item of fixtures.items) assert.equal(authoredItemSchema.safeParse(item).success, true, `${keyFor(item)} matches the schema`);
  const errors = lintStandards(fixtures.items).filter(({ severity }) => severity === "error");
  assert.deepEqual(errors, []);
});

test("the preview workflows cover the shapes the canvas shows, with one draft that has a warning", () => {
  assert.deepEqual(workflows.map(keyFor), [
    "workflow:demo/feature-delivery", "workflow:demo/parallel-implementation", "workflow:demo/research-first",
    "workflow:demo/issue-triage", "workflow:demo/hotfix-fast-path",
  ]);
  const findings = Object.fromEntries(workflows.map((item) => [item.id,
    lintStandards(fixtures.items).filter((entry) => entry.kind === "workflow" && entry.id === item.id).map(({ severity, code }) => `${severity}: ${code}`)]));
  assert.deepEqual(findings, {
    "demo/feature-delivery": [], "demo/parallel-implementation": [], "demo/research-first": [], "demo/issue-triage": [],
    "demo/hotfix-fast-path": ["warning: workflow_unapproved_plan"],
  });
  assert.deepEqual(Object.fromEntries(workflows.map((item) => [item.id, statusOf(keyFor(item))])), {
    "demo/feature-delivery": "approved", "demo/parallel-implementation": "approved", "demo/research-first": "open",
    "demo/issue-triage": "approved", "demo/hotfix-fast-path": "draft",
  });

  const [sequence, parallel] = workflows;
  assert.deepEqual(workflowEdges(sequence).back, [{ from: "review", to: "implement", when: "changes_requested", max_rounds: 3 }]);
  // Feature delivery ends by opening the pull request once the review approves the patch.
  const openPr = sequence.steps.at(-1);
  assert.equal(openPr.id, "open-pr");
  assert.equal(producedKind(openPr), "pull-request");
  assert.deepEqual(openPr.inputs, ["patch"]);
  assert.deepEqual([openPr.agent.skills, openPr.agent.templates], [["create-pr"], ["pr-description"]]);
  assert.deepEqual(sequence.edges.filter(({ to }) => to === "open-pr"), [{ from: "review", to: "open-pr", when: "approved" }]);
  const branches = parallel.edges.filter(({ from }) => from === "approve-plan").map(({ to }) => to);
  assert.equal(branches.length, 2);
  const compare = parallel.steps.find(({ id }) => id === "compare");
  assert.deepEqual(compare.inputs, ["plan", "patch-claude", "patch-codex"]);
  assert.equal(producedKind(compare), "patch");
  assert.equal(workflows.find(({ id }) => id === "demo/issue-triage").steps.length, 2);
});

test("the preview approves a sample Command and registers Tech stack labels that its items carry", () => {
  assert.equal(statusOf("command:review-pr"), "approved");
  assert.deepEqual(fixtures.labels.map(({ facet, value }) => `${facet}:${value}`),
    ["stacks:TypeScript", "stacks:React", "stacks:NestJS", "stacks:Python"]);
  const registered = new Set(fixtures.labels.map(({ value }) => value));
  const labelled = fixtures.items.filter(({ classification }) => classification);
  for (const item of labelled) for (const stack of item.classification.stacks) assert.ok(registered.has(stack), `${keyFor(item)}: ${stack}`);
  assert.deepEqual([...new Set(labelled.map(({ kind }) => kind))].sort(), ["command", "rule", "skill", "template", "workflow"]);
});

test("the preview approves the pull request Skill and Template before the workflow that uses them", () => {
  const position = (key) => changes.findIndex(({ keys }) => keys.includes(key));
  for (const key of ["skill:create-pr", "template:pr-description"]) {
    assert.equal(statusOf(key), "approved", key);
    assert.ok(position(key) < position("workflow:demo/feature-delivery"), `${key} is approved first`);
  }
  assert.ok(fixtures.items.findIndex(({ kind }) => kind === "skill") < fixtures.items.findIndex(({ kind }) => kind === "workflow"));
  const skill = fixtures.items.find(({ kind, id }) => kind === "skill" && id === "create-pr").body;
  // One commit on the approved base, a new branch, the pull request opened with gh, and a stop without credentials.
  for (const taught of ["--base <base-branch>", "--head <branch>", "--title", "--body-file", "gh pr create", "headRevision"]) {
    assert.ok(skill.includes(taught), taught);
  }
  assert.match(skill, /one commit/u);
  assert.match(skill, /stop and ask the user/iu);
  // The commit's tree is the reviewed tree and its only parent the approved base, checked before anything is pushed.
  const order = ["apply --index --whitespace=nowarn", "write-tree", "commit --no-verify", "rev-parse HEAD^{tree}", "rev-parse HEAD^@", "push origin"]
    .map((taught) => [taught, skill.indexOf(taught)]);
  for (const [taught, at] of order) assert.ok(at >= 0, taught);
  assert.deepEqual(order.map(([taught]) => taught), [...order].sort((a, b) => a[1] - b[1]).map(([taught]) => taught));
  assert.match(skill, /--no-verify` skips the commit hooks, because a hook must not change the reviewed tree/u);
  const submit = skill.slice(skill.indexOf("Submit the pull-request record"));
  for (const field of ["kind", "step", "session", "baseRevision", "patchSha256", "branch", "headRevision", "url", "description"]) {
    assert.ok(submit.includes(`\`${field}\``), field);
  }
  assert.doesNotMatch(skill, /git push (?:-f|--force)|\+refs|gh pr merge|git merge/u);
  const template = fixtures.items.find(({ kind, id }) => kind === "template" && id === "pr-description").body;
  assert.deepEqual(template.match(/^## .+$/gmu), ["## Summary", "## Why", "## How it was tested", "## Risks"]);
});

test("the preview links the pull request Skill, the review Command and the reviewer profile to items it has", () => {
  const find = (kind, id) => fixtures.items.find((item) => item.kind === kind && item.id === id);
  const linksOf = ({ rules, skills, templates }) => ({ rules, skills, templates });
  assert.deepEqual(linksOf(find("skill", "create-pr")),
    { rules: ["demo/review/visible-diffs", "demo/docs/decision-records"], skills: undefined, templates: ["pr-description"] });
  assert.deepEqual(linksOf(find("command", "review-pr")),
    { rules: ["demo/review/visible-diffs", "demo/testing/boundary-cases"], skills: undefined, templates: undefined });
  assert.deepEqual(linksOf(find("agent", "demo-reviewer")), { rules: ["demo/**"], skills: ["create-pr"], templates: ["pr-description"] });
  // Every link names an item the preview has, as a draft save checks against the workspace.
  const errors = lintStandards(fixtures.items, { workspace: fixtures.items.map(keyFor) }).filter(({ severity }) => severity === "error");
  assert.deepEqual(errors, []);
  // The Skill's Rule about decisions is approved with it; the review Rule stays rejected, so the preview shows both states.
  assert.equal(statusOf("rule:demo/docs/decision-records"), "approved");
  assert.ok(changes.find(({ keys }) => keys.includes("skill:create-pr")).keys.includes("rule:demo/docs/decision-records"));
  assert.equal(statusOf("rule:demo/review/visible-diffs"), "rejected");
  // The review Command delivers one approved Rule, approved with it, and still shows the rejected one as not included.
  assert.equal(statusOf("rule:demo/testing/boundary-cases"), "approved");
  assert.ok(changes.find(({ keys }) => keys.includes("command:review-pr")).keys.includes("rule:demo/testing/boundary-cases"));
  // A seeder saves items in order, and a draft save refuses a link to an item that doesn't exist yet.
  const position = new Map(fixtures.items.map((item, index) => [keyFor(item), index]));
  for (const item of fixtures.items) {
    const linked = [...(item.kind === "agent" ? [] : (item.rules ?? []).map((id) => `rule:${id}`)),
      ...(item.skills ?? []).map((id) => `skill:${id}`), ...(item.templates ?? []).map((id) => `template:${id}`)];
    for (const key of linked) assert.ok(position.get(key) < position.get(keyFor(item)), `${keyFor(item)} comes after ${key}`);
  }
});

test("the preview projects declare a Git workflow each: GitHub flow for demo-api and Git flow for demo-console", () => {
  const git = (id) => fixtures.items.find((item) => item.kind === "project" && item.id === id).git;
  assert.deepEqual(git("demo-api"), { base_branch: "main", protected_branches: ["main"] });
  assert.deepEqual(git("demo-console"), { base_branch: "develop", protected_branches: ["main", "develop", "release/*", "hotfix/*"] });
  // The Skill takes --base from the runbook's Git workflow, falling back to the branch the run started from.
  const skill = fixtures.items.find(({ kind, id }) => kind === "skill" && id === "create-pr").body;
  assert.match(skill, /Git workflow:[^\n]*RUNBOOK\.md|RUNBOOK\.md[^\n]*Git workflow:/u);
  assert.match(skill, /protected branch/u);
  assert.match(skill, /branch protection/u);
});

test("every preview workflow step has a position on the canvas, and no two share one", () => {
  for (const item of workflows) {
    assert.deepEqual(Object.keys(item.layout).sort(), item.steps.map(({ id }) => id).sort(), `${item.id} places every step`);
    const points = Object.values(item.layout).map(({ x, y }) => `${x},${y}`);
    assert.equal(new Set(points).size, points.length, `${item.id} keeps steps apart`);
  }
});
