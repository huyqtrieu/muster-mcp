# UI principles design (eight principles, refine of Atelier)

Date 2026-12-15. Branch `ux/ui-principles`. Follows the UI polish round (`2026-12-15-ui-polish-design.md`, "polish" below) and proposes nothing it already shipped.

Evidence: the seeded Nest preview (port 8790) as member, maintainer and admin at 390 and 1280, light and dark; a 2.5s API-latency run with layout-shift measurement; 2x element crops; a census of numerals without `tabular-nums`. Screenshots are in the session scratchpad under `principles/` (`maint-1280/`, `admin-1280/`, `admin-390/`, `member-1280/`, `loading/`, `crops/`, `drawer.png`); they are not kept in the repository. Line numbers are from `main` at 3b35e6c.

## Intent

Muster’s console already has a disciplined system: one plum action color, tint by meaning, a 4px grid, shared EmptyState, list skeletons and stale-while-loading search. This round tests every screen against eight principles (visual hierarchy, proximity, optical alignment, tabular numbers, skeleton loaders, empty states, optimistic UI, progressive disclosure) and fixes only what a person actually experiences: a primary button that changes identity after load, a page that jumps from a 112px spinner to 1,100px of content, a badge that disappears into its own cell, a counter that jiggles while you type, an Instructions field buried under eight wiring controls. Where a principle is already met, this spec says so and changes nothing.

## Scope and non-goals

- **Refine inside Atelier.** Existing tokens (`--space-*`, `--radius-*`, `--text-*`, `--motion-*`, color roles) and components (`Skeleton`, `EmptyState`, `Loader`, `Badge`, `StateStrip`, `SmoothTabs`, `HoldButton`, toasts). No new token, color, radius, type size or weight.
- **No screen redraw.** Every screen keeps its skeleton; changes are order, spacing, state and loading behaviour.
- **Domain invariants hold.** Approval is the only thing that moves approved; nothing fakes an approval, a submit for review or a server-validated save (see the pessimistic table under Optimistic UI). MCP is untouched.
- **Not in scope.** Polish items still open (owner decisions O3, O4), server changes, the workflow canvas layout.

## Where each principle stands

| Principle | Already met (no change) | Fixes |
|---|---|---|
| 1 Visual hierarchy | One primary per settled view; review lead value at 20px; reviewers land on the Open tab; one glow. | 5 |
| 2 Proximity | Label above field, hint below; Change review facts; compact row meta; diff legend once. | 6 |
| 3 Optical alignment | Back-link icon on the panel edge (polish I6); nav icons in fixed squares; catalog icon tiles; tab change dot; detail heading icon against a two-line title. | 2 |
| 4 Tabular numbers | List dates, nav count, Changes tab counts, Dashboard values, "71 standards", workflow steps and dates, zoom level, "3 selected". | 5 |
| 5 Skeleton loader | Standards and Workflows list skeletons; search keeps results at 60%; Changes keeps the previous page while the next loads; Dashboard summary values. | 6 |
| 6 Empty state | Shared `EmptyState` on Changes (per tab), Dashboard panels, tokens, Classification, Standards search. | 3 |
| 7 Optimistic UI | Workflow step edits (local reducer with undo), all list filters, editor tabs, theme, sidebar fold. | 3 |
| 8 Progressive disclosure | Editor tabs, Project tabs, "More kinds", "Add filter", JSON and source folds, "Not selected (n)", Rules \| Brief, the editor toolbar’s More menu. | 3 |

Total: 33 fixes.

## 1. Visual hierarchy (H): decide what people see first

