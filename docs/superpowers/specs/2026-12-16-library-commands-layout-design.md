# Library, Commands, stacks and a fuller layout

Date: 2026-12-16. Owner decisions in the conversation of 2026-12-15/16. This is phase 1 of two; phase 2 (Skills, Commands and Agent Profiles carry their Rules and output Template) gets its own spec.

## Why

The owner finds the console hard to work in: many pages leave large empty areas, the workflow canvas is a short strip, lists are long, and loading states still jump. They also want a place for reusable agent commands, want everything browsable by tech stack ("a rule of a stack, a skill of a stack"), and want the catalog called **Library**.

## Goals

1. **L1 Library.** "Standards" as the name of the page and nav entry becomes "Library".
2. **L2 Pagination.** Lists show 10 items per page.
3. **L3 Stack view.** Library can be browsed by tech stack across every kind.
4. **L4 Skeletons.** Every route shows a skeleton shaped like its own layout while it loads; no spinners and no 0px bars.
5. **L5 Layout.** Wide screens use their width; no page leaves a large empty column or bottom without reason.
6. **L6 Workflow editor.** The canvas fills the window, with a full screen mode.
7. **L7 Command.** A new item kind for agent commands, reviewed and delivered like Skills and Templates.

## Non-goals and anti-goals

- No change to Rule selection, Briefs, or the canonical digest of existing kinds.
- Commands are not staged into workflow bundles in this phase.
- No new design language: same Atelier tokens, type scale, radii and single accent (see DESIGN.md).
- Anti-goal: breaking the 320px no-horizontal-scroll rule, line lengths above ~80ch for prose, or the accessibility floor.
- Anti-goal: old runtimes failing on workspaces that have no Command.

## L1 Library

- Nav entry, page heading, document title ("Library | Muster"), workspace search entry (keywords also match "standards", "catalog", "rules"), the list's accessible names ("Library", "Library filters", "Search library") say Library.
- Routes move to `#/library`, `#/library/new`, `#/library/items/<key>` and `#/library/items/<key>/versions/<n>`. Any `#/standards...` address is replaced (history replace, query kept) by the matching `#/library...` address, so old links and bookmarks work.
- "standards" stays as the domain word in prose ("approved standards", MCP tool names, CLI). Only the place is renamed.
- Docs that name the page or its routes (AGENTS.md, DESIGN.md, docs/) are updated.

## L2 Pagination

- `pageSize` becomes 10 for Library, Workflows and Changes (shared `shared/ui/paginate.ts`). Previous/Next, page links, the "Showing x–y of z" status and item neighbours keep working.

## L3 Stack view

Tech stack is already a Classification facet ("stacks") that any classifiable item can carry, and the item list API already filters by it (both backends).

- Library shows a **Stack** row above the results when Classification is enabled and at least one Tech stack label is registered: "All stacks" then one segment per registered label (with its StackIcon), in label order. It sits in the toolbar; the toolbar still fits in two rows at 1280 and wraps cleanly below.
- Choosing a stack sets the existing `stacks=<label>` filter (single choice from this row; the existing Classification filter still allows several) and keeps kind/status/search.
- With a stack chosen and no kind chosen, results are **grouped by kind** with a heading per group showing its count ("Rules · 6", "Skills · 2", "Templates · 1", "Commands · 1", "Workflows · 1"): Rules, Skills, Templates and Commands first, then the other kinds in the kind filter's order. Pagination counts rows across groups; a group continued from the previous page repeats its heading.
- The Rule editor: when a value in "Stacks" (`when.stacks`, which decides selection) matches a registered Tech stack label ignoring case and non-alphanumerics, and the Rule doesn't carry that label, show a one-line hint with an "Add label" action that adds the Tech stack label (Details tab classification). Labels still never affect selection.
- The preview seed registers Tech stack labels (TypeScript, React, NestJS, Python) and labels the seeded Rules, Skills, Templates, Commands and Workflows they fit, so the view is populated in the local preview.
- When Classification is disabled the row is absent and nothing else changes.

## L4 Skeletons

From the audit of 2026-12-15 (route → current state → shape):

- Bug: `Loading framed={false}` bars render 0px wide (shared/ui/feedback.tsx:15-22, style.css ~504, ~1806). Fix so each bar takes its line's width. Affects Classification, Connect MCP, Project usage rail.
- `#/members` (Members.tsx ~28) spinner → table header + 3 rows (email, role select, badge, action) like `ChangesTableSkeleton`.
- `#/preview` (BriefPreview.tsx ~44) spinner → form panel shape + results panel (title, tray, group heading, 6 two-line rows).
- `#/changes/new` (SubmitDrafts.tsx ~113) spinner → heading line, Select all row, 6 rows, submit bar.
- `#/workflows/new?duplicate=` (NewWorkflow.tsx ~94) spinner → name step: source line, Name and ID fields, button.
- `#/classification` → Group | Labels table, one row per facet with 2–4 pill shapes.
- `#/connect-mcp` admin and member → token rows (two lines + button/badge).
- Lazy route fallback (App.tsx ~67, "Loading workspace…") → render the current route's own page skeleton, so a first visit shows one loading state, not two.
- "Loading labels…" text in ClassificationControls (~35) and ClassificationFilter (~63) → field / checkbox-row skeletons; DownloadConfiguration (~67) dialog spinner → dialog-shaped skeleton; Workflows list providers cell "…" → badge skeletons.
- Skeletons keep the page's layout (same grid, columns, widths) so nothing shifts when data lands: CLS < 0.02 on each fixed route with a 2.5s API delay. Reduced motion: no shimmer.

## L5 Layout

