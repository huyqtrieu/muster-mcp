# Skills, Templates and the Pull Request Step Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Teams author reviewed Skills and Templates in the workspace, attach them to agent steps, and a final step can open the pull request with a description written in the team's Template; bundles pin all of it and the runner checks the pushed commit is exactly the reviewed patch.

**Architecture:** Two new item kinds (`skill`, `template`) flow through core schema, canonical digests, lint, the offline layout, snapshot format 4, storage migrations, MCP and the console catalog. Agent steps gain `agent.skills`/`agent.templates` and a new output kind `pull-request`. Bundles stage each step's Skills and Templates beside its Brief; format 2 runbook revision 4 lists them and the pull request step's capabilities; the runner validates `pull-request` submissions offline with Git.

**Tech Stack:** pnpm monorepo, Node ≥ 22.18 ESM, TypeScript 7 strict (`.ts` imports), zod 4, NestJS/TypeORM/Postgres, Hono/D1, React 19 + Base UI + `@xyflow/react`, node:test `.mjs` tests, Playwright browser cases, esbuild bundle `plugin/dist/std.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-14-skills-and-templates-design.md`

## Global Constraints

- Item keys are `kind:id`; Skill and Template ids are one lowercase-hyphen segment matching `^[a-z0-9]+(?:-[a-z0-9]+)*$`, max 64 characters.
- Skill and Template `name` ≤ 120 characters; `body` 1–20,000 characters; `description` required.
- Canonical digests of existing kinds do not change; the golden test in `packages/core/test/canonical.test.mjs` is extended deliberately, never regenerated wholesale.
- A snapshot is format 4 (new `snapshotCompatibility` entry, `min_runtime: "0.0.3"`) only when it contains a Skill or Template; otherwise format 2/3 bytes are unchanged.
- Skills and Templates never affect Rule selection; Briefs and their size cap are unchanged.
- MCP never exposes drafts or open Changes; no new MCP tools.
- Format 2 runbook revisions 1, 2 and 3 stay byte-identical and accepted; new bundles use revision 4.
- The `pull-request` step pushes one new branch and opens one pull request; it never pushes to the base branch, force-pushes or merges. The runner never contacts a remote. `MUSTER_MCP_TOKEN` is never involved.
- Console: tokens only, dark-theme counterparts, sentence case, one accent, the accessibility floor in AGENTS.md (focus, 4.5:1 / 3:1 contrast, reduced motion, no horizontal scroll at 320px).
- `plugin/dist/std.mjs` matches `pnpm build` in every commit that changes runtime or core.
- Commit subjects: imperative sentence case, user-visible effect; messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before claiming done: `pnpm build:app && pnpm typecheck && pnpm test && pnpm build`, `git status --porcelain plugin` empty; `pnpm --dir packages/web test` for console tasks; the Postgres suite (throwaway container) for storage tasks.

## Review Focus

1. A catalog with no Skills or Templates compiles to the same snapshot bytes and digests as before (Task 1 test `catalogs without skills or templates compile unchanged`).
2. A `pull-request` submission whose head commit's tree differs from base + accepted patch, or whose patch digest is not the accepted patch → rejected with run state unchanged (Task 7 tests).
3. A step naming a Skill or Template that is not in the pulled catalog → pull fails naming the step and id, even when the catalog has no items of that kind (Task 2 and Task 6 tests).
4. Renaming the workflow starters to "examples" does not break creating a workflow from one (Task 5 browser cases).
5. Revision 1–3 bundles still start and validate; `std pull --id` still answers them (Task 6 test).

---

### Task 1: Skill and Template item kinds in core

**Files:** Modify `packages/core/src/authoring.ts` (`itemKinds`), `packages/core/src/schema.ts` (item variants, `snapshotCompatibility`, snapshot items union), `packages/core/src/canonical.ts` (field lists), `packages/core/src/compile.ts` (format choice, items kept), `packages/core/src/lint.ts`, `packages/core/src/classification.ts` (both kinds classifiable). Test: `packages/core/test/{compile,canonical,lint}.test.mjs`.

