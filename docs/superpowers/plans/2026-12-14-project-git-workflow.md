# Project Git Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each Project can declare its Git workflow (base branch and protected branch patterns) in the console; pulled bundles pin it, pull request steps target the base branch, and the runner refuses pushes to protected branches.

**Architecture:** Optional `git` on the project item in core with a shared branch matcher, snapshot format 5 when used; a Git workflow section with presets in the console's project form; staging copies the project's `git` into `bundle.json` at runbook revision 5 and the pull request check applies it; seed, skills and docs follow.

**Tech Stack:** pnpm monorepo, TypeScript 7 strict, zod 4, React 19, node:test, Playwright browser cases, esbuild bundle.

**Spec:** `docs/superpowers/specs/2026-12-14-project-git-workflow-design.md`

## Global Constraints

- Branch/pattern rules exactly as spec call 6; matcher semantics exactly as spec call 5; case-insensitive.
- Existing canonical digests unchanged (absent `git` contributes nothing); golden test extended deliberately.
- Format 5 (`min_runtime: "0.0.4"`) only when some project has `git`; otherwise snapshot bytes unchanged. Plugin version 0.0.4.
- Runbook revisions 1–4 byte-identical and accepted; new format 2 bundles use revision 5.
- `main` and `master` are always refused as pull request branches; the start branch stays refused.
- The runner never contacts a remote.
- Console: tokens only, dark-theme counterparts, sentence case, accessibility floor.
- `plugin/dist/std.mjs` matches `pnpm build` in commits touching core/runtime. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before done: `pnpm build:app && pnpm typecheck && pnpm test && pnpm build`, `git status --porcelain plugin` empty, `pnpm --dir packages/web test` for console work.

## Review Focus

1. A catalog whose projects have no `git` compiles to the same bytes and digests as before (Task 1 test).
2. `release/1.2` against `release/*`, `Develop` against `develop`, `hotfix/a/b` against `hotfix/**` → refused; `feature/x` → accepted (Task 3 tests).
3. A `bundle.json` whose `git` was edited to drop a protected pattern → validation refuses (Task 3 test).
4. Choosing a preset then editing a field shows Custom; None removes `git` from the saved draft (Task 2 browser case).
5. A revision 4 bundle starts and validates unchanged (Task 3 test).

---

### Task 1: Project Git workflow in core

**Files:** `packages/core/src/schema.ts` (project `git`, snapshot format 5, branch name/pattern schemas), `packages/core/src/canonical.ts` (project field list adds `git`), `packages/core/src/compile.ts` (format choice), `packages/core/src/lint.ts` (`project_base_unprotected` warning), new `packages/core/src/branch.ts` (`matchesBranchPattern`, `branchName`, `branchPattern` zod schemas, exported from `@std/core`). Tests: `packages/core/test/{compile,canonical,lint}.test.mjs`, new `packages/core/test/branch.test.mjs`.

**Interfaces:** `matchesBranchPattern(branch: string, pattern: string): boolean`; `projectGit = z.strictObject({ base_branch: branchName, protected_branches: z.array(branchPattern).min(1).max(20) })` with uniqueness (case-insensitive); `snapshotCompatibility.gitWorkflow = { format: 5, min_runtime: "0.0.4" }`; formats 2–4 reject projects with `git`; format 5 also allows Skills/Templates and native effort.

- [ ] Step 1: failing tests — matcher table (`release/*` vs `release/1.2` true, vs `release/1/2` false; `hotfix/**` vs `hotfix` and vs `hotfix/a/b` true, since `**` matches zero or more whole segments; `Develop` vs `develop` true; `main` vs `maintenance` false); schema rejects each invalid form in spec call 6; `catalogs without project git compile unchanged` (sha256 constants captured before the change); canonical: a project's digest unchanged without `git`, changes with it; format 5 chosen only with `git`; lint warning when base matches no pattern.
- [ ] Step 2: run `node --test packages/core/test` → FAIL. Step 3: implement. Step 4: PASS; `pnpm typecheck && pnpm test && pnpm build`; bump `plugin/.claude-plugin/plugin.json` to 0.0.4.
- [ ] Step 5: commit "Let a Project declare its Git workflow".

### Task 2: Git workflow section in the project form

**Files:** `packages/web/src/features/catalog/editor/ProjectFields.tsx` (+ new `GitWorkflowFields.tsx`), item page display, `packages/web/browser/catalog.cases.mjs`.

**Interfaces:** "Git model" select (None, GitHub flow, Git flow, Release branches, Custom) with presets from the spec and detection per spec call 8; Base branch text field (mono); Protected branches list field (mono, hint on `*`/`**`); a live preview line "Agents can't push to: …" listing the patterns; lint findings shown through existing draft diagnostics.

- [ ] Step 1: failing browser cases — `choosing Git flow fills the base and protected branches` (saved draft body has the preset); `editing a preset field shows Custom`; `None removes the Git workflow`; `an invalid branch pattern blocks saving with a message`.
- [ ] Step 2: run → FAIL. Step 3: implement with tokens and existing field components. Step 4: PASS; browser suite.
- [ ] Step 5: commit "Choose a Project's Git workflow from common Git models".

### Task 3: Pin the Git workflow in bundles and enforce it

**Files:** `packages/runtime/src/workflow-stage.ts`, `workflow-records-v2.ts` (manifest revision 5, `git?: { baseBranch, protectedBranches }`), `workflow-runbook-v2.ts` (revision 5), `workflow-git.ts` (`checkPullRequest` takes the git workflow), `workflow-checks-v2.ts`, `cli/workflow-handoff-v2.ts` (bundle check: `git` equals the pinned snapshot's project `git`). Tests: `packages/runtime/test/workflow-v2-{prepare,handoff,integrity}.test.mjs`, `workflow-pull.test.mjs`.

**Interfaces:** manifest revision 5 carries `git` iff the project declares it; runbook revision 5 states the base branch (`--base <baseBranch>`, or the start branch when no `git`) and the refusal rules; check order: existing format checks, then refuse `main`/`master`, the start branch, the base branch, and any protected pattern (via `matchesBranchPattern`), each with its own message naming the pattern.

- [ ] Step 1: failing tests — staging records `git`; revision 5 runbook text with and without `git`; the Review Focus 2 matrix; edited `bundle.json` `git` refused; revision 4 bundle unchanged; pull from a stub catalog with a Git flow project.
- [ ] Step 2: `STD_TEST_SOURCE=1 node --test packages/runtime/test` → FAIL. Step 3: implement. Step 4: PASS from source and built; `pnpm typecheck && pnpm test`.
- [ ] Step 5: commit "Refuse pull requests to a Project's protected branches" (with `plugin/dist`).

### Task 4: Seed, skills and docs

**Files:** `fixtures/authoring-preview.json` (project demo-api GitHub flow, second project Git flow), `scripts/seed-workflows.mjs` if it seeds projects, create-pr skill body (`--base` from RUNBOOK.md), `plugin/skills/run-workflow/SKILL.md`, `docs/portable-agent-workflow.md`, `docs/glossary.md` (Git workflow), `AGENTS.md`. Tests: preview fixture tests, `workflow-pull.test.mjs` preview pull, `plugin-skill.test.mjs`, Postgres seed counts if affected.

- [ ] Step 1: failing tests — preview pull of feature-delivery records the project's `git`; skill mentions `--base` from the runbook.
- [ ] Step 2: FAIL. Step 3: write. Step 4: full verification incl. browser suite and Postgres suite (throwaway container).
- [ ] Step 5: commit "Seed Git workflows for the preview projects and document them".