| Id | Screen | Problem (evidence) | Fix | Test |
|---|---|---|---|---|
| H1 | Dashboard | Three heading actions. "Browse standards" (outline) repeats the Standards nav link and the summary’s "View all standards"; at 390 the row wraps and "New draft" drops to a second line, 46px above the first panel (`admin-390/dashboard.png`; `Dashboard.tsx:86-96`). | Remove "Browse standards". Reviewers with a queue: primary "Review 6 changes", outline "New draft". Everyone else: primary "New draft" only. | Dashboard case: no link named "Browse standards"; at 390 all heading actions share one top (±1px). |
| H2 | Dashboard | The primary changes identity after load: "New draft" is the plum button while `/changes` loads, then turns outline when "Review 6 changes" appears (`loading/dashboard-loading.png` vs `maint-1280/dashboard.png`; `Dashboard.tsx:84, :90-95`). For up to the request’s latency the eye lands on the wrong action. | Maintainers and admins: until `/changes` settles, the primary slot is one `Skeleton` button (inline-size 10rem, block-size `var(--control-height)`, radius `var(--radius-control)`), and "New draft" renders outline. Members render "New draft" primary at once (their primary never changes). | Fixture holds `/api/changes`: as maintainer the heading has no primary button and one skeleton; release: exactly one primary, "Review N changes" when N > 0, otherwise "New draft". |
| H3 | Changes list | On Open, Approved and Rejected every row repeats the tab’s own status: six amber "Open" pills (`admin-1280/changes.png`, `admin-390/changes.png`; `Changes.tsx:83, :95`). | Status column (header and cell) only on All and Yours. On a single-status tab the Change column takes the space. | On Open: no columnheader "Status" and no badge in rows; on All: columnheader "Status" and one badge per row. |
| H4 | Connect MCP (admin) | The disabled "Generate token" stretches over the whole third column (312px at 1280), the largest block in the form and one that can’t be pressed yet (`admin-1280/mcp.png`; `style.css:1242`, `AdminMcpTokens.tsx:202`). | `.token-form > [data-slot="button"] { justify-self: start; }`: the button takes its label width plus 2 × 16px. | At 1280 the button is narrower than 12rem and its left edge equals the third column’s start. |
| H5 | Classification, Submit drafts, Workflows, Preview | Page intro lines come in two sizes: Classification’s `.page-note` is 12px meta although it states the page’s key rule ("They never change which Rules a Brief selects"), while the other three use 14px `p.muted` (`style.css:524`; `ClassificationAdmin.tsx:41`, `SubmitDrafts.tsx:112`, `WorkflowList.tsx:181`, `BriefPreview.tsx:24`). | One intro style: `.page-note { font-size: var(--text-body); color: var(--muted); max-inline-size: 60ch; margin-block-start: calc(-1 * var(--space-2)); }` (8px under the h1, the page’s 16px gap below), used on all four. | All four intros compute 14px, and the h1-to-intro gap is 8px ±1. |

## 2. Proximity (P): related things sit closer together