**Interfaces:**
- Produces: `itemKinds` adds `"skill"` and `"template"`. Authored variants `{ kind: "skill"; id; name; description; body; classification? }` and `{ kind: "template"; id; name; description; body; classification? }`. `snapshotCompatibility.skills = { format: 4, min_runtime: "0.0.3" }`; `snapshot.items` accepts `skill` and `template` (with `digest`) only in format 4. `compileStandards` keeps skills and templates in `items` and chooses format 4 when any exist (format 3 rules for native effort still apply otherwise).
- Canonical: field lists `skill: ["name","description","body"]`, `template: ["name","description","body"]` (classification excluded as for other kinds).

- [ ] **Step 1: Failing tests** — `compileStandards keeps skills and templates in a format 4 snapshot`; `catalogs without skills or templates compile unchanged` (golden corpus snapshot bytes equal the bytes before this change, captured in the test as a sha256 constant); `canonical digest of a skill covers name, description and body only` (golden entries added for one skill and one template); lint: empty body → error `skill_body`/`template_body`, body over 20,000 → error; bad id → schema error.
- [ ] **Step 2: Run** `node --test packages/core/test` → new cases FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; `pnpm typecheck && pnpm test && pnpm build` (commit the bundle).
- [ ] **Step 5: Commit** "Add Skills and Templates as reviewed workspace items".

### Task 2: Offline layout, export and step references

**Files:** Modify `packages/core/src/layout.ts`, `packages/core/src/export-standards.ts`, `packages/core/src/schema.ts` (step agent fields, artifact kind), `packages/core/src/workflow-graph.ts` (lint), `packages/core/src/lint.ts` (context). Test: `packages/core/test/{layout,workflow-graph,workflow-schema}.test.mjs`, `packages/runtime/test/export.test.mjs`.

**Interfaces:**
- Layout: `skills/<id>/SKILL.md` and `templates/<id>.md`, each YAML front matter (`name`, `description`, optional `classification`) then the body. `loadStandards` produces the authored items; `exportStandards` writes the same files back byte-stably.
- Steps: `stepAgent` gains `skills?: string[]` and `templates?: string[]` (ids, ≤ 5 each, unique); `artifactKind` gains `"pull-request"`.
- Lint: `lintWorkflow(item, context: { agentProfiles: ReadonlySet<string> | null; skills?: ReadonlySet<string> | null; templates?: ReadonlySet<string> | null })`. A set (even empty) means "check": unknown id → error `workflow_unknown_skill` / `workflow_unknown_template` at `steps.<i>.agent.skills.<j>`. `null`/absent skips the check (console without a catalog). New codes: `workflow_pull_request_needs_patch` (error: a `pull-request` step has no input from the step producing `patch`), `workflow_multiple_pull_requests` (error), `workflow_unreviewed_pull_request` (warning: some path to it has no approved review edge or gate). `lint.ts` passes sets built from the catalog's skills/templates (empty sets when none).

- [ ] **Step 1: Failing tests** — layout round trip (`std export` of a corpus with one skill and one template reproduces the files byte for byte); `a step naming a missing skill is an error even when no skills exist`; the three pull-request lint codes on small graphs; schema rejects a 6th skill and duplicate ids.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; `pnpm typecheck && pnpm test && pnpm build`.
- [ ] **Step 5: Commit** "Let workflow steps name Skills and Templates and open a pull request".

### Task 3: Store Skills and Templates (Postgres, D1, MCP)

**Files:** Create `packages/server/src/migrations/skill-template-kinds.ts` (class `SkillTemplateKinds1797300000000`, same shape as `workflow-kind.ts`, down refuses while such items exist), register it in `packages/server/src/database/data-source.ts`; create `packages/worker/migrations/0004_skill_template_kinds.sql` (same pattern as `0003_workflow_kind.sql`). Test: `packages/worker/test/authoring.test.mjs` (D1 and Postgres), `packages/server/test/mcp.test.mjs` (Postgres).

**Interfaces:** Produces storage that accepts `skill:<id>` and `template:<id>` drafts, Changes and approvals; MCP `list_standards { kind: "skill" }`, `get_standard`, `export_standards` return them.

- [ ] **Step 1: Failing tests** — save, submit and approve a skill and a template through the API (both backends); `list_standards` with `kind: "skill"` returns the approved one and never a draft (Postgres).
- [ ] **Step 2: Run** `pnpm test` and the Postgres suite in a throwaway container → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS (both).
- [ ] **Step 5: Commit** "Store and serve approved Skills and Templates".

