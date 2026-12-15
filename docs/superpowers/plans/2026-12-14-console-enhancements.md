# Console enhancements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Brief preview, live "changed from approved" markers, batch submit, a personal dashboard, two tidy-ups and a Project usage panel to the console.

**Architecture:** One new read endpoint (`GET /api/standards/approved`) and two new catalog row fields (`draftAuthor`, `inReview`) land in both backends. The console compiles approved standards in the browser with `@std/core` (`compileStandards`, `resolveRules`, `composeBrief`) through one shared loader, used by the preview page and the Project panel. Everything else is console-only.

**Tech Stack:** pnpm monorepo, TypeScript 7 strict, zod 4, NestJS + TypeORM (Postgres), Hono + D1 (Worker), React 19 + Vite 8 + Base UI, node:test, Playwright browser cases.

**Spec:** `docs/superpowers/specs/2026-12-14-console-enhancements-design.md`

## Global Constraints

- Read AGENTS.md first. Import local files with their `.ts`/`.tsx` extension; `import type` for type-only imports.
- Every API change lands in both `packages/server` (Nest/Postgres) and `packages/worker` (Hono/D1); the shared suite `packages/worker/test/authoring.test.mjs` runs against both (`pnpm test` for D1, `pnpm build:server && pnpm test:postgres` with `STD_AUTHORING_TEST_DATABASE_URL` for Postgres).
- `GET /api/standards/approved` returns approved versions only, never a draft. MCP is unchanged.
- `@std/core` stays free of `node:` imports. If core changes, run `pnpm build` and commit `plugin/dist/std.mjs`.
- Styling: tokens only from `packages/web/src/style.css`, each colour with a dark-theme counterpart; sentence case; one accent; status colour only for review state and always with a text label; radii 12px panels / 8px controls; no shadows on nested elements; no horizontal scroll at 320px; visible focus; `prefers-reduced-motion`.
- Copy is plain and says what an action does and doesn't do. Exact strings from the spec: page "Preview a Brief", nav "Preview", "Preview where this applies", "Preview a Brief in this Project", "Used by this Project", "Submit drafts for review", header link "Submit drafts", "Waiting for your review", "Your drafts", "Nothing is waiting for your review.", "You have no unsubmitted drafts.", "Changed from approved vN: …", "No changes from approved vN", "Includes unapproved draft vN of <key>", "Not selected (n)", "View Brief". Change title prefill "Update <title>" / "Add <title>".
- Browser cases assert on roles and accessible names; changing visible copy means updating cases.
- Commit subjects in imperative sentence case naming the user-visible effect, ending with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A catalog larger than one page (50 items): the loader must read every page of `/api/standards/approved` before compiling. (Task 2 test.)
2. An approval landing between pages: `catalog` changes, the loader restarts, at most three times, then shows a failure with Retry. (Task 2 test.)
3. A workspace with no approved Agent Profile or Project: the preview explains what to approve first instead of showing empty selects. (Task 2 test.)
4. A draft that went stale or into review between listing and submitting on the batch page: the error names the item and the list reloads. (Task 5 test.)
5. Invalid JSON in the editor's JSON mode: the change line hides instead of throwing. (Task 4 test.)

---

### Task 1: Approved-standards endpoint and draft facts on catalog rows (both backends)

**Files:**
- Modify: `packages/core/src/catalog.ts` (add `catalogDigest`), delete `packages/server/src/catalog/catalog-digest.ts` and update its importers.
- Create: `packages/server/src/catalog/standards.controller.ts`; Modify: `packages/server/src/catalog/catalog.module.ts`, `packages/server/src/catalog/catalog.service.ts` (list rows).
- Create: `packages/worker/src/approved.ts`; Modify: `packages/worker/src/index.ts`, `packages/worker/src/items.ts`.
- Modify: `packages/web/src/shared/api/authoring.ts` (types only).
- Test: `packages/worker/test/authoring.test.mjs`, existing MCP tests in `packages/server/test/mcp.test.mjs` must stay green.