| Id | Screen | Problem (evidence) | Fix | Test |
|---|---|---|---|---|
| P1 | Dashboard | The empty "Your drafts" strip reads "Your drafts · Submit drafts › · You have no unsubmitted drafts.": a link to act on drafts sits between the heading and the sentence saying there are none. At 390 the sentence wraps to its own line with 0 inline padding, flush against the card edge (`crops/drafts-strip.png`, `admin-390/dashboard.png`; `Dashboard.tsx:184`, `style.css:1323-1325`). | Empty: no "Submit drafts" link. The strip is heading then sentence, column-gap `var(--space-3)`; padding-inline `var(--panel-padding)` moves to the strip itself so a wrapped sentence keeps the panel’s inner rail. | Member with no drafts at 390: the region has no link "Submit drafts"; the sentence’s left edge equals the heading’s (±1px). |
| P2 | Item detail (state strip) | "Open the Change" and "Preview where this applies" sit 8px apart in the same weight and read as one phrase (`crops/strip.png`; `style.css:539`). | `.state-actions { column-gap: var(--space-5); row-gap: var(--space-2); }` | The two links are at least 20px apart. |
| P3 | Item detail | "Version history (2)" floats between the strip and the editor, 30px under one and 36px over the other, so it belongs to neither, though it swaps the editor’s content for the history (`maint-1280/rule.png`; `version-state.tsx:65-66`, `style.css:541`). | Move the switch into the workspace it controls: the end of the editor’s tab row (outside the tray, right-aligned, `detail-link` style, same label and `aria-expanded`); for read-only viewers, the top right of the read-only panel. The strip ends with its two cells. Update DESIGN.md "State strip and version state". | The button "Version history (2)" is inside the Rule editor form, on the JSON tab’s row (top difference ≤ 4px); activating it still shows the history. |
| P4 | Connect MCP | "Copy configuration" confirms with "Configuration copied." under the three steps, about 110px below the button (`member-1280/mcp.png`; `ConnectMcp.tsx:50, :57`). | The button confirms in place: the Copy icon turns into Check and the label reads "Copied" for 2s, with a fixed min-inline-size so the button keeps its width. The `role="status"` text stays for assistive tech (sr-only). A clipboard failure stays visible, directly under the button. | After a click the button reads "Copied" and keeps its width; the status region says "Configuration copied." |
| P5 | Item detail | A save is confirmed three times in three places: a "Draft v3 saved." notice at the top of the editor column, the Save status pill beside Save draft, and a toast. The notice is the one far from the action, and it pushes the editor down 52px after every save (`Item.tsx:115`; `DraftEditor.tsx:278`). | Remove the notice. The pill ("Saved", then "Saved just now") and the toast carry it. "Save warnings" (`Item.tsx:116`) move into the form, directly above the "Draft actions" row. | After a save no "Draft v3 saved." text outside the toast; the pill reads "Saved"; the "Save warnings" region precedes the "Draft actions" group. |
| P6 | Workflows list | "+2" wraps alone under the provider chips ("Research first" is 92px against 66px for the others), so the count reads as a value of its own (`admin-1280/workflows.png`; `workflows.css:31`). Polish W2 meant one line. | `.workflow-providers { flex-wrap: nowrap; }`; chips `min-inline-size: 0` with ellipsis; `.workflow-providers-more { flex: none; }` so the count stays beside the last chip. Full list stays in the title and accessible name. | At 1280 every row is one height, at most 68px (68px in the fixture), and "+2" shares the chips’ top. |

## 3. Optical alignment (O): center by eye, not by bounding box

| Id | Screen | Problem (evidence) | Fix | Test |
|---|---|---|---|---|
| O1 | Item detail, version page | The approved badge sits on its own color: the success badge fill and the approved cell are both `--success-surface`, so the pill vanishes and "Approved v1" looks indented 8px from "Reaching agents today" and the line under it, while the plum cell’s "Draft v2" pill shows and lines up (`crops/strip.png`; `style.css:534`, `version-state.tsx:44`). | In `.state-cell`, badges take `background: var(--surface); border-color: var(--success-border)` (approved) so the pill reads and its edge sits on the content edge. Text contrast: success on surface 6.54 light, 9.05 dark. | The badge’s left edge equals the h3’s (±1px) and its computed background differs from the cell’s. Dark theme screenshot. |
| O2 | Dashboard summary | The three reports’ rows don’t line up: the links sit at 247, 253 and 268px and the values on three baselines, because the lead value is 20px and the sage report’s detail wraps (`crops/summary.png`; `style.css:1275-1288`). One panel reads ragged. | From 44rem: `.dashboard-summary { grid-template-rows: auto auto 1fr auto; }`, `.summary-item { grid-row: span 4; grid-template-rows: subgrid; }`, value row aligned on `last baseline`, link in the last row. Labels, values and links share lines; the detail row takes the slack. Below 44rem unchanged. | At 1280 the three links’ tops are equal (±1px), and so are the three labels’. |

Nothing else is proposed: the remaining edges measured within 1px of their rail, and icon squares, chevrons and keycaps already sit centred by eye.

## 4. Tabular numbers (T): digits that don’t jiggle