### Task 4: Author Skills and Templates in the console

**Files:** Modify `packages/web/src/shared/standards/kind-icons.ts`, `packages/web/src/features/catalog/{Standards,NewDraft,Item}.tsx`, `packages/web/src/features/catalog/examples.ts`, `packages/web/src/shared/api/authoring.ts`; create `packages/web/src/features/catalog/editor/{SkillFields,TemplateFields}.tsx` (wired from `DraftEditor.tsx`). Test: `packages/web/browser/catalog.cases.mjs` (or the existing catalog cases file).

**Interfaces:** Standards lists both kinds with icons (lucide `GraduationCap` for Skill, `LayoutTemplate` for Template), descriptions ("Teaches agents how to do a kind of work." / "The format of what an agent writes."), kind filters; New draft offers both with fields Name, ID (auto from name, editable, mono), Description, Body (monospace textarea with character count, 20,000 limit); the item page shows the body as preformatted text.

- [ ] **Step 1: Failing browser cases** — `a member drafts a skill and submits it for review`; `the standards list filters templates`; `a body over 20,000 characters cannot be saved` (accessible error message).
- [ ] **Step 2: Run** `pnpm --dir packages/web test` → FAIL. **Step 3: Implement** with existing draft editor patterns and tokens. **Step 4: Run** → PASS (known flaky cases pass alone).
- [ ] **Step 5: Commit** "Draft and review Skills and Templates in the console".

### Task 5: Choose Skills and Templates on a step; pull request output; rename starters

**Files:** Modify `packages/web/src/features/workflows/{Inspector,StepNode,ValidationPanel,NewWorkflow,WorkflowList,templates}.tsx/ts` (rename starters to examples: `templates.ts` → `examples.ts`, `workflowTemplates` → `workflowExamples`, copy "template" → "example"), `docs` text that names starters; create `packages/web/src/features/workflows/ItemChoice.tsx` (multi-select of approved items of one kind, modelled on `AgentChoice.tsx`). Test: `packages/web/browser/workflows.cases.mjs`.

**Interfaces:** In the step drawer of an agent step: "Skills" and "Templates" multi-selects (approved items, name + id in mono, helper lines from the spec), stored ids not approved are shown and flagged "Not approved". Output kind select gains "Pull request" with the line "Pushes a branch and opens a pull request". `ValidationPanel` passes the fetched skill/template id sets to `lintWorkflow` (null while loading or on failure). Step node shows a small badge "2 skills · 1 template" style count only when non-zero.

- [ ] **Step 1: Failing browser cases** — `a step can use a skill and a template` (saved draft contains `agent.skills: ["create-pr"]`, `agent.templates: ["pr-description"]`); `a pull request step without a patch input shows its lint error`; `new workflows start from an example` (renamed copy; creating from one still works).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** the browser suite → PASS.
- [ ] **Step 5: Commit** "Pick Skills and Templates for a step and let a step open the pull request".

### Task 6: Stage Skills and Templates in bundles; runbook revision 4; `std pull --id`

**Files:** Modify `packages/runtime/src/workflow-stage.ts`, `packages/runtime/src/workflow-records-v2.ts`, `packages/runtime/src/workflow-runbook-v2.ts`, `packages/runtime/src/cli/pull.ts`, `packages/runtime/src/cli/workflow-handoff-v2.ts` (artifact expectations). Test: `packages/runtime/test/{workflow-v2-prepare,workflow-v2-integrity,std-pull,workflow-pull}.test.mjs`.

**Interfaces:**
- Staging: for each agent step, `steps/<step>/skills/<id>/SKILL.md` = `---\nname: <id>\ndescription: <description>\n---\n\n<body>\n` and `steps/<step>/templates/<id>.md` = `<body>\n`; all listed in `artifacts`; the step's `bundle.json` entry gains `skills: Record<id, artifact>` and `templates: Record<id, artifact>` (present only at revision 4). `checkGraph` passes skill/template id sets from the snapshot to `lintWorkflow`.
- Runbook: `graphRunbookRevision = 4`; revisions 1–3 frozen. Revision 4 adds to each agent step section "Skills: <path list>" and "Templates: <path list>" when present, an opening sentence ("Before a step's work, read its Skills; write the step's output in the format of its Templates."), and for `pull-request` steps: capabilities `read-repository, commit, push-branch, open-pull-request`, the remote-effect sentence from the spec, and the submission fields.
- `std pull --id skill:<id>` prints the SKILL.md text above; `--id template:<id>` prints the body; unknown → existing message.