**Interfaces:**
- Produces: `catalogDigest(rows: { key: string; version: number; digest: string }[]): Promise<string>` in `@std/core/catalog` (same output as today: sha256 hex over sorted `key@version:digest` lines joined by \n, via core `sha256Hex`).
- Produces: `GET /api/standards/approved?after=<key>` → `ApprovedPage = { items: { key: string; version: number; digest: string; item: AuthoredItem }[]; next: string | null; catalog: string }`, ordered by key, page size as `exportApproved` uses. Signed-in actors only (same guard/auth as `/api/items`).
- Produces: every `/api/items` row gains `draftAuthor: string | null` (author of the current draft version) and `inReview: boolean` (an open Change whose selection still matches includes the current draft version — the same rule `ItemDetail.review` uses).
- Produces (web types): `ItemSummary.draftAuthor: string | null`, `ItemSummary.inReview: boolean`, `export type ApprovedPage` as above.

- [ ] **Step 1: Write failing tests** in `authoring.test.mjs`: `"the approved standards endpoint returns approved versions only, in pages"` — seed an item with approved v1 and draft v2, assert the endpoint returns `version: 1` and the v1 body, never v2; with more than one page, `next` chains and the union equals all approved keys; `catalog` changes after another approval. `"catalog rows say who wrote the draft and whether it is in review"` — after save: `draftAuthor` is the saver, `inReview` false; after submit: true; after approve or reject: false; an approved item with no newer draft has `inReview` false. An unauthenticated request to the new endpoint gets 401.
- [ ] **Step 2: Run** `pnpm build:app && pnpm --dir packages/worker test` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Move `catalogDigest` into core (async) and await it in `ApprovedStandardsService.exportApproved`. Nest: `StandardsController` at `api/standards` with `@Get("approved")` calling `exportApproved(after)`, `ActorGuard`, registered in `CatalogModule`. Worker: `exportApproved(db, after)` in `approved.ts` with one consistent read for the page and the catalog (D1 batch), route in `index.ts` behind the same auth as `/api/items`. Add the two row fields to both list queries (`liveReviewItems` on Nest; the equivalent open-change join on D1).
- [ ] **Step 4: Run** `pnpm --dir packages/worker test`, `pnpm --dir packages/server test` (MCP), and when a test DB is available `pnpm build:server && pnpm test:postgres` — Expected: PASS. `pnpm typecheck` passes.
- [ ] **Step 5: Commit** "Serve approved standards to the console and show draft authors and review state in the catalog".

### Task 2: Approved snapshot loader and the Brief preview page

**Files:**
- Create: `packages/web/src/shared/standards/approved-snapshot.ts`, `packages/web/src/features/preview/BriefPreview.tsx`.
- Modify: `packages/web/src/app/routes.ts`, `packages/web/src/app/App.tsx`, `packages/web/src/app/WorkspaceShell.tsx` (nav link after Workflows, icon from lucide), `packages/web/src/features/catalog/Item.tsx` (link "Preview where this applies"), `packages/web/src/style.css`.
- Test: `packages/web/browser/preview.cases.mjs` (new, imported from `console.browser.mjs`).

**Interfaces:**
- Consumes: `ApprovedPage` (Task 1).
- Produces: `loadApprovedSnapshot(options?: { signal?: AbortSignal; overlay?: AuthoredItem }): Promise<{ snapshot?: Snapshot; diagnostics: { severity: string; message: string; kind?: string; id?: string }[] }>` — reads every page, restarts when `catalog` differs between pages (max 3 restarts, then throws `Error("The approved standards changed while loading.")`), replaces the overlay's key when given, then `compileStandards`. And `useApprovedSnapshot(overlayKey?: string)` returning `{ loading: true } | { error: unknown; retry: () => void } | { data: { snapshot?: Snapshot; diagnostics; overlay?: { key: string; version: number } } }`; with `overlayKey` it reads `/items/<key>` and overlays its latest saved draft when newer than approved.
- Produces: `links.preview(params?: { role?: string; project?: string; path?: string; task?: string; stacks?: string[]; with?: string }): string` → `#/preview?...`; `Route` gains `{ view: "preview"; params: PreviewParams }`.

