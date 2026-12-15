# Numbered pagination Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Numbered pagination (Previous · pages · Next, "A–B of N", `page` in the URL) on Standards, Workflows and Changes.

**Architecture:** A shared `Pagination` component and a `paginate` helper in the console. Standards and Workflows read every cursor page of `/api/items` (cap 40 pages) and page locally; Changes gets server-side `limit`/`offset`/`status` with totals and counts on both backends.

**Tech Stack:** React 19, Vite, NestJS + TypeORM (Postgres), Hono + D1, node:test, Playwright browser cases.

**Spec:** `docs/superpowers/specs/2026-12-14-pagination-design.md`

## Global Constraints

- Page size 25; `page` is 1-based in the hash query; absent = 1; filter/search/kind change resets to 1; out-of-range shows the last page.
- Copy: "Previous", "Next", "Page N of M", range "A–B of N" with an en dash (U+2013); `nav` named "Pagination"; page buttons named "Page N"; current page `aria-current="page"`.
- Items cap: 40 pages (2,000 rows); beyond it show "Showing the first 2,000. Refine the search to see the rest."
- Changes API: `limit` 1–100, `offset` ≥ 0, optional `status` (open|approved|rejected); response `{ changes, total, counts: { all, open, approved, rejected } }`; no `limit` = all Changes as today. Invalid values → 422 like other validation errors in that backend.
- AGENTS.md: both backends with tests in `packages/worker/test/authoring.test.mjs` (D1 via `pnpm test`, Postgres via `pnpm build:server && pnpm test:postgres` with `STD_AUTHORING_TEST_DATABASE_URL`); Atelier tokens only (DESIGN.md); accessibility floor; 320px without horizontal scroll.
- Commit subjects imperative sentence case ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A filter change while on page 3 must land on page 1, not an empty page. (Task 1 case.)
2. A deep link to `page=99` shows the last page and a correct range line. (Task 1 case.)
3. Opening an item from page 2 of the Standards list keeps page 2 in the list beside it. (Task 1 case.)
4. Approving a Change while on the last Open page that becomes empty moves to the previous page. (Task 2 case.)
5. The Changes status tabs' counts stay right while paging (they come from `counts`, not from the current page). (Task 2 case.)

---

### Task 1: Pagination component, Standards and Workflows

**Files:** Create `packages/web/src/shared/ui/pagination.tsx` (and `shared/ui/paginate.ts` if separate); modify `app/routes.ts` (`page` in `CatalogFilters` and the workflow list's query), `features/catalog/Standards.tsx`, `features/workflows/WorkflowList.tsx`, `style.css`. Tests: `packages/web/browser/catalog.cases.mjs`, `workflows.cases.mjs` (update cases that relied on "Load more").

**Interfaces — Produces:** `paginate<T>(rows: readonly T[], page: number, size?: number): { rows: T[]; page: number; pages: number; from: number; to: number; total: number }` (page clamped to 1..pages; size default 25); `Pagination({ page, pages, from, to, total, hrefFor?: (page: number) => string, onPage?: (page: number) => void, compact?: boolean })`.

- [ ] **Step 1: Failing cases:** `"Standards pages 25 at a time with numbered pages and a range"` (60 fixture items: "1–25 of 60", Next → URL has page=2 and "26–50 of 60", "Page 3" → "51–60 of 60", Previous works, current page has aria-current); `"a filter change returns to page 1"`; `"a deep link past the last page shows the last page"`; `"opening an item keeps the list on its page"` (compact control shows "Page 2 of 3"); `"Workflows pages the same way"`; `"the pagination fits 320px"`; `"more than 2,000 rows says to refine the search"` (fixture with next cursors beyond 40 pages).
- [ ] **Step 2: Run** `pnpm --dir packages/web test` — Expected: new cases FAIL.
- [ ] **Step 3: Implement** the helper and component (ellipsis algorithm: always first and last, current ±1, an ellipsis where numbers are skipped); read all cursor pages for the current filters (abortable, dedupe by key, cap 40) replacing "Load more"; thread `page` through routes and links (filters change → page omitted).
- [ ] **Step 4: Run** `pnpm --dir packages/web typecheck && pnpm --dir packages/web test` — Expected: PASS.
- [ ] **Step 5: Commit** "Page Standards and Workflows 25 at a time with numbered pages".

### Task 2: Server-paged Changes

**Files:** Modify `packages/server/src/changes/changes.controller.ts` + `changes.service.ts`, `packages/worker/src/changes.ts` + `index.ts`, `packages/web/src/features/changes/Changes.tsx`, `packages/web/src/shared/api/authoring.ts` (types), `app/routes.ts` (page on the changes route). Tests: `packages/worker/test/authoring.test.mjs`, `packages/web/browser/reviews.cases.mjs`.

**Interfaces — Consumes:** `Pagination` and `paginate`'s range math from Task 1. **Produces:** `ChangePage = { changes: ChangeSummary[]; total: number; counts: { all: number; open: number; approved: number; rejected: number } }`.

- [ ] **Step 1: Failing tests:** backend `"changes page with limit, offset and status and report totals and counts"` (seed > 25 Changes across statuses; limit/offset slices match the unpaged order; status filters; total and counts right; no limit returns all; bad limit → 422), web `"the Changes queue pages 25 at a time and keeps status counts"` and `"approving the last Change on a page moves back a page"`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** both backends (counts in one query per backend) and the Changes list using `limit=25&offset=(page-1)*25&status=…`, with the Pagination control and `page` in the URL; the status tabs use `counts`.
- [ ] **Step 4: Run** `pnpm build:app && pnpm typecheck && pnpm test && pnpm --dir packages/web test`, plus Postgres when the test DB is available — Expected: PASS.
- [ ] **Step 5: Commit** "Page the Changes queue on the server with totals and status counts".
