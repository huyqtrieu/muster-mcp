# Library, Commands, stacks and a fuller layout — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rename the catalog to Library, add the Command kind, browse by tech stack, page by 10, give every route a layout skeleton, use wide screens, and make the workflow canvas fill the window with a full screen mode.

**Architecture:** Command is wired like Template through core → runtime → server/worker → console, behind a snapshot format 6 used only when a Command exists. Everything else is console work in `packages/web` (routes, Standards/Library feature, shared skeletons, style.css container queries, workflow editor).

**Tech Stack:** TypeScript 7, zod 4, NestJS/TypeORM/Postgres, Hono/D1, React 19, Vite 8, Playwright browser cases.

**Spec:** `docs/superpowers/specs/2026-12-16-library-commands-layout-design.md` (sections L1–L7). Command wiring checklist from recon: `/private/tmp/claude-1375177756/s/755703087430/scratchpad/lib-audit/command-kind.md`.

## Global Constraints

- Read AGENTS.md first. Import local files with their `.ts`/`.tsx` extension; `import type` for types; zod for external input.
- Use design tokens (`var(--space-*)`, `--accent`, radii); no hard-coded colors; every color has a dark counterpart. Sentence case copy.
- Two-column layouts switch at `@container workspace (min-width: 75rem)`; 1280px wide stays one column; no horizontal scroll at 320px; prose ≤ ~80ch.
- Rule selection, Briefs and canonical digests of existing kinds do not change. Existing compile/canonical sha256 pins must not change.
- Snapshot format 6 (min_runtime 0.0.5) only when at least one Command exists.
- `plugin/dist/std.mjs` must match `pnpm build` in any commit that changes core or runtime.
- Browser cases assert on accessible roles and names; update cases when visible copy changes.
- Reduced motion: no shimmer. Skeletons keep the page layout: CLS < 0.02 with a 2.5s API delay.
- Commit messages: imperative sentence case describing the user-visible effect, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `.env`, `.dev.vars`, `.claude/settings.local.json` or `.unslop/`.
- Don't dispatch subagents.

## Review Focus

1. An old `#/standards/items/<key>?kind=rule&page=2` link: lands on the same item in `#/library...` with filters and page kept, and Back doesn't bounce to the old address.
2. A workspace with no Command compiles byte-identical to before (format unchanged); one with a Command is refused by a format-5 parse.
3. Stack row with a stack chosen and 23 mixed items: page 2 starts mid-group and repeats that group's heading with the full group count.
4. Full screen + open step drawer + Esc: drawer closes, full screen stays; second Esc leaves full screen; F typed in the step name field types "F".
5. Skeleton → data on a slow network at 1440: no column jumps on Dashboard, Members, Preview (two-column at ≥75rem in both states).

---

### Task 1: Command kind in core and the runtime

**Files:** `packages/core/src/{schema,authoring,canonical,classification,layout,lint,compile,export-standards,export-native,index}.ts`, `packages/core/test/*.test.mjs`, `packages/core/test-support/fixtures.mjs`, `packages/runtime/src/cli/pull.ts` (+ usage strings), `plugin/.claude-plugin/plugin.json`, `plugin/dist/std.mjs`, runtime tests.

**Interfaces — Produces:** `AuthoredItem` member `{ kind: "command"; id; name; description; argument_hint?; body; classification? }`; `itemKinds` includes `"command"`; `snapshotCompatibility.commands = { format: 6, min_runtime: "0.0.5" }`; `isSkillOrTemplate` unchanged; new `isNamedBody(item)` true for skill, template, command if useful to callers.

- [ ] Tests first (node:test): layout parses `commands/review-pr.md` (front matter name/description/argument_hint + body) and writes the same bytes back; lint errors `command_name`, `command_description`, `command_body` with the spec's messages; compile of a corpus without Commands keeps the existing format and sha256 pins; with a Command → format 6, min_runtime 0.0.5; a format-5 snapshot containing a Command fails to parse; `renderNativeLean` emits `.claude/commands/review-pr.md` with `description` and `argument-hint`; canonical digest of a Command pinned in canonical.test.mjs (not in fixtures/golden/standards); `std pull --id command:review-pr` prints the body.
- [ ] Run `pnpm --filter @std/core test` and runtime tests: new tests fail.
- [ ] Implement following the recon checklist (every `Record<Kind,…>`, the compile items filter, export-standards default branch).
- [ ] `pnpm typecheck && pnpm test && pnpm build`; commit including `plugin/dist/std.mjs`.

### Task 2: Command kind in the server, worker and MCP

