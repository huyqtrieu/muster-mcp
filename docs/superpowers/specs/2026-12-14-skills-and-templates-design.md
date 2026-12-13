# Skills and Templates in the workspace

Status: draft for review (2026-12-14)

## Intent

A team wants an agent step such as "Open the pull request" to do the work the team's way and to produce output in the team's format. That takes two things the workspace cannot hold today:

- a **Skill**: instructions that teach the agent how to do a kind of work (for example `create-pr`: branch naming, what to check before opening, which command to run);
- a **Template**: the shape of the output the agent writes (for example `pr-description`: Summary, Why, How it was tested, Risks).

Both should be authored, reviewed and approved in the console like Rules and Agent Profiles, chosen per step in the workflow editor, pinned into the bundle at pull time, and handed to the agent at that step.

## Goals

- Two new item kinds, `skill` and `template`, with stable `kind:id` keys, drafts, Changes, review and approval exactly like the existing kinds.
- An agent step can name Skills and Templates; the workflow editor's step drawer offers the approved ones.
- `std workflow pull` (and `prepare --config`) stage each step's Skills and Templates next to its Brief, and the step Brief tells the agent which to use.
- `std pull --id skill:<id>` and `--id template:<id>` return them from the bundle's pinned standards.
- MCP lists and returns approved Skills and Templates like any other approved Standard.
- The preview seed shows the PR example end to end: a `skill:create-pr`, a `template:pr-description`, and a sample workflow whose last step uses both and opens the pull request.
- A step can **open the pull request** itself (user decision: the agent opens it, not the developer): a new output kind, `pull-request`, recorded and checked by the runner.

## Non-goals

- The four reviewed external assets (`planning`, `tdd`, `verification`, `review`) stay as they are; workspace Skills sit beside them. Moving those assets into the workspace is later work.
- No native Claude Code export of Skills to `.claude/skills` in this change.
- No server-side check that the pull request exists or matches; the runner stays offline.
- No template engine: a Template is text the agent follows; nothing fills placeholders automatically and nothing checks the agent's output against it.
- Skills and Templates never affect Rule selection (like Classification and Discovery Tags).
- No multi-file Skills (companion files) in this change.

## Anti-goals

- A Skill or Template reaching an agent before it is approved, or a run picking up a newer version mid-run.
- Copy that presents Skills or Templates as enforcement; like Briefs they are advisory.

## Approaches considered

1. **Templates as Kits, Skills as external assets.** No new kinds; weakest naming and no console management of Skills. Rejected.
2. **Template as a new kind, Skills stay external assets** (option B). Smaller, but adding a Skill means editing the reviewed inventory file in the repo. Rejected by the user.
3. **Skill and Template as new kinds (chosen, option A).** The team manages both in one place with the existing review flow.

## Design

### Items (core)

- `skill`: `id` (path-style like other ids), `name` (≤ 120), `description` (one or two sentences: when to use it), `body` (Markdown instructions, ≤ 20,000 characters).
- `template`: `id`, `name`, `description` (what the output is for), `body` (the Markdown shape of the output, ≤ 20,000 characters).
- Both accept Classification and Discovery Tags like Rules (catalog filtering only).
- `itemKinds`, the authored-item union, canonical encoding (field lists for the new kinds only; existing digests unchanged, golden test extended deliberately), lint (non-empty body, size), and the snapshot (`items` gains skills and templates with their digests) all learn the two kinds.

### Steps

- Agent steps gain optional `agent.skills: string[]` and `agent.templates: string[]` (item ids, no `kind:` prefix, at most 5 each). They sit beside `assets`, which keeps meaning the reviewed external inventory.
- Lint, when it has the catalog (as it does for Agent Profiles): a step naming a Skill or Template that does not exist is an error; naming one on a gate or check step is an error.

### Storage

- Postgres migration and D1 migration widen the `item.kind` check to include `skill` and `template`, following `workflow-kind` / `0003_workflow_kind.sql`.
- MCP needs no new tools: `list_standards` (`kind` filter), `get_standard` and `export_standards` cover the new kinds through `itemKinds`.

### Console

- Standards page: Skills and Templates appear as kinds with their own icon, description and filter, like the others.
- New draft: both kinds get a form with name, description and a Markdown body editor (monospace, character count), using the existing draft editor patterns; the item page shows the body rendered as text.
- Workflow editor step drawer (agent steps): **Skills** and **Templates** multi-selects listing approved items (name, id in mono), with a short line on what each does ("teaches the agent how to do the work" / "the format of what the agent writes"). Unknown ids already stored stay visible and flagged, as Agent Profile does.
- Step node on the canvas shows a small count or icon when a step has Skills or Templates.

### Bundle and runner

- For each agent step with Skills or Templates, the bundle stages `steps/<step>/skills/<id>/SKILL.md` (front matter `name` and `description`, then the body) and `steps/<step>/templates/<id>.md` (the body), all recorded as artifacts and in the step's `bundle.json` entry (`skills`, `templates` path + sha256).
- The step Brief gains a short section after the Rules: `SKILLS` (id, name, path) and `TEMPLATES` (id, name, path), each with one line: "Follow this skill for the step's work" / "Write the step's output in this format".
- Format 2 runbook revision 4: each agent step section lists its Skills and Templates; the opening says to read a step's Skills before working and to format the step's output with its Templates. Revisions 1–3 stay frozen and accepted.
- `std pull --id skill:<id>` prints the staged SKILL.md text; `--id template:<id>` prints the template body, from the pinned standards.

