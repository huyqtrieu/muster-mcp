# Project Git workflow for pull request steps

Status: draft for review (2026-12-14)

## Intent

The pull request step (see `2026-12-14-skills-and-templates-design.md`) lets an agent push a branch and open a pull request. Today the runner only refuses a push to `main`, `master` and the branch the run started on. Teams use different Git models: GitHub flow targets `main`; Git flow targets `develop` and also guards `main`, `release/*` and `hotfix/*`; release-branch teams guard `release/*`. A team on Git flow that starts a run from a feature branch is not protected against a push to `develop`. The user decided the target branch and the protected branches belong to each **Project**, authored and reviewed in the console, because they depend on the team's Git model.

## Goals

- A Project can declare a **Git workflow**: the **base branch** pull requests target, and **protected branches** (names or patterns) an agent must never push to.
- The console offers presets for common Git models (GitHub flow, Git flow, Release branches) that fill the fields, which stay editable, plus Custom.
- Pull and prepare pin the Project's Git workflow into the bundle with the other standards; the pull request step opens its pull request against the base branch; the runner refuses a pushed branch that matches a protected pattern, equals the base branch, or equals the branch the run started from.
- A Project without a Git workflow keeps today's behaviour exactly.

## Non-goals

- No reading of the remote's real default branch or branch protection rules (the runner stays offline).
- No per-workflow or per-run override flag (the user chose the Project as the single place).
- No change to how Rules are selected; the Git workflow never affects Briefs.

## Approaches considered

1. Keep today's rule (start branch + main/master). Leaves Git flow teams exposed. Rejected.
2. A `--base-branch` flag at pull time. Depends on each developer remembering it. Rejected.
3. **Project-level Git workflow (chosen by the user),** reviewed like other standards, with presets per Git model.

## Design

### Project item (core)

- Optional `git` on the project item: `{ base_branch: string; protected_branches: string[] }`.
  - `base_branch`: a short branch name (same rules the pull request check uses: valid for `git check-ref-format --branch`, no `refs/`, `heads/`, `tags/`, `remotes/` prefix, not `@` or `HEAD`).
  - `protected_branches`: 1–20 unique entries, each a short branch name or a pattern where `*` matches any characters except `/` and `**` matches any characters including `/` (for example `release/*`, `hotfix/**`). Matching is case-insensitive.
- Canonical digests: `git` joins the project's canonical field list; a project without `git` keeps its existing digest (absent fields are dropped). The golden test is extended deliberately.
- Lint: invalid base branch or pattern → error at the field; `protected_branches` should include the base branch → warning `project_base_unprotected` when it does not match any pattern.
- Snapshot: projects carry `git` when set. A snapshot in which any project has `git` is **format 5** (`min_runtime: "0.0.4"`), chosen only when needed, the same way format 4 is chosen for Skills and Templates; other catalogs keep their bytes.
- A shared matcher `matchesBranchPattern(branch: string, pattern: string): boolean` lives in core so the console preview and the runner agree.

### Console

- Project draft form gains a **Git workflow** section: a "Git model" select (GitHub flow, Git flow, Release branches, Custom, None), **Base branch** text field (mono), **Protected branches** list field (one per line, mono) with a hint explaining `*`/`**`. Choosing a preset fills both fields; editing a field switches the select to Custom. "None" removes `git`.
  - GitHub flow: base `main`; protected `main`.
  - Git flow: base `develop`; protected `main`, `develop`, `release/*`, `hotfix/*`.
  - Release branches: base `main`; protected `main`, `release/*`.
- The project item page shows the Git workflow; lint findings show like other draft diagnostics.

### Bundle and runner

- Staging copies the enrolled project's `git` (when set) into `bundle.json` as `git: { baseBranch, protectedBranches }` at **runbook revision 5**; revisions 1–4 stay byte-identical and accepted (revision 4 shipped to GitHub, so it is frozen).
- Revision 5 pull request step text: open the pull request with `--base <baseBranch>` when the project declares one (otherwise against the branch the run started from), and the exact refusal rules below.
- Pull request check (revision 5 bundles with `git`): the pushed branch is refused when it equals the base branch, matches any protected pattern, or equals the branch the run started from (`baseBranch` in handoff.json, as today). Without `git`: today's rule (start branch, `main`, `master`).
- `std workflow start` still records the start branch; there is no new start check (starting from a protected branch such as `develop` is normal).

### Seed, docs, skill

- Preview seed: `project:demo-api` uses GitHub flow; the second preview project uses Git flow.
- The seeded `create-pr` skill and the run-workflow skill read the base branch from RUNBOOK.md and pass `--base`.
- Docs (portable-agent-workflow, glossary entry "Git workflow", AGENTS.md) describe the fields and rules.

## Calls made after the builder check

1. **Revision 5 for every new format 2 bundle** (like revision 4 before it), so one current revision exists; its Git text varies with whether the project declares `git`. Revisions 1–4 frozen and accepted.
2. **Builds on main**, where Skills/Templates, format 4 and revision 4 already shipped; format 5 is a superset of format 4 (it may also carry Skills and Templates) and revision 5 a superset of revision 4.
3. **main and master stay refused always**, in addition to the Project's rules, so a mis-configured project cannot open a hole the old rule closed.
4. **Pinning:** `bundle.json` `git` is part of the manifest, whose digest the run already records (`bundleSha256`); the runner checks at start that `bundle.json` `git` equals the enrolled project's `git` in the pinned snapshot, and refuses a mismatch; after start the digest pins it, so validation does not re-read the snapshot. A pull-request bundle that records `git` must also start from a checkout the pinned snapshot enrolls as the assignment's project.
5. **Matcher semantics:** patterns are split on `/`; `*` matches zero or more characters within one segment; a segment that is exactly `**` matches zero or more whole segments; any other character matches itself; comparison is case-insensitive; empty segments (`a//b`, leading or trailing `/`) are invalid patterns. No `?`, `[...]` or `!`.
6. **Validation in zod** (no Git call in core): a branch name or pattern segment is 1–100 characters of `[A-Za-z0-9._\-/*]`, must not start with `-` or `.`, must not end with `.lock` or `.`, must not contain `..`, `@{` or `//`, must not be `@` or `HEAD` (case-insensitive) and must not start with `refs/`, `heads/`, `tags/` or `remotes/`; `*` is allowed only in `protected_branches`.
7. **Lint warning** `project_base_unprotected` is a warning (does not block saving or approval).
8. **Console preset detection:** the select shows the preset whose exact base and protected list (order-insensitive) equal the current values, otherwise Custom; None when `git` is absent.
9. **`--base` is guidance to the agent** through the runbook and skills; the runner cannot see the remote pull request's target, consistent with URL attestation today.
10. **Seed:** the preview has two projects; the second one gets Git flow.

## Constraints

- Item keys, drafts and approved pointers unchanged; no storage migration (project bodies are JSON).
- Canonical digests of existing items unchanged; golden test extended deliberately.
- `plugin/dist/std.mjs` matches `pnpm build`; plugin version 0.0.4 for format 5.
- Console: tokens only, dark-theme counterparts, sentence case, accessibility floor.

## Failure cases

- A Project's pattern list that would protect nothing useful (empty) → schema error (min 1).
- Pushed branch `release/1.2` with protected `release/*` → refused, run state unchanged.
- Pushed branch `feature/x` with base `develop` → accepted (when tree checks pass).
- A revision 4 bundle → unchanged behaviour.