**Files:** `packages/server/src/migrations/<new>-command-kind.ts` registered in `data-source.ts`, `packages/worker/migrations/0005_command_kind.sql`, kind lists/validation in both, `packages/server/test/mcp.test.mjs`, `packages/worker/test/authoring.test.mjs`, `packages/worker/test-support/items.mjs`.

**Interfaces — Consumes:** Task 1 schema and `itemKinds`.

- [ ] Tests: create, submit, approve a `command:review-pr` draft on both backends (authoring suite runs on D1 and, with env, Postgres); MCP `list_standards` lists it and `get_standard` returns its body; `export_standards` includes `commands/review-pr.md`.
- [ ] Migrations widen the kind CHECK; server down() refuses while Command rows exist (guarded) — mirror `skill-template-kinds.ts`; worker rebuild mirrors 0004.
- [ ] `pnpm build:app && pnpm typecheck && pnpm test`; Postgres suite on a temporary container (`docker run -d --rm -p 55491:5432 -e POSTGRES_PASSWORD=pg postgres:17`, then `pnpm build:server && STD_AUTHORING_TEST_DATABASE_URL=postgres://postgres:pg@127.0.0.1:55491/postgres STD_AUTHORING_BACKEND=postgres pnpm test:postgres`); stop the container you started. Commit.

### Task 3: Command in the console, seed and docs

**Files:** `packages/web/src/shared/api/authoring.ts` (kindNames, kindIcons), `features/dashboard/Dashboard.tsx` (kindPlurals), `features/catalog/NewDraft.tsx`, `features/catalog/Standards.tsx` (kind tray), `features/catalog/examples.ts`, `features/catalog/editor/{DraftEditor,NamedBodyFields}.tsx` + new `CommandFields.tsx`, `shared/standards/item-record.tsx`, `fixtures/authoring-preview.json` and/or `scripts/seed-docker-preview.mjs`, `docs/glossary.md`, `docs/architecture.md`, `docs/portable-agent-workflow.md`, browser cases.

- [ ] Browser case "Members create a Command draft with an argument hint": New draft → Command → fields Name, Description, Argument hint, Prompt → Save → item page shows kind Command and `command:<id>`; kind filter shows Commands.
- [ ] Implement per spec L7 console bullets. Seed: approved `command:review-pr`; Tech stack labels TypeScript, React, NestJS, Python registered and applied to fitting seeded items (needed by Task 5).
- [ ] Glossary **Command** entry (spec L7 first line, plus "Not staged into workflow bundles yet."); architecture and portable-agent-workflow notes.
- [ ] Web suite + typecheck; commit.

### Task 4: Library name, routes and 10 per page

**Files:** `packages/web/src/app/{routes.ts,App.tsx,WorkspaceShell.tsx,WorkspaceSearch.tsx}`, `features/catalog/Standards.tsx` (title, labels), `shared/ui/paginate.ts`, browser cases and their route helpers, AGENTS.md/DESIGN.md/docs route mentions.

**Interfaces — Produces:** `links.library`, `links.catalog`, `links.item`, `links.version`, `links.newDraft` now build `#/library...`; `readRoute` accepts `#/library...`; `legacyLibraryHash(hash): string | null` maps `#/standards...` → `#/library...` (keeps query). Keep `links.standards` as an alias of `links.library` only if removing it churns too much — prefer renaming.

- [ ] Unit test (`browser/*.test.mjs`) for `legacyLibraryHash`: `#/standards` → `#/library`; `#/standards/items/rule%3Aa?kind=rule&page=2` → `#/library/items/rule%3Aa?kind=rule&page=2`; `#/standards/new` → `#/library/new`; `#/workflows` → null.
- [ ] Browser cases: nav link "Library" current on the list; heading "Library"; title "Library | Muster"; visiting `#/standards?kind=rule` ends on `#/library?kind=rule` via replace; 12 seeded items → page 1 shows 10, Next shows 2 ("11–12 of 12"); Workflows and Changes page by 10.
- [ ] Implement; the redirect runs before render (layout effect / hash listener with `location.replace`).
- [ ] Web suite + typecheck; commit.

### Task 5: Browse Library by stack

**Files:** `features/catalog/Standards.tsx` (+ new `features/catalog/StackRow.tsx`), `features/catalog/editor/RuleFields.tsx`, `style.css`, browser cases.

**Interfaces — Consumes:** labels from `labelsPath` (`/classification/labels`, facet `stacks`); `CatalogFilters.classification.stacks`.

- [ ] Browser cases: with labels registered, a "Stack" group of segments "All stacks", "TypeScript", …; choosing React sets `stacks=React` in the address, keeps kind/status/query, results grouped with headings "Rules · N" etc.; with kind chosen no group headings; page 2 continuing a group repeats its heading; Classification disabled → no Stack row; Rule with `when.stacks: ["react"]` and no label shows hint with "Add label" which adds Tech stack React.
- [ ] Implement per spec L3; toolbar still two rows at 1280 (screenshot check).
- [ ] Web suite + typecheck; commit.

