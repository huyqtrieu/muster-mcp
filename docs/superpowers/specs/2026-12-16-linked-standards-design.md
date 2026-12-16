# Skills, Commands and Agent Profiles carry their Rules and output Template

Date: 2026-12-16. Phase 2 of the Library round (phase 1: `2026-12-16-library-commands-layout-design.md`). Owner decision on 2026-12-16: link Rules and Templates directly to Skills, Commands and Agent Profiles, and relax the rule that Skills and Templates never relate to Rules.

## Why

The owner: "an agent loads a profile or a skill executes, and gets the correct rules before doing, and the output follows the template config." Today a Skill or Template only travels inside a workflow step; an agent that runs a Skill or Command on its own gets no Rules and no output format, and an Agent Profile can't name the Skills or Templates it uses.

## Goals

1. A **Skill** and a **Command** can name the Rules to follow first (`rules`) and the Templates for their output (`templates`).
2. An **Agent Profile** can name its Skills (`skills`) and output Templates (`templates`), beside its existing `rules` and `kits`.
3. Wherever one of these is delivered (MCP `get_standard`, `std pull --id`, native Claude Code export, workflow bundles), the agent receives the linked **approved** Rules and Templates with it, before the instructions say to start.
4. Authors set the links in the console editor and see what agents will get.

## Non-goals and anti-goals

- **Rule selection and Briefs don't change.** Path/stack/project/role selection, Brief composition and its cap are untouched. Links are an explicit, additive delivery, like an Agent Profile's existing `rules` (which already feed role bindings and keep doing so unchanged).
- No automatic checking that output matches a Template (still advisory).
- No transitive expansion: a Skill linked from an Agent Profile brings its own linked Rules/Templates, but nothing links further than one hop from what is delivered.
- Anti-goal: digests of items without links change, or older runtimes break on workspaces that use no links.

## Model

- Skill, Command: optional `rules: string[]` (Rule ids, at most 20) and `templates: string[]` (Template ids, at most 5). No duplicates.
- Agent Profile: optional `skills: string[]` (Skill ids, at most 10) and `templates: string[]` (Template ids, at most 5). Existing `rules` and `kits` unchanged.
- Absent and empty mean the same and are omitted from canonical JSON, so existing digests and golden pins don't change. The new fields count toward the digest when present.
- Lint (plain-language, like existing link checks for workflow steps): unknown id when the catalog is known (`skill_rule_unknown`, `skill_template_unknown`, `command_rule_unknown`, `command_template_unknown`, `agent_skill_unknown`, `agent_template_unknown`), over the limit, duplicates. Messages name the id, e.g. "No Rule team/pr-size in this workspace."
- Files: Skill and Command front matter gain `rules` and `templates` lists; Agent Profile YAML gains `skills` and `templates`. Round-trips byte for byte.
- Snapshot: a new format 7 (min_runtime 0.0.6) only when any item uses one of the new fields; otherwise the format chosen today is kept. Formats ≤ 6 refuse the fields.

## Delivery

One core function renders a delivered Skill, Command or Agent Profile with its links, so every channel says the same thing:

```
<the item's own text>

## Rules to follow first
Follow these approved Rules before you start.
### <rule id> (must|should)
<rule body>
...

## Output format
Write your output in this format.
### <template id> — <template name>
<template body>
```

- Only **approved** versions are delivered. A link whose target has no approved version is left out and listed in a final line: "Not yet approved, so not included: rule:team/x, template:y."
- **MCP `get_standard`** for `skill:`, `command:`, `agent:` adds `linked`: `{ rules: [{key, version, body, level}], templates: [{key, version, name, body}], skills: [{key, version, ...}] (agents only, each with its own linked rules/templates), missing: [keys] }`, plus `delivered`: the rendered text above. Other kinds unchanged. The tool description says so.
- **`std pull --id skill:x | command:x`** prints the rendered text (from the bundle's pinned standards). `--id agent:x` isn't supported today; unchanged.
- **Native export** (`renderNativeLean`):
  - every approved Skill is written to `.claude/skills/<id>/SKILL.md` (front matter `name`, `description`) with the rendered links;
  - every Command to `.claude/commands/<id>.md` with the rendered links;
  - each Agent Profile's `.claude/agents/<id>.md` lists its linked Skills in `skills:` after `team-standards`, and its body ends with its "Output format" section.
  - Name collision: a Skill id equal to `team-standards` is a lint error at draft save and a warning at compile (`skill_reserved_id`); native export leaves that Skill out, so the generated `team-standards` keeps its path.
- **Workflow bundles**: a staged Skill's `SKILL.md` is the rendered text, so its Rules and Templates come with it. The step's own Templates are unchanged; a Template that is both linked and named by the step is staged once (step folder) and the Skill's section refers to it by id instead of repeating the body. Bundle pins (sha256) cover the rendered file. A step whose Agent Profile links Skills or Templates gets those staged in the step folder like its own (rendered, deduped with the step's own), recorded in `bundle.json` and listed in the step's RUNBOOK section, from runbook revision 6 (owner ruling in the final review).

## Console

- **Skill and Command editors:** two fields after the body: "Rules to follow first" (multi-choice of Rules in the workspace, showing summary and id; same choice component as workflow steps' Skills) and "Output format" (multi-choice of Templates). Hint: "Agents get the approved version of each, before they start."
- **Agent Profile editor:** "Skills" and "Output format" fields beside Rules and Kits.
- **Item page:** a "What agents get with it" block lists the linked items with their approval state; a link that isn't approved shows "Not approved yet — agents won't get it until it is" and links to it.
- **Rule, Template and Skill item pages:** "Used by" lists the Skills, Commands and Agent Profiles that link them (drafts included, labelled), from one `GET /api/items/:key/used-by` request on both backends (owner ruling in the final review).
- **"What agents get with it"** shows the approved version's links (what agents get now); a pending draft that changes them adds "Your draft changes this to: …".
- **Preview seed:** `skill:create-pr` links `rule:demo/...` Rules about pull requests/commits that exist in the seed and `template:pr-description`; `command:review-pr` links the review-related Rules and a Template if one fits; `agent:demo-reviewer` links `skill:create-pr`-like Skills and a Template. The builder picks seed ids that exist.

## Docs

- AGENTS.md invariant becomes: "Classification, Discovery Tags, Skills and Templates never affect rule *selection*. A Skill, Command or Agent Profile may *link* Rules and Templates, which are delivered with it."
- Glossary: Skill, Template, Command, Agent Profile entries mention links. portable-agent-workflow: staged SKILL.md includes linked Rules/Templates. architecture: MCP `linked`/`delivered`.

## Acceptance

- typecheck, `pnpm test`, Postgres suite, web suite green; `plugin/dist` matches `pnpm build`.
- Tests: digest of an item without links unchanged (existing pins); format 7 only with links; lint codes; renderer output (order, approved-only, missing line, one-hop); MCP get_standard `linked`/`delivered` for skill/command/agent and unchanged for rule; pull prints rendered text; native export files; bundle staging includes links and dedupes step templates; console editors save links and the item page shows "What agents get with it" and "Used by".

## Left to the builder

Ordering inside sections (link order as authored), exact component reuse, seed ids, test names.