| Id | Screen | Problem (evidence) | Fix | Test |
|---|---|---|---|---|
| T1 | Every editor (Rule, Project, step drawer) | Character counters ("37 / 200 characters") change on every keystroke in proportional digits, so the line twitches while you type; the class is only set when the count is over (`fields.tsx:36`; census on rule and editor pages). | The count hint always carries `.field-count` (`data-over` marks the over state); `.field-count { font-variant-numeric: tabular-nums; }`. | Type 11 then 18 characters: the counter’s width is equal. |
| T2 | Item editor, workflow editor | The Save status ages every 15s ("Saved 3 min ago" → "Saved 12 min ago") in proportional digits inside a layout-animated pill (`save-status.tsx:59-63, :98`). | `.save-status { font-variant-numeric: tabular-nums; }` | Computed style includes `tabular-nums`. |
| T3 | Standards, Changes, Workflows | Pagination range ("1–25 of 71") and page buttons are proportional; paging from 1–25 to 26–50 shifts the controls (`style.css:971-976`; census). | `.pagination { font-variant-numeric: tabular-nums; }` | Computed style on range and controls. |
| T4 | Standards, Workflows, item strip, tokens | Badges carry versions in aligned columns ("Approved v1", "Draft v12 · in review", "Expires Mar 15, 2027") in proportional digits (`primitives.tsx:118`; census on standards, workflows, rule). | Add `tabular-nums` to the `badgeVariants` base; `.state-history` too ("Version history (2)"). | Computed style on a badge in each list. Approved column (7rem) still fits "Approved v12". |
| T5 | Preview | "34 Rules for demo-coder in demo-api, any file", "Must (14)", "Should (20)" and "Not selected (n)" change as Role, Project and file change (`BriefPreview.tsx:173, :190, :206`; census). | `#preview-selected, .preview-group-heading, .source-disclosure summary { font-variant-numeric: tabular-nums; }` | Computed style on all three. |

## 5. Skeleton loader (S): show the shape while it loads

Measured with every API call delayed 2.5s (session excepted). Cumulative layout shift: Dashboard 0.23, Workflows 0.05, Changes 0.02, Item 0.01.

| Id | Screen | Problem (evidence) | Fix | Test |
|---|---|---|---|---|
| S1 | Item, Change, workflow editor, version page | Each shows a 112px centred loader card, then a 900–1,100px page appears in one jump (`loading/rule-loading.png`, `change-loading.png`, `editor-loading.png`; `Item.tsx:43, :167`, `Changes.tsx:113`, `WorkflowEditor.tsx:64`). | One module `shared/ui/skeletons.tsx` built from `Skeleton` and `.skeleton-line`, laid out with the screens’ own classes (`.detail-heading`, `.item-layout`, `.change-layout`): Item = icon tile 2.25rem, title line 60% at `--text-title`, key line 12rem, two strip cells (radius `--radius-soft`, min-block-size 9rem, `--surface-2`, no tint), editor panel with a tray 20rem × 2.75rem and three field blocks. Change = heading, diff panel (min 20rem) beside the review panel (min 18rem). Workflow = heading, toolbar row 3rem, canvas well at `--workflow-canvas-height` on `--canvas-well`. All `aria-hidden`, plus a sr-only `role="status"` "Loading item…". Content replaces it with the existing `motion-route` fade. | Hold the item request: `[data-skeleton="item"]` is at least 400px tall and the status reads "Loading item…"; after release the editor tablist’s top is within 24px of the skeleton tray’s. |
| S2 | Dashboard | The whole body waits on `/changes` (`Dashboard.tsx:97`), though the catalog request is independent and the summary already has skeleton values; when it lands, panels push each other (CLS 0.23). | Render `.dashboard-body` at once. While `/changes` loads: the Review queue value shows its skeleton line, "Waiting for your review" and "Recently decided" (or "Your changes") show three skeleton rows at the 3.5rem record height. | With the 2.5s delay, CLS under 0.1; the summary’s sage report is visible before `/changes` returns. |
| S3 | Changes list | The status tray renders only with data (`Changes.tsx:59`), so it pops in and pushes the table down; meanwhile a centred loader card (`:69`). | Render the tray at once (labels are known) with each count as a 1.25rem × 0.75rem `Skeleton`. Table skeleton: header row plus 6 rows at 52px (title line 16rem / 12rem alternating, badge 4.5rem, email 9rem, date 3rem). | Hold `/api/changes`: the radiogroup "Filter changes by status" exists with 5 options; on release its top doesn’t move. |
| S4 | Connect MCP, Classification, Project usage | `Loading` always draws `.panel` (`feedback.tsx:9-11`), so inside a panel it is a card in a card with the Raised shadow (`loading/mcp-loading.png`; `ConnectMcp.tsx:19`, `AdminMcpTokens.tsx:250`, `ClassificationAdmin.tsx:56`, `ProjectUsage.tsx:14`). Breaks One Lift Per Layer. | `Loading` gets `framed` (default true) like `EmptyState`. Inside panels: `framed={false}` with two skeleton `.record` rows (name 8rem, meta 14rem) instead of rings. | No `.panel` inside `.panel` while loading on these screens. |
| S5 | Classification, Connect MCP (admin) | After adding a label, issuing or revoking a token, `reload()` swaps the whole list for the loader and back (`ClassificationAdmin.tsx:31`, `AdminMcpTokens.tsx:150, :176`). | Use `useResource`’s `stale` (`use-resource.ts:24-25`): once data has been shown, keep the previous list in place with `aria-busy="true"` until the new one lands; never fall back to `Loading`. | Hold the reload: the list stays rendered with `aria-busy`, no "Loading labels…" status appears. |
| S6 | Every full page load | "Loading your session…" sits in a lone card centred on bare ground, then the whole shell appears around the page (`loading/` first run; `App.tsx:70`). | After 200ms, show the shell frame: the sidebar card (13rem, Raised) with the brand and five 7rem skeleton link lines at 38px, and the top bar with the search pill’s shape; the content area stays empty; sr-only status "Loading your session…". Below 64rem, the top bar only. | Hold `/api/me` 1s: a sidebar-shaped region and the status exist; after release the sidebar’s box doesn’t move. |

