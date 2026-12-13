# Pull by Key, Standards on Demand Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An agent pulls an approved workflow by key alone, and during each step pulls the standards for the files it touches from the bundle's pinned snapshot with `std pull`, the way a Brief already asks it to pull Rules.

**Architecture:** Format 2 assignments may list no target paths; such a run accepts a patch anywhere in the repository. A new offline command `std pull --bundle` answers `{role, path}`, `{role, task}` and `{id}` requests from the standards the bundle pinned. The format 2 runbook moves to revision 3 to tell agents to use it; revisions 1 and 2 stay accepted. The run-workflow skill and docs follow.

**Tech Stack:** Node ≥ 22.18 ESM, TypeScript 7 strict (`.ts` imports), zod 4, node:test `.mjs` tests, esbuild bundle `plugin/dist/std.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-13-workflow-pull-design.md` (section "Pull by key, standards on demand").

## Global Constraints

- Pinning stays: `std pull` never contacts a server and answers only from the standards the bundle recorded (`snapshot.json`, or the active local snapshot only when its sha256 equals `bundle.json` `snapshot.sha256`).
- `std pull` never writes to the bundle, the run directory or `STD_HOME`.
- Format 1 is unchanged: its configuration still needs at least one path and its patches stay limited to them.
- A format 2 run that lists paths keeps today's patch rule (only those paths).
- Format 2 runbook revisions 1 and 2 are frozen byte for byte; bundles and runs at those revisions keep starting and validating.
- `MUSTER_MCP_TOKEN` is never written or printed (unchanged from the pull work).
- `plugin/dist/std.mjs` must match `pnpm build` in every commit that changes runtime or core code.
- Commit subjects: imperative sentence case describing the user-visible effect; every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before claiming done: `pnpm build:app && pnpm typecheck && pnpm test && pnpm build`, `git status --porcelain plugin` empty.

## Review Focus

1. An open-scope patch that reaches outside the repository (`../outside.txt`) or into `.git/` → rejected (Task 1 test `an open-scope patch cannot leave the repository`).
2. A format 1 configuration with no paths → still refused, and a format 1 patch outside its paths → still rejected (Task 1 test `format 1 still needs target paths`).
3. `std pull` on a bundle whose `snapshot.json` was edited, or a local bundle whose active snapshot moved on → refuses, prints nothing else (Task 2 test `std pull refuses standards the bundle did not pin`).
4. A revision 2 bundle pulled before this change still starts, validates, and can be answered by `std pull` (Task 2 test `a revision 2 bundle still runs and answers std pull`).
5. `std pull --path` for a file outside the current repository, or from a directory in no enrolled project → one clear error, exit 1 (Task 2 test `std pull refuses a path outside the enrolled repository`).

---

### Task 1: Pull and run a format 2 workflow without target paths

**Files:**
- Modify: `packages/core/src/workflow.ts:38-41` (`workflowConfigurationV2.assignment.paths`)
- Modify: `packages/runtime/src/cli/workflow-pull.ts` (drop the required-path refusal; usage `[paths...]`)
- Modify: `packages/runtime/src/workflow-stage.ts` (accept zero targets for a format 2 config)
- Modify: `packages/runtime/src/workflow-git.ts:57-79` (`checkPatch` scope)
- Modify: `packages/runtime/src/workflow-checks-v2.ts:117`
- Modify: `packages/runtime/src/cli.ts` (usage line)
- Test: `packages/runtime/test/workflow-pull.test.mjs`, `packages/runtime/test/workflow-v2-handoff.test.mjs`, `packages/core/test/workflow-schema.test.mjs`

**Interfaces:**
- Produces: `workflowConfigurationV2.assignment.paths` accepts an empty array (`.min(0)` or no minimum); `workflowConfiguration` (format 1) keeps `.min(1)`.
- Produces: `checkPatch(run: string, base: string, label: string, bytes: Buffer, scope: readonly string[] | "repository")`. An array keeps today's behaviour exactly (an empty array still throws "no target paths are approved…"). `"repository"` skips the approved-paths check; the patch must still apply to `base` and change at least one path, and every changed or patched path must be a safe repository-relative path (reuse `pathInRoot` from `workflow-files.ts`; a path under `.git/` is refused with `<label>: outside the repository: "<path>".`).
- Produces: format 2 validation calls `checkPatch(…, paths.length ? paths : "repository")`; format 1 call sites are unchanged.
- Produces: `std workflow pull` with no positional paths stages a bundle whose `assignment.paths` is `[]`; step Briefs are composed with no targets (header shows `paths none`).