- [ ] **Step 1: Write failing browser cases** with a synthetic `/api/standards/approved` fixture: `"a Brief preview lists the Rules a Role would get in a Project and why"` (choose Role and Project, a path that matches a `when.paths` Rule: the Rule is listed under selected with its reason; a Rule needing another Project appears under "Not selected (n)" with "requires project …"; "View Brief" shows the composed text containing the selected Rule's summary); `"the preview reads every page and restarts when approvals land between pages"` (two pages, then a fixture whose `catalog` changes once: results still appear; changing every time: failure with a Retry button); `"the preview explains what to approve first when there is no approved Agent Profile or Project"`; `"Preview where this applies opens the preview with the draft and says so"` (from a Rule item page; the banner reads "Includes unapproved draft v2 of rule:…"); `"the preview fits a 320px screen"` (no horizontal scroll). Query parameters prefill the inputs.
- [ ] **Step 2: Run** `pnpm --dir packages/web test` — Expected: the new cases FAIL.
- [ ] **Step 3: Implement** the loader, route, nav link "Preview", and `BriefPreview`: inputs Role (approved Agent Profiles), Project (approved Projects), File path, Task, Stacks (multi-select of approved Stacks, hint that the console assumes these because it can't read the repository); results: selected Rules (summary, level, ID, reason), problems, fold "Not selected (n)", fold "View Brief" (note when truncated), ungated reason when the path is ungated; boundary copy (shows what `std` would select from approved standards, Briefs are advisory, nothing changes). Inputs sync to the URL with `location.replace`. Use `resolveRules` and `composeBrief` with `targets: [{ path, stacks }]`. The item page link passes `with=<key>` and, for a Rule whose `when.projects` has exactly one entry, `project`.
- [ ] **Step 4: Run** `pnpm --dir packages/web typecheck && pnpm --dir packages/web test` — Expected: PASS.
- [ ] **Step 5: Commit** "Preview which approved Rules a Brief would select for a Role, Project and file".

### Task 3: "Used by this Project" on Project detail

**Files:**
- Create: `packages/web/src/features/catalog/ProjectUsage.tsx`; Modify: `packages/web/src/features/catalog/Item.tsx`, `packages/web/src/style.css`.
- Test: `packages/web/browser/preview.cases.mjs`.

**Interfaces:**
- Consumes: `useApprovedSnapshot()` and `links.preview({ project })` (Task 2).

- [ ] **Step 1: Write failing case** `"a Project's page shows the Rules scoped to it, its Fixtures and a link to preview a Brief there"`: a Rule with `when.projects: ["demo-api"]` is listed and links to its item; a Rule scoped to another Project is not; a Fixture with `project: "demo-api"` is listed; "Preview a Brief in this Project" links to `#/preview?project=demo-api`; a Project with none shows "None" in each group.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `ProjectUsage({ projectId }: { projectId: string })` rendered only for `kind === "project"`: inside the item status rail when it shows (place it after the status section in `.item-layout`, grid area beside the editor), otherwise after the editor; loading and failure states use the shared feedback components.
- [ ] **Step 4: Run** `pnpm --dir packages/web test` — Expected: PASS.
- [ ] **Step 5: Commit** "Show which approved Rules and Fixtures a Project is used by".

### Task 4: Live "changed from approved" line in the editor

**Files:**
- Create: `packages/web/src/shared/standards/changed-fields.ts`; Modify: `packages/web/src/features/changes/ItemDiff.tsx` (use it), `packages/web/src/features/catalog/editor/DraftEditor.tsx`, `packages/web/src/features/catalog/editor/RuleFields.tsx` (export the section of a field), `packages/web/src/features/catalog/Item.tsx`, `packages/web/src/style.css`.
- Test: `packages/web/browser/editor.cases.mjs`, `packages/web/browser/reviews.cases.mjs` (unchanged behaviour).

**Interfaces:**
- Produces: `changedFieldPaths(before: AuthoredItem, after: AuthoredItem): string[][]` (the paths ItemDiff's `changedFields` finds today, sorted by `fieldRank`); `ruleSectionOf(path: string[]): RuleSection`; `DraftEditor` prop `approved?: { version: number; item: AuthoredItem }`.

- [ ] **Step 1: Write failing cases** `"the editor lists the fields that differ from the approved version as you type"` (Rule with approved v1 and draft v2 differing in Body: line reads "Changed from approved v1: Body"; editing Summary adds Summary; reverting both reads "No changes from approved v1"; the Content tab's accessible name includes "has changes" while it holds a change); `"invalid JSON hides the change line instead of failing"`; `"a new item shows no change line"`. Existing review diff cases still pass.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the shared function (ItemDiff switches to it with identical output), the line under the tab list using `fieldLabel`, and the tab marker (visible dot plus visually hidden ", has changes").
- [ ] **Step 4: Run** `pnpm --dir packages/web test` — Expected: PASS.
- [ ] **Step 5: Commit** "Show which fields differ from the approved version while editing".

### Task 5: Submit several drafts in one Change, and the Change title prefill

**Files:**
- Create: `packages/web/src/features/changes/SubmitDrafts.tsx`, `packages/web/src/shared/standards/change-title.ts`.
- Modify: `routes.ts` (`links.submitDrafts = "#/changes/new"`, route `{ view: "submit-drafts" }` matched before `#/changes/:id`), `App.tsx`, `packages/web/src/features/changes/Changes.tsx` (header link "Submit drafts" for authors), `packages/web/src/features/catalog/SubmitDraft.tsx` and `Item.tsx` (prefill), `style.css`.
- Test: `packages/web/browser/submission.cases.mjs`.

**Interfaces:**
- Consumes: `ItemSummary.draftAuthor`, `ItemSummary.inReview` (Task 1).
- Produces: `changeTitleFor(item: AuthoredItem, hasApproved: boolean): string` → `Update <itemTitle or id>` / `Add <itemTitle or id>`; `SubmitDraft` prop `suggestedTitle?: string` used as the initial value.

- [ ] **Step 1: Write failing cases** `"several of your drafts go into one Change"` (lists only the caller's drafts newer than approved and not in review — a teammate's draft, an in-review draft and an approved-only item are absent; tick two, the title is empty and required, submit posts both keys with their etags and opens the Change); `"one ticked draft prefills the title"` ("Update …" for an item with an approved version, "Add …" otherwise); `"a draft that changed before submitting is named and the list reloads"` (412 or 409 from the fixture); `"the item page prefills the Change title"`; 320px has no horizontal scroll.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** Read all catalog pages, filter by `isActor(identity, draftAuthor)`, `draftVersion > (approvedVersion ?? 0)`, `!inReview`; show title (summary or ID), kind, draft version, a link to the item, a checkbox, and "Select all". Submit at most 50. Read-only roles see the same "no permission" pattern other author-only routes use.
- [ ] **Step 4: Run** `pnpm --dir packages/web test` — Expected: PASS.
- [ ] **Step 5: Commit** "Submit several of your drafts in one Change and prefill the Change title".

### Task 6: Personal dashboard, Tech stack column, docs

**Files:**
- Modify: `packages/web/src/features/dashboard/Dashboard.tsx`, `packages/web/src/features/catalog/Standards.tsx`, `style.css`; `docs/glossary.md`, `AGENTS.md`, `docs/architecture.md`, `DESIGN.md` (item status rail and change marker components).
- Test: `packages/web/browser/workspace.cases.mjs`, `packages/web/browser/catalog.cases.mjs`.

**Interfaces:**
- Consumes: `ItemSummary.draftAuthor`, `ItemSummary.inReview` (Task 1), `links.submitDrafts` (Task 5).

- [ ] **Step 1: Write failing cases** `"the dashboard starts with what is waiting for you"` (maintainer: "Waiting for your review" lists open Changes by others, newest first, at most five, not their own; "Your drafts" lists their unsubmitted drafts with "Submit drafts"; empty states read "Nothing is waiting for your review." and "You have no unsubmitted drafts."; a member sees no review panel); `"workflow counts no longer fetch each pending workflow"` (no `/api/items/workflow:…` request; counts come from `inReview`); `"the Tech stack column appears only when a listed item has a Tech stack label"`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the two panels above Recent changes, swap the workflow fan-out for `inReview`, make the Tech stack header, cells and narrow label conditional on the page having any label. Docs: glossary entries **Project** (text in the spec) and **Brief preview**; AGENTS.md command/route notes for `/api/standards/approved` and `#/preview`; architecture endpoint list; DESIGN.md components.
- [ ] **Step 4: Run** `pnpm build:app && pnpm typecheck && pnpm test && pnpm --dir packages/web test` — Expected: PASS (known flaky browser cases pass when run alone).
- [ ] **Step 5: Commit** "Start the dashboard with your reviews and drafts, and hide the empty Tech stack column".
