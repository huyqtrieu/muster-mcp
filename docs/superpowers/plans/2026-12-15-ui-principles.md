# UI principles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply the eight-principle audit (hierarchy, proximity, optical alignment, tabular numbers, skeletons, empty states, optimistic UI, progressive disclosure) inside the Atelier console.

**Architecture:** Shared primitives first, then skeletons, then per-area fixes. Each task implements the spec rows it names; exact values, copy and tests live in those rows.

**Tech Stack:** React 19, Vite 8, Base UI, @xyflow/react, Playwright browser cases (node:test).

**Spec:** `docs/superpowers/specs/2026-12-15-ui-principles-design.md` (row ids per principle; owner-delegated decisions at the end override the rows they name).

## Global Constraints

- Refine inside Atelier: tokens only (style.css, dark counterparts), no screen redraw; DESIGN.md updated where a rule changes.
- Optimistic UI only where the spec allows; approve/reject, submit for review, save draft, tokens, access, sign-in and role changes stay pessimistic. Every optimistic update rolls back with a visible error on failure.
- Skeletons are built from the screens' own layout classes; layout shift under 0.1 with a 2.5s API delay on the routes touched; prefers-reduced-motion respected (no shimmer animation when reduced).
- Accessibility floor: visible focus, 4.5:1 text / 3:1 UI both themes, no horizontal scroll at 320px; browser cases assert accessible names — update the ones a copy change breaks in the same task.
- Copy: sentence case, "…", curly apostrophes, number and noun joined by a no-break space.
- Verification per task: `pnpm --dir packages/web typecheck` and `pnpm --dir packages/web test` (full browser suite once before committing; under machine load rerun timed-out cases alone and report both).
- Commits: imperative sentence-case subject describing the visible effect, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A slow API (2.5s) on item, Change, workflow and Dashboard pages: the skeleton has the page's shape and nothing jumps when data arrives.
2. A Classification label add that the server refuses: the label disappears again and an error names why.
3. Typing in a 200-character field: the counter digits don't shift width.
4. A validation finding in a folded drawer section opens that fold and focuses the field.
5. An active Providers filter behind "Add filter" still shows as a removable chip.

---

### Task 1: Shared primitives and tokens

**Rows:** T1, T2, T3, T4, S4, O1, P2, H5 (read each row in the spec: problem, fix, test).

**Files:** `style.css`, `shared/ui/primitives.tsx` (Badge), `shared/ui/fields.tsx`, `shared/ui/kokonut/save-status.tsx`, `shared/ui/feedback.tsx`, `shared/standards/version-state.tsx`; DESIGN.md (Badges, Empty states and loading); browser cases in `packages/web/browser/*.cases.mjs`.

- [ ] **Step 1: Failing cases** — one browser case per row's Test column (or the closest observable assertion), named after the behavior.
- [ ] **Step 2: Run** `pnpm --dir packages/web test` — Expected: the new cases FAIL.
- [ ] **Step 3: Implement** the rows exactly as the spec's Fix column says.
- [ ] **Step 4: Run** `pnpm --dir packages/web typecheck && pnpm --dir packages/web test` — Expected: PASS.
- [ ] **Step 5: Commit** "Make numbers steady, badges visible on tinted cells and loaders sit inside their panels".

### Task 2: Skeletons

**Rows:** S1, S3, S6 (read each row in the spec: problem, fix, test).

**Files:** new `shared/ui/skeletons.tsx`; `features/catalog/Item.tsx`, `features/changes/Changes.tsx`, `features/workflows/WorkflowEditor.tsx`, `app/App.tsx`; a browser fixture helper that holds one API route until released; browser cases in `packages/web/browser/*.cases.mjs`.

- [ ] **Step 1: Failing cases** — one browser case per row's Test column (or the closest observable assertion), named after the behavior.
- [ ] **Step 2: Run** `pnpm --dir packages/web test` — Expected: the new cases FAIL.
- [ ] **Step 3: Implement** the rows exactly as the spec's Fix column says.
- [ ] **Step 4: Run** `pnpm --dir packages/web typecheck && pnpm --dir packages/web test` — Expected: PASS.
- [ ] **Step 5: Commit** "Show the shape of item, Change and workflow pages while they load".

### Task 3: Dashboard, Changes and the review loop

**Rows:** H1, H2, S2, P1, O2, H3, U3 (read each row in the spec: problem, fix, test).

**Files:** `features/dashboard/Dashboard.tsx`, `features/changes/Changes.tsx`, `app/WorkspaceShell.tsx`, `style.css`; browser cases in `packages/web/browser/*.cases.mjs`.

- [ ] **Step 1: Failing cases** — one browser case per row's Test column (or the closest observable assertion), named after the behavior.
- [ ] **Step 2: Run** `pnpm --dir packages/web test` — Expected: the new cases FAIL.
- [ ] **Step 3: Implement** the rows exactly as the spec's Fix column says.
- [ ] **Step 4: Run** `pnpm --dir packages/web typecheck && pnpm --dir packages/web test` — Expected: PASS.
- [ ] **Step 5: Commit** "Keep the Dashboard steady while it loads and update the review count as soon as a decision lands".

### Task 4: Item detail, Preview and empty lists

**Rows:** P3, P5, T5, E1, E2, E3, P6 (read each row in the spec: problem, fix, test).

**Files:** `features/catalog/Item.tsx`, `features/catalog/editor/DraftEditor.tsx`, `shared/standards/version-state.tsx`, `features/preview/BriefPreview.tsx`, `features/catalog/Standards.tsx`, `features/workflows/WorkflowList.tsx`, `features/changes/SubmitDrafts.tsx`, `features/workflows/workflows.css`; DESIGN.md (State strip); browser cases in `packages/web/browser/*.cases.mjs`.

- [ ] **Step 1: Failing cases** — one browser case per row's Test column (or the closest observable assertion), named after the behavior.
- [ ] **Step 2: Run** `pnpm --dir packages/web test` — Expected: the new cases FAIL.
- [ ] **Step 3: Implement** the rows exactly as the spec's Fix column says.
- [ ] **Step 4: Run** `pnpm --dir packages/web typecheck && pnpm --dir packages/web test` — Expected: PASS.
- [ ] **Step 5: Commit** "Keep version history beside the editor and give empty lists one clear next step".

### Task 5: Administration and the workflow drawer

**Rows:** U1 (as amended by the owner-delegated decision at the end of the spec), D2, U2, S5, H4, P4, D1, D3 (read each row in the spec: problem, fix, test).

**Files:** `features/members/Members.tsx`, `features/classification/ClassificationAdmin.tsx`, `features/mcp/AdminMcpTokens.tsx`, `features/mcp/ConnectMcp.tsx`, `features/workflows/Inspector.tsx`, `features/workflows/WorkflowList.tsx`, `features/catalog/ClassificationFilter.tsx`; browser cases in `packages/web/browser/*.cases.mjs`.

- [ ] **Step 1: Failing cases** — one browser case per row's Test column (or the closest observable assertion), named after the behavior.
- [ ] **Step 2: Run** `pnpm --dir packages/web test` — Expected: the new cases FAIL.
- [ ] **Step 3: Implement** the rows exactly as the spec's Fix column says.
- [ ] **Step 4: Run** `pnpm --dir packages/web typecheck && pnpm --dir packages/web test` — Expected: PASS.
- [ ] **Step 5: Commit** "Lead the step drawer with its instructions and tuck rarely used controls behind folds".