## 6. Empty state (E): what a screen says before there’s data

| Id | Screen | Problem (evidence) | Fix | Test |
|---|---|---|---|---|
| E1 | Standards (first run) | An empty catalog says "No standards items yet." with no context and no action (`Standards.tsx:284`). | `EmptyState` title "No standards yet.", description "A standard reaches agents once someone drafts it and a maintainer or admin approves it.", action primary "New draft" (Plus icon, `links.newDraft`). | Empty catalog fixture: that title, description and one link "New draft". |
| E2 | Workflows | The one list that skips `EmptyState`: a hand-rolled dashed `.empty panel` with an icon tile and a plain sentence (`WorkflowList.tsx:227-235`, `style.css:501`). | `EmptyState`. First run: "No workflows yet." / "Start from an example, such as plan, implement and review." / primary "New workflow". Filtered: "No workflows match these filters." / outline "Clear filters", and the toolbar’s Clear steps aside (Standards rule). No icon tile. | Both variants: the title, one action, no `.catalog-icon` inside the empty state. |
| E3 | Submit drafts | Title without a period, unlike every other empty title, and an action that doesn’t fill the list: "Go to Standards" (`SubmitDrafts.tsx:114-116`). | Title "No drafts ready to submit."; description unchanged; action primary "New draft". Add to the `EmptyState` doc comment: titles are sentences ending in a period. | Title text and the link "New draft". |

## 7. Optimistic UI (U): update instantly, sync in the background

Rule for this console: an optimistic control shows its new value at once with a quiet pending mark; success is announced only when the server confirms; a failure restores the previous value and reports the error in place (the toast leaves quietly, as today). Only for changes that publish nothing and cut nobody’s access.