### Preview seed and docs

- `fixtures/authoring-preview.json`: approved `skill:create-pr`, approved `template:pr-description`, and the sample "Feature delivery" workflow gains a final agent step "Open pull request" (produces pull-request) using both.
- `docs/portable-agent-workflow.md`, `docs/glossary.md` (Skill, Template), `AGENTS.md` and the run-workflow skill describe them.

### Opening the pull request (user decision, 2026-12-14)

The agent at the last step commits the accepted patch, pushes a branch and opens the pull request, with the description written in the step's Template. This is the first step kind that acts outside the developer's machine, so it is explicit everywhere.

- **Output kind `pull-request`.** Agent steps can set `produces: "pull-request"`. Lint:
  - error `workflow_pull_request_needs_patch`: the step must take the accepted patch as an input (from the step that produces `patch`);
  - error `workflow_multiple_pull_requests`: at most one `pull-request` step per workflow;
  - warning `workflow_unreviewed_pull_request`: no approved review or human gate on every path before it.
  The editor labels the kind "Pull request" and shows "Pushes a branch and opens a pull request" on the step.
- **Capabilities.** Runbook revision 4 gives a `pull-request` step `read-repository`, `commit`, `push-branch` and `open-pull-request`, and says plainly that it changes the remote: it pushes one new branch and opens one pull request, never pushes to the base branch, never force-pushes, never merges. The client's own Git and forge credentials are used (for example `gh`); Muster's MCP Token is never involved.
- **Submission.** `{ kind: "pull-request", step, session, baseRevision, patchSha256, branch, headRevision, url, description }`:
  - `patchSha256` must equal the accepted patch the step takes as input; `baseRevision` must equal the plan's approved base;
  - the runner checks offline that `headRevision` exists locally, is a descendant of `baseRevision`, and that its tree equals the base tree with the accepted patch applied (so the pushed commit is exactly the reviewed change);
  - `branch` is a valid branch name and is not the repository's current default branch name recorded at pull time;
  - `url` must be an https URL; that the pull request exists remotely is attested by the session, not verified (the runner stays offline);
  - `description` is a staged Markdown artifact, non-empty; following the Template is the agent's job and the reviewer's to judge, not machine-checked.
  Outcome `done`. Re-submitting replaces it only by the existing replacement rules.
- **Skill.** The seeded `skill:create-pr` teaches: create the branch from the approved base, apply the accepted patch, commit with a message from the plan, push the branch, open the pull request with `gh pr create --base <base> --head <branch> --title … --body-file <description>`, then submit the record. It stops and asks the user when credentials are missing.

## Constraints

- Item keys stay `kind:id`; drafts and approved pointers stay separate; MCP never exposes drafts.
- Canonical digests of existing items do not change.
- Every color in new UI has a dark-theme counterpart; sentence case; one accent; accessibility floor as in AGENTS.md.
- `plugin/dist/std.mjs` matches `pnpm build` in every commit that changes runtime or core.

## Failure cases the builder must handle

- A step names a Skill or Template that is not approved at pull time → pull fails with lint's error naming the step and id.
- A Skill or Template body over the limit → draft validation error in the console.
- Removing (or never approving) a Skill a draft workflow uses → the editor flags it on the step.
- An older bundle (revision 1–3) → unchanged behaviour.
- A `pull-request` submission whose head commit does not equal base + accepted patch, whose patch digest differs from the accepted one, or whose URL is not https → rejected, run state unchanged.
- No forge credentials in the agent's environment → the skill stops and asks; the run pauses at the step rather than recording a fake URL.

## Calls made after the builder check

Each is a call for the user to check, not something they decided.

1. **Snapshot format 4.** Skills and Templates join the snapshot `items`. A snapshot that contains any of them is written as format 4 (a newer minimum runtime), chosen only when needed, the way native effort chooses format 3; catalogs without them keep producing format 2/3 bytes unchanged.
2. **Offline layout.** In a standards directory a Skill is `skills/<id>/SKILL.md` and a Template is `templates/<id>.md`, each with YAML front matter (`name`, `description`, optional classification) followed by the body. `std build` loads them and `std export` writes them back, so `prepare --config` can stage them like pull does.
3. **Ids.** Skill and Template ids are a single lowercase-hyphen segment (`create-pr`, `pr-description`), max 64. The staged SKILL.md front matter uses `name: <id>` (what agent clients expect) and `description`; the display name stays the item's `name` field.
4. **Not inside the Brief.** The Brief and its size cap are unchanged, and `std pull --role` keeps matching step Briefs byte for byte. Revision 4 of the runbook lists each agent step's Skill and Template paths in that step's section, and the step's `bundle.json` entry records them.
5. **Naming.** The workflow editor's existing "templates" (starter workflows: "Choose a template", "Start from a template") are renamed to **examples** ("Start from an example") so "Template" means only the new item kind. Docs that use the old word follow.
6. **Lint gets the catalog explicitly.** Pull, prepare and the console pass the sets of known Skill and Template ids to workflow lint, so a reference to a missing one is an error even when the catalog has none of that kind.

## Left to the builder

- Icons for the two kinds (lucide), exact field copy, and the Markdown editor component (reuse what the draft editor already uses for rule bodies).
- Whether the step node shows a count or icons.