- [ ] **Step 1: Failing tests** — pulled bundle stages a step's skill and template with recorded sha256s; editing a staged SKILL.md blocks validation; `pull fails when a step names a skill the catalog lacks` (message names step and id); revision 4 runbook lists paths; revision 1–3 bundles still start/validate and answer `std pull`; `std pull --id skill:create-pr` output.
- [ ] **Step 2: Run** `STD_TEST_SOURCE=1 node --test packages/runtime/test` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS from source and built bundle; `pnpm typecheck && pnpm test`.
- [ ] **Step 5: Commit** "Hand each step its Skills and Templates from the pulled bundle" (with `plugin/dist/std.mjs`).

### Task 7: Validate pull request submissions

**Files:** Modify `packages/runtime/src/workflow-records-v2.ts` (`submissionV2`), `packages/runtime/src/workflow-checks-v2.ts`, `packages/runtime/src/workflow-git.ts` (helper), `packages/runtime/src/workflow-graph-run.ts` if outcome mapping needs it. Test: `packages/runtime/test/workflow-v2-handoff.test.mjs` (+ fixture graph with a pull-request step in `test-support/workflow-v2-cli-fixture.mjs`).

**Interfaces:**
- `submissionV2` variant `{ ...forStep, kind: "pull-request", session: sessionV2, baseRevision, patchSha256: digest, branch: text, headRevision: text, url: text, description: artifact }`; outcome `done`.
- `checkPullRequest(run, input, acceptedPatch: { sha256, bytes }, base)` in `workflow-git.ts`: `git check-ref-format --branch <branch>` passes; branch is not the name HEAD points to in the run's repository and not `main`/`master`; `headRevision` exists and `git merge-base --is-ancestor base head`; `head^{tree}` equals the tree of base with the accepted patch applied in a scratch index; `url` parses with protocol `https:`; description artifact non-empty. Each failure has its own message naming the field; run state unchanged.

- [ ] **Step 1: Failing tests** — accepted when head = base + patch; rejected: different patch digest, head tree with an extra change, head not descending from base, branch `main`, http URL, empty description.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS from source and built; `pnpm test`.
- [ ] **Step 5: Commit** "Check that an opened pull request carries exactly the reviewed patch" (with `plugin/dist/std.mjs`).

### Task 8: Seed the PR example; docs and the run-workflow skill

**Files:** Modify `fixtures/authoring-preview.json` (approved `skill:create-pr`, approved `template:pr-description`, "Feature delivery" gains final agent step `open-pr` "Open pull request": `produces: "pull-request"`, inputs the patch, `skills: ["create-pr"]`, `templates: ["pr-description"]`, reached by the review's approved edge), `scripts/seed-workflows.mjs` (also seeds skills and templates before workflows), `docs/glossary.md` (Skill, Template), `docs/portable-agent-workflow.md`, `AGENTS.md`, `plugin/skills/run-workflow/SKILL.md` (read a step's Skills, format with its Templates, the pull-request step and its submission; stop and ask when Git/forge credentials are missing). Test: `packages/runtime/test/workflow-pull.test.mjs` (preview catalog compiles and pulls with the new step), `packages/worker/test/seed-workflows.test.mjs`, `packages/worker/test/authoring.test.mjs` (seed counts), `packages/runtime/test/plugin-skill.test.mjs`.

- [ ] **Step 1: Failing tests** — preview pull stages `steps/open-pr/skills/create-pr/SKILL.md` and `steps/open-pr/templates/pr-description.md`; seed script creates the skill and template (idempotent); skill test allows only real commands.
- [ ] **Step 2: Run** → FAIL. **Step 3: Write** fixtures, seed, docs, skill. **Step 4: Run** full verification incl. web suite and Postgres suite.
- [ ] **Step 5: Commit** "Seed a pull request skill and template and document them".