| Id | Screen | Problem (evidence) | Fix | Test |
|---|---|---|---|---|
| U1 | Members | Changing a role takes a second click on "Save permissions", a grey disabled button that sits in every row at rest, and the row locks during the request (`admin-1280/members.png`; `Members.tsx:95-96, :136`). | Choosing a role sends `PATCH {role, disabled: committed.disabled}` at once. The select shows the new role immediately and a muted "Saving…" (12px) sits beside it; success clears it and the toast reads "Role changed" with the member’s email; failure puts the previous role back and shows the `Failure` under the select. A second choice during a request waits for the first. "Save permissions" is removed (disabling access moves to D2). | Hold the PATCH and choose Maintainer: the select reads Maintainer and "Saving…" shows; reply 500: the select reads Member and the row has an alert. |
| U2 | Classification | Adding a label shows "Adding…", then the table collapses into the loader and returns (`ClassificationAdmin.tsx:22-37, :56`). | On submit, the chip appears at once in its group, pending (`opacity: .6`, sr-only " (adding)"), the field clears and keeps focus for the next label. Success: the chip settles and "Label added." is announced. Failure: the chip is removed, the field gets its text back and the error shows under the form. Labels never affect Rule selection, so a pending chip misleads no one outside this screen. | Hold the POST: the chip is in the table with " (adding)" and the field is empty and focused; reply 409: chip gone, field holds the text, alert shown. |
| U3 | Shell, Change review | After "Confirm approval" the nav count still says 6, and stays 6 through "Next open change", because it refetches only when the route’s view changes (`WorkspaceShell.tsx:118-128`). Not optimistic: the update follows the server’s answer. | A small review-count context exposes `refresh()`; `ChangeWorkspace` calls it when the reviewed Change comes back (`Changes.tsx:181`). | Approve in the fixture: the nav chip reads 5 without navigating. |

**Stays pessimistic, and why**

| Action | Why it waits for the server | What the person sees meanwhile (today’s behaviour, kept) |
|---|---|---|
| Approve or reject a Change | Approval is the only thing that moves approved, and MCP serves approved versions; a premature "approved" would claim a state agents may not get. | "Recording…" in the dialog, promise toast, then the outcome note. |
| Submit for review (one draft or several) | The server checks etags, authorship and open Changes; faking "in review" would hide a 412 or a conflict. | "Submitting…", promise toast. |
| Save draft (item editor, workflow editor) | Server validation and `If-Match`; a stale draft returns 412 with "This draft changed since you opened it." | Save status "Saving", then "Saved". |
| Issue an MCP token | The secret exists only in the server’s response. | "Issuing MCP token…". |
| Revoke an MCP token | Cuts MCP clients off; the token must stay listed until the server confirms (S5 removes the flash). | Hold to confirm, promise toast. |
| Disable a member’s access | Signs the person out and stops their tokens. | Hold to confirm, then the row updates. |
| Sign in, end demo session | Session state is the server’s. | Loader. |

## 8. Progressive disclosure (D): basics first, advanced later

| Id | Screen | Problem (evidence) | Fix | Test |
|---|---|---|---|---|
| D1 | Workflow editor, step drawer | 13 controls in one scroll; at 1280 only Label to Agent Profile are visible, and Instructions, what the agent is actually told, is 11th, below Assets, Skills, Templates, Inputs, Output and Produces (`drawer.png`; `Inspector.tsx:281-342`). | Basics in order: Label, ID, Type, provider / model / effort (`AgentChoice`), Instructions, Agent Profile. Then two folds in the `SourceDisclosure` style: "Skills, Templates and assets" and "Inputs and outputs" (Inputs, Output, Produces, Independent of). Each trigger shows what is set in muted text ("2 Skills · 1 Template", "plan → patch"), so nothing is hidden silently. A validation finding that targets a field inside a fold opens it and focuses the field. | Open a step at 1280 × 900: "Instructions" is visible without scrolling (accepted: its label and the top of its box show; Model and Effort already share a row, so the rest of the box is below the fold); the "Inputs" group is hidden until "Inputs and outputs" is expanded; choosing a finding on Produces expands the fold and focuses Produces. |
| D2 | Members | "Disable access" is a checkbox in every editable row at rest, as prominent as the role (`Members.tsx:97-100, :113`). | At rest a row shows the role select (U1) and a ghost button "Disable access…" in `--danger` text. Choosing it reveals the existing warning and "Hold to disable access" in place, plus "Cancel"; focus moves to the hold button. A disabled member’s row shows outline "Restore access" (one click, pessimistic). The narrow layout keeps "Edit permissions" as its disclosure. | At rest no checkbox "Disable access"; activating "Disable access…" shows the warning and the hold button, focused. |
| D3 | Workflows | The Providers filter is always open beside Status: 10 segments over two trays for 5 workflows, wrapping onto several rows at 390 (`admin-1280/workflows.png`; `WorkflowList.tsx:209-219`). | Status stays (basic). Providers moves behind "Add filter", the same button and popover as on Standards, as a live checkbox list; each chosen provider shows as a removable outline chip after the Status tray ("Claude Code", button "Remove Claude Code filter"). Any-match logic unchanged (polish O5). | At rest no "Claude Code" checkbox; "Add filter" then "Claude Code" filters the list and adds the chip; removing the chip clears it. |