- [ ] **Step 1: Failing tests**
  - core `format 2 configuration accepts no target paths`: `workflowConfigurationV2.parse` of a valid config with `assignment.paths: []` succeeds; `workflowConfiguration` (format 1) with `paths: []` fails.
  - pull `pull by key needs no paths`: pulling the stub workflow with no positionals exits 0; `bundle.json` `assignment.paths` deep-equals `[]`; `steps/plan/BRIEF.md` first line contains `| paths none`; `std workflow start` prints `Next step: plan (brief: steps/plan/BRIEF.md)`.
  - handoff `an open-scope run accepts a patch to any repository file`: a format 2 run with `paths: []` validates an implement patch changing a file that was never named.
  - handoff `an open-scope patch cannot leave the repository`: a patch whose diff targets `../outside.txt` and one targeting `.git/config` are both rejected; the run state is unchanged.
  - handoff `format 1 still needs target paths`: existing format 1 cases stay green; add one asserting a format 1 config with `paths: []` is refused by `prepare --config`.
  - Replace the existing pull test `pull needs at least one target path` with the no-paths test above (the refusal is gone).
- [ ] **Step 2: Run** `STD_TEST_SOURCE=1 node --test packages/runtime/test/workflow-pull.test.mjs packages/runtime/test/workflow-v2-handoff.test.mjs && node --test packages/core/test/workflow-schema.test.mjs` → new cases FAIL.
- [ ] **Step 3: Implement** the schema, pull, stageBundle, `checkPatch` scope and the format 2 call site.
- [ ] **Step 4: Run** the same command → PASS; `pnpm build`, run the runtime tests again without `STD_TEST_SOURCE` → PASS; `pnpm typecheck && pnpm test` → PASS.
- [ ] **Step 5: Commit** "Pull a workflow by key and let a run without target paths change any repository file" (with `plugin/dist/std.mjs`).

### Task 2: `std pull` from a bundle, and runbook revision 3

**Files:**
- Create: `packages/runtime/src/cli/pull.ts`
- Create: `packages/runtime/src/bundle-standards.ts` (load the pinned snapshot for a bundle)
- Modify: `packages/runtime/src/cli.ts` (dispatch `std pull`, usage)
- Modify: `packages/runtime/src/workflow-runbook-v2.ts` (revision 3; 1 and 2 frozen)
- Modify: `packages/runtime/src/workflow-records-v2.ts` (`runbook.revision` accepts 3 with the same `steps`/`source` rules as 2)
- Modify: `packages/runtime/src/workflow-stage.ts` (new bundles get revision 3)
- Test: `packages/runtime/test/std-pull.test.mjs`, `packages/runtime/test/workflow-v2-prepare.test.mjs`, `packages/runtime/test/workflow-v2-integrity.test.mjs`

**Interfaces:**
- Produces (`bundle-standards.ts`): `readBundleStandards(bundle: string): Promise<{ manifest: ManifestV2; snapshot: Snapshot }>`. Parses `bundle.json` with `manifestV2`. For `source.kind === "pull"` it reads `snapshot.json` and requires its sha256 to equal `manifest.snapshot.sha256`. For `source.kind === "local"` or revision 1 it reads the active local snapshot (`readLocalSnapshotFile(stdHome())`) and requires the same equality. On mismatch or absence: `This bundle's standards are not available here; pull or prepare the bundle again.`
- Produces (CLI): `std pull --bundle <dir> (--id <rule:id|kit:id> | --role <role> (--path <file> | --task <text>))`, exactly one mode, else the usage line.
  - `--role --path`: `readBriefAssignment(snapshot, role, manifest.assignment.task, [path])`; no enrolled project or a path outside the current repository → `std pull: <path> is not in a repository this bundle's standards enroll.` exit 1; otherwise print `composeBrief(...).text`.
  - `--role --task`: `readBriefAssignment(snapshot, role, task, [])` from the current directory; print `composeBrief(...).text`.
  - `--id rule:<id>`: print `### rule:<id>@<digest>\n\n<body>\n`. `--id kit:<id>`: print `### kit:<id>@<digest>`, name and description lines, then each file as `#### <path>\n\n<body>`. Unknown id → `No rule or kit <id> in this bundle's standards.` exit 1.
  - Never writes anything.
