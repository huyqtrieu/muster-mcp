import assert from "node:assert/strict";
import { test } from "node:test";
import * as core from "@std/core";

// Approved snapshot items, as a compiled snapshot holds them; anything not listed here has no approved version.
const prSize = { kind: "rule", id: "team/pr-size", level: "should", body: "Keep a pull request under 400 changed lines." };
const commits = { kind: "rule", id: "team/commits", level: "must", body: "Write commit subjects in the imperative.\n\nOne change per commit." };
const prDescription = { kind: "template", id: "pr-description", name: "Pull request description", body: "## Summary\n\n## Why" };
const reviewNotes = { kind: "template", id: "review-notes", name: "Review notes", body: "## Blocking\n\n## Suggestions" };
const createPr = {
  kind: "skill", id: "create-pr", name: "Create a pull request", description: "Use when a step opens the pull request.",
  body: "Push one new branch, then open the pull request.", rules: ["team/pr-size", "team/draft-only", "team/commits"],
  templates: ["pr-description"],
};
const reviewPr = {
  kind: "command", id: "review-pr", name: "Review a pull request", description: "Review a pull request.", argument_hint: "[pr-number]",
  body: "Review pull request $ARGUMENTS.", rules: ["team/commits"], templates: ["review-notes", "pr-description"],
};
const summarize = {
  kind: "skill", id: "summarize", name: "Summarize a change", description: "Use to summarize a change.",
  body: "Summarize the change in three lines.", rules: ["team/commits"], templates: ["review-notes", "missing-format"],
};
const reviewer = {
  kind: "agent", id: "reviewer", instructions: "Review the change.", done: [], rules: ["team/**"], kits: [], brief_cap: 5000,
  skip: false, skills: ["create-pr", "draft-skill", "summarize"], templates: ["review-notes"],
};
const items = [prSize, commits, prDescription, reviewNotes, createPr, reviewPr, summarize, reviewer];

test("a Skill is delivered with its approved Rules first, its output format and what was left out", () => {
  assert.equal(core.renderDelivered(createPr, items), `Push one new branch, then open the pull request.

## Rules to follow first
Follow these approved Rules before you start.
### team/pr-size (should)
Keep a pull request under 400 changed lines.

### team/commits (must)
Write commit subjects in the imperative.

One change per commit.

## Output format
Write your output in this format.
### pr-description — Pull request description
## Summary

## Why

Not yet approved, so not included: rule:team/draft-only.`);
  const resolved = core.resolveLinks(createPr, items);
  assert.deepEqual(resolved, { rules: [prSize, commits], templates: [prDescription], skills: [], missing: ["rule:team/draft-only"] });
  // The item's own entry is returned, so a caller keeps fields such as a version.
  assert.equal(core.resolveLinks(createPr, [{ ...prSize, version: 3 }]).rules[0].version, 3);
});

test("a Command is delivered with its Rules and Templates in authored order", () => {
  assert.equal(core.renderDelivered(reviewPr, items), `Review pull request $ARGUMENTS.

## Rules to follow first
Follow these approved Rules before you start.
### team/commits (must)
Write commit subjects in the imperative.

One change per commit.

## Output format
Write your output in this format.
### review-notes — Review notes
## Blocking

## Suggestions

### pr-description — Pull request description
## Summary

## Why`);
});

test("an Agent Profile is delivered with its Skills, one hop deep, and each Rule and Template once", () => {
  const resolved = core.resolveLinks(reviewer, items);
  assert.deepEqual(resolved.rules, []);
  assert.deepEqual(resolved.templates, [reviewNotes]);
  assert.deepEqual(resolved.skills.map(({ item, rules, templates, missing }) => [item.id, rules.map(({ id }) => id),
    templates.map(({ id }) => id), missing]), [
    ["create-pr", ["team/pr-size", "team/commits"], ["pr-description"], ["rule:team/draft-only"]],
    ["summarize", ["team/commits"], ["review-notes"], ["template:missing-format"]],
  ]);
  assert.deepEqual(resolved.missing, ["skill:draft-skill", "rule:team/draft-only", "template:missing-format"]);
  // The profile's rules bind it to Rules for Briefs and are not delivered here.
  assert.equal(core.renderDelivered(reviewer, items), `Review the change.

## Skills
Use these approved Skills when the task calls for them.
### create-pr — Create a pull request
Use when a step opens the pull request.

Push one new branch, then open the pull request.

### summarize — Summarize a change
Use to summarize a change.

Summarize the change in three lines.

## Rules to follow first
Follow these approved Rules before you start.
### team/pr-size (should)
Keep a pull request under 400 changed lines.

### team/commits (must)
Write commit subjects in the imperative.

One change per commit.

## Output format
Write your output in this format.
### review-notes — Review notes
## Blocking

## Suggestions

### pr-description — Pull request description
## Summary

## Why

Not yet approved, so not included: skill:draft-skill, rule:team/draft-only, template:missing-format.`);
});

test("an item without links, or whose links are all left out, is delivered as its own text", () => {
  const plain = { ...createPr, rules: undefined, templates: [] };
  assert.equal(core.renderDelivered(plain, items), plain.body);
  assert.equal(core.renderDelivered({ ...reviewer, skills: undefined, templates: undefined }, items), "Review the change.");
  assert.equal(core.renderDelivered({ ...plain, templates: ["nope"] }, items),
    "Push one new branch, then open the pull request.\n\nNot yet approved, so not included: template:nope.");
});

test("a Template delivered alongside is named by ID instead of repeated", () => {
  const text = core.renderDelivered(reviewPr, items, { omitTemplates: new Set(["pr-description"]) });
  assert.ok(text.endsWith(`### review-notes — Review notes
## Blocking

## Suggestions

### pr-description — Pull request description
Given with this step as template:pr-description; not repeated here.`), text);
  assert.equal(text.match(/## Summary/gu), null);
});