## Task grouping

Ordered so shared components land first; each task is one PR with its browser cases and DESIGN.md updates.

1. **Shared primitives and tokens**: T1, T2, T3, T4, S4, O1, P2, H5. Files: `style.css`, `shared/ui/primitives.tsx` (Badge), `shared/ui/fields.tsx`, `shared/ui/kokonut/save-status.tsx`, `shared/ui/feedback.tsx` (`Loading framed`), `shared/standards/version-state.tsx`; DESIGN.md Badges, Empty states and loading.
2. **Skeletons**: S1, S3, S6. New `shared/ui/skeletons.tsx`; `Item.tsx`, `Changes.tsx` (list and detail), `WorkflowEditor.tsx`, `App.tsx`; a fixture helper that holds one API route until released.
3. **Dashboard, Changes and the review loop**: H1, H2, S2, P1, O2, H3, U3. Files: `Dashboard.tsx`, `Changes.tsx`, `WorkspaceShell.tsx` (review-count context), dashboard and table rules in `style.css`.
4. **Item detail, Preview and empty lists**: P3, P5, T5, E1, E2, E3, P6. Files: `Item.tsx`, `DraftEditor.tsx`, `version-state.tsx`, `BriefPreview.tsx`, `Standards.tsx`, `WorkflowList.tsx`, `SubmitDrafts.tsx`, `workflows.css`; DESIGN.md State strip.
5. **Administration and the workflow drawer**: U1, D2, U2, S5, H4, P4, D1, D3. Files: `Members.tsx`, `ClassificationAdmin.tsx`, `AdminMcpTokens.tsx`, `ConnectMcp.tsx`, `Inspector.tsx`, `WorkflowList.tsx` (filters), `ClassificationFilter.tsx` (shared popover).

## Risks

- **One-step role changes.** U1 makes a promotion to Maintainer (who can approve) take effect on one select change. The server stays the authority and the toast names the member and role; changing back is one more choice. If the owner wants a confirmation for promotions, keep an explicit "Save role" button and still update the select optimistically.
- **Skeletons that don’t match** create their own shift. Build them from the screens’ layout classes and re-measure CLS with the 2.5s delay (target under 0.1 on every route).
- **Session shell for signed-out visitors** (S6) would flash a shell before the sign-in card; the 200ms delay hides it on a fast `/me`, and on a slow one the shift is the price.
- **Moving the version history switch** (P3) changes DESIGN.md and the item browser cases that find it in the strip.
- **Removing the saved notice** (P5) removes one `role="status"` announcement; the Save status pill already announces "Saved" politely. Verify with the save case and a screen reader pass.
- **Hiding the Status column** (H3) changes the column count per tab; the 42rem fold and cases that expect the "Status" header on Open need updates.
- **Subgrid** (O2) needs Chrome 117, Safari 16, Firefox 71; older engines keep today’s layout.
- **Drawer folds** (D1): a validation finding must open the fold holding its field, or selecting it lands on a hidden control. Covered by its test.
- **Providers behind Add filter** (D3) hides an active filter unless its chip shows; the chip is required, not optional.
- **Tabular figures** widen Figtree’s narrow digits by 1–2px; check the 7rem Approved and 9.5rem Draft columns with "Approved v12" and "Draft v12 · in review".
- **Copy changes** ("Copied", "Role changed", empty-state titles) break browser cases that assert accessible names; budget the updates inside each task.

## Owner-delegated decisions (agent, 2026-12-15)

- U1: a role change is a permission change, so it stays explicit: the role select changes nothing until "Save role" (or the existing save control) is pressed, and the row shows the new role only after the server confirms. No optimistic promotion to Maintainer or Admin. Classification label edits (U2) and the nav review count after a confirmed decision stay as specified.