- Produces (runbook): `graphRunbookRevision = 3`; `renderGraphRunbook(config, revision: 1 | 2 | 3 = 3)`; revisions 1 and 2 render byte-identically to today. Revision 3 replaces revision 2's sentence about "pull" with: before editing a file, run `std pull --bundle <bundle> --role <step role> --path <file>`; resolve `pull {id}` with `std pull --bundle <bundle> --id <id>` and `pull {role, task}` with `--task`; never run `std workflow pull` during a run. When `assignment.paths` is empty it adds: the plan step lists every file it intends to change; patches may change any repository file; the review step checks the patch against the plan's list.

- [ ] **Step 1: Failing tests**
  - `std pull answers a file from the pinned standards`: on a pulled bundle (stub from `workflow-pull.test.mjs` setup), `std pull --bundle b --role coder --path app/api/orders.py` exits 0 and stdout starts with `[standards brief] role coder` and contains `paths app/api/orders.py`.
  - `std pull answers an id`: `--id rule:<an id in the fixture>` prints the `### rule:<id>@<digest>` header and the rule body from `snapshot.json`; an unknown id exits 1 with the message above.
  - `std pull refuses standards the bundle did not pin`: after editing one byte of `snapshot.json` the command exits 1 with the "not available here" message and empty stdout; same for a locally prepared bundle after `std build` activates a different snapshot.
  - `std pull refuses a path outside the enrolled repository`.
  - `std pull never writes`: file listings and bytes of the bundle, the run directory and `STD_HOME` are identical before and after.
  - `new bundles use runbook revision 3` and `a revision 2 bundle still runs and answers std pull` (build a revision 2 bundle with `renderGraphRunbook(config, 2)` as the existing revision 1 test does).
- [ ] **Step 2: Run** `STD_TEST_SOURCE=1 node --test packages/runtime/test/std-pull.test.mjs packages/runtime/test/workflow-v2-*.test.mjs` → new cases FAIL.
- [ ] **Step 3: Implement** `bundle-standards.ts`, `cli/pull.ts`, the dispatch, revision 3 and the manifest change; update assertions that expect revision 2 for new bundles.
- [ ] **Step 4: Run** → PASS; `pnpm build`; run again against `plugin/dist/std.mjs` → PASS; `pnpm typecheck && pnpm test` → PASS.
- [ ] **Step 5: Commit** "Let agents pull standards for a file from the bundle they are running" (with `plugin/dist/std.mjs`).

### Task 3: Skill and docs for pull by key

**Files:**
- Modify: `plugin/skills/run-workflow/SKILL.md`
- Modify: `docs/portable-agent-workflow.md` ("Pull a workflow" section and the format 2 runbook section)
- Modify: `AGENTS.md` (Commands: `std pull --bundle …`; pull example without paths)
- Modify: `docs/superpowers/plans/2026-12-13-workflow-pull.md` (the stale "Paths: … else the repository root" line in Task 4 → point to this plan)
- Test: `packages/runtime/test/plugin-skill.test.mjs`

**Interfaces:**
- Consumes: the CLI shapes from Tasks 1 and 2.
- Produces: the skill, in order: pick the workflow (the user names it, or list it with the Muster MCP tool `list_workflows`); write the ticket to a file; `std workflow pull <key> --server … --dest … --task-file …` with no paths unless the user named some; `std workflow start`; per ready step: read `steps/<id>/BRIEF.md`, run `std pull --bundle … --role <step role> --path <file>` before editing each file and `--id` for any Rule or Kit the Brief lists, do the step per `RUNBOOK.md` (a plan lists every file it will change), submit, `std workflow validate --input <run-relative-submission>`; stop on pauses and human gates; never put `MUSTER_MCP_TOKEN` in a file or argument.

- [ ] **Step 1: Failing test** in `plugin-skill.test.mjs`: `the skill pulls standards per file`: the skill text contains `std pull --bundle`, every `std pull` it shows uses only `--bundle`, `--role`, `--path`, `--task`, `--id`, and no `std workflow pull` example passes positional paths. Keep the existing subcommand test (allowed `std workflow` subcommands unchanged).
- [ ] **Step 2: Run** `node --test packages/runtime/test/plugin-skill.test.mjs` → FAIL.
- [ ] **Step 3: Write** the skill and docs.
- [ ] **Step 4: Run** → PASS; full verification `pnpm build:app && pnpm typecheck && pnpm test && pnpm build`, `git status --porcelain plugin` empty.
- [ ] **Step 5: Commit** "Teach the run-workflow skill to pull by key and fetch standards per file".