Two-column layouts switch on at the `workspace` container ≥ 75rem (the width where the catalog already docks); 1280 stays one column; narrow screens unchanged. Findings measured at 1440×900 unless noted.

- **Preview a Brief:** rules use `repeat(auto-fill, minmax(min(100%, 22rem), 1fr))`; at ≥75rem the form is a sticky left column (22–24rem) beside the results.
- **Dashboard:** at ≥75rem two columns always: Waiting for your review | Recently decided (reviewers); Your changes | Your drafts (members). A reviewer's empty drafts strip spans both columns under the two panels; a member's stays in the right column, so nothing changes column when the drafts load (owner ruling, final review). Badges sit next to their row's text, not ~750px away.
- **Members:** Role, Access and Actions columns shrink to content (`width:1%; white-space:nowrap`), name/email takes the rest; at ≥75rem a 20rem side panel "What each role can do" (Member, Maintainer, Admin, one line each, from existing copy/permissions).
- **Classification:** always render the Group | Labels table (empty groups say "No labels yet"); at ≥75rem form left (22rem), table right.
- **Changes list:** date column shrinks to content; title takes the rest.
- **Change detail:** review column `clamp(20rem, 22vw, 26rem)`.
- **New workflow:** examples as a 2-up card grid at ≥64rem.
- **Rule/item editor:** at editor container ≥70rem, fields keep the 44rem reading limit and a right column holds the source preview as a sticky live block (the "Preview source" fold moves there).
- **Connect MCP:** at ≥75rem tokens left, setup right (24rem), Copy configuration under its steps.
- **Library list:** docked list column `clamp(18rem, 20vw, 24rem)`; the name column stops pushing badges ~400px away (badges follow the text or the column is capped at 48rem).
- **Submit drafts:** grid rows (title | kind · key | badge | Open draft) at ≥48rem so actions line up.
- Pages whose content is short still end where content ends; we don't stretch panels to fill height.

## L6 Workflow editor

- The canvas fills from its top to the bottom of the window minus `--space-6`, at every width ≥ 48rem; the page doesn't scroll in the editor. Minimum height 22rem (smaller windows scroll the page).
- The validation line ("No problems found" / problem count + Re-validate) moves into the editor toolbar, freeing the space below the canvas.
- A **Full screen** toolbar button (Maximize/Minimize icon, aria-pressed, label "Full screen"/"Exit full screen") and the `F` key (not while typing in a field) turn on an in-app full screen mode: the shell nav, top bar and page header hide; the toolbar and canvas fill the window (fixed, inset 0). `Esc` leaves it, unless a menu, dialog or step drawer is open, which `Esc` closes first. The step drawer, command menu, dialogs and toasts work in full screen. Entering or leaving re-fits the view. Not the browser Fullscreen API (my call: keeps dialogs and toasts working and needs no permission).
- Fit view and the minimap never cover steps: the opening fit leaves room for the minimap and the controls.

## L7 Command

A Command is approved text an agent runs by name, like `/review-pr` in Claude Code.

- Authored shape: `{ kind: "command", id: workspaceId, name (1–120), description (required), argument_hint?: text, body }` plus discovery classification. Key `command:<id>`.
- Files: `commands/<id>.md` with YAML front matter (name, description, argument_hint) then the body, parsed and written like Templates.
- Lint mirrors Template: name, description and body required, same body limits, plain-language messages ("Name the Command.", "Describe what the Command does.", "Write the Command's prompt.").
- Snapshot: Commands are compiled into snapshot items. A new format 6 (min_runtime 0.0.5) is used **only when a Command exists**, so existing snapshots, digests and sha256 pins are unchanged and older runtimes keep working on workspaces without Commands. Formats 2–5 refuse Commands.
- Native export: each Command becomes `.claude/commands/<id>.md` with front matter `description` and `argument-hint` (when set) and the body.
- Runtime: `std pull --id command:<id>` prints it; usage strings updated; `plugin.json` 0.0.5; `plugin/dist/std.mjs` rebuilt.
- Server: migration widening the kind CHECK (after `SkillTemplateKinds…`), guarded down(); worker: `0005_command_kind.sql` rebuilding the table like 0004. MCP list/get/export include Commands (they read `itemKinds`).
- Console: Command in kind names, icons (lucide `SquareSlash` or `Terminal`), Dashboard plurals, New draft ("A prompt an agent runs by name, like /review-pr."), kind filter (main tray after Templates if the toolbar still fits two rows at 1280, else More kinds), item record, examples, editor fields (Name, Description, Argument hint with "e.g. [pr-number]", Prompt body).
- Seed: one approved sample Command (`command:review-pr`) in the preview fixture.
- Docs: glossary entry **Command**; architecture, portable-agent-workflow (not staged in bundles yet), AGENTS.md invariants unchanged.
- Risks handled: name collision in `.claude/commands` is impossible within one workspace (ids unique); command bodies are text delivered to the agent, never executed by Muster.

## Acceptance

- `pnpm typecheck`, `pnpm test`, Postgres suite, web browser suite green; `plugin/dist` matches `pnpm build`.
- Browser cases cover: `#/standards` redirect; 10-row pages; stack row filter + grouped headings; Rule editor label hint; each new skeleton (with a delayed API) and no 0px bars; editor canvas reaches the window bottom; full screen on/off by button, F and Esc (Esc closing the drawer first); Command create/edit/submit; layout cases at 1440 for Dashboard two columns and Preview grid; no horizontal scroll at 320px on changed pages.
- Screenshots at 1280, 1440, 1920 (dark) and 390 checked by the controller before merge.

## Left to the builder

Exact grid tracks within the stated rules, skeleton row counts, icon choice between the two named, test names.