### Task 6: Layout-shaped skeletons everywhere

**Files:** `shared/ui/feedback.tsx`, `shared/ui/skeletons.tsx`, `app/App.tsx` (Suspense fallback by route), `features/members/Members.tsx`, `features/preview/BriefPreview.tsx`, `features/changes/SubmitDrafts.tsx`, `features/workflows/{NewWorkflow,DownloadConfiguration,WorkflowList}.tsx`, `features/classification/{ClassificationAdmin,ClassificationControls}.tsx`, `features/catalog/ClassificationFilter.tsx`, `features/mcp/{AdminMcpTokens,ConnectMcp}.tsx`, Project usage rail, `style.css`, browser cases.

**Interfaces — Produces:** `routeSkeleton(route: Route): ReactNode` used by the Suspense fallback; skeleton components named `<Page>Skeleton`.

- [ ] Browser cases with a delayed API (existing delay helper): each route in spec L4 shows its skeleton (`aria-busy` region with the page's heading present) and no element with role progressbar/spinner; no skeleton bar narrower than 24px; CLS < 0.02 for Members, Preview, Submit drafts, Classification, Connect MCP.
- [ ] Implement per spec L4 list (shapes must match Task 7's two-column layouts at ≥75rem where it applies — coordinate by using the same layout classes).
- [ ] Web suite + typecheck; commit.

### Task 7: Use the width — Preview, Dashboard, Members, Classification, Connect MCP

**Files:** `style.css` (+ feature CSS), `features/preview/BriefPreview.tsx`, `features/dashboard/Dashboard.tsx`, `features/members/Members.tsx`, `features/classification/ClassificationAdmin.tsx`, `features/mcp/*.tsx`, their skeletons from Task 6, browser cases.

- [ ] Browser cases at 1440×900: Preview rules list has ≥3 columns and the form is left of the results; Dashboard Waiting and Recently decided are side by side (same top), and with no drafts the grid stays two columns; Members role select is within 320px of the email cell's right edge; "What each role can do" panel visible; Classification table renders with empty groups ("No labels yet") and sits right of the form; Connect MCP setup is right of tokens. At 1280: all single column. At 320: no horizontal scroll.
- [ ] Implement per spec L5 bullets for these pages.
- [ ] Web suite + typecheck; commit.

### Task 8: Use the width — Changes, editor, New workflow, Library list, Submit drafts

**Files:** `style.css`, `features/workflows/workflows.css`, `features/workflows/NewWorkflow.tsx`, `features/catalog/editor/DraftEditor.tsx`, `features/changes/{Changes,SubmitDrafts}.tsx`, `features/catalog/Standards.tsx`, browser cases.

- [ ] Browser cases at 1440: Changes date column narrower than 160px; Change review column between 20rem and 26rem; New workflow examples in 2 columns; Rule editor at 1920 shows the source preview beside the fields (fold gone at that width, still a fold below 70rem); docked Library list width between 18rem and 24rem at 1920; Submit drafts "Open draft" links share one x position. 320: no horizontal scroll.
- [ ] Implement per spec L5.
- [ ] Web suite + typecheck; commit.

### Task 9: Workflow canvas fills the window, with full screen

**Files:** `features/workflows/{WorkflowEditor,EditorToolbar or equivalent}.tsx`, `features/workflows/editor.css`, `app/WorkspaceShell.tsx` (hide chrome in full screen), browser cases (`workflows.cases.mjs`).

**Interfaces — Produces:** `useFullScreen()` (or state in WorkflowEditor) toggling `data-full-screen` on the shell root.

- [ ] Browser cases: at 1280×900, 1440×900, 1920×1080 the canvas bottom is within 32px of the viewport bottom and document doesn't scroll; validation status sits in the toolbar; "Full screen" button (aria-pressed) hides navigation landmark and page heading and the canvas covers ≥95% of the viewport; F toggles (not when typing in an input); Esc with step drawer open closes drawer first, then Esc exits; dialogs/toasts visible in full screen; minimap doesn't overlap any step node after opening fit at 1280.
- [ ] Implement per spec L6.
- [ ] Web suite + typecheck; commit.

### Task 10: Design docs

**Files:** `DESIGN.md`, `.impeccable/design.json`, `AGENTS.md` (Library route names, Command kind in layout/invariants text where kinds are listed).

- [ ] Document: Library naming, stack row, skeleton rule ("every route has a layout skeleton; loaders never collapse"), 75rem two-column rule, workflow full screen. Keep existing rules.
- [ ] `pnpm typecheck`; commit.
