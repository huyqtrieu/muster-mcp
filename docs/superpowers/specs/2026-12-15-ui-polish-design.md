# UI polish design (unslop review, refine of Atelier)

Date 2026-12-15. Baseline unslop score 38/100 (.unslop/before.json). Jury decisions: .unslop/proposal/jury.md. Owner page: .unslop/proposal/index.html. Backlog: .unslop/review.md.

**Scope.** Refine inside the Atelier world the owner chose: sage ground, fig plum accent, floating sidebar card, sliding current marker, tint by meaning, 22/12 geometry, Bricolage / Figtree / Fragment Mono, sentence-case plain copy. Values change; the layout skeleton of every screen stays. No reviewer showed a usability failure that needs a screen redrawn, so nothing here redraws one. The two proposals that would (workflow snake layout, side-by-side approved text) go to the owner (O4, O3). Surface mode: Operate, one signature: the pair "Reaching agents today" (approved, sage) / "Proposed" (draft, plum), drawn the same way on every screen (jury.md section 2).

**Order.** System first (Phase 1), then the shared components (Phase 2), then screens (Phase 3, four PRs), then flow changes (Phase 4). Each phase is PR-sized. The Members overlap at 390 (S9) is the one broken layout and may ship on its own before Phase 1.

**Status column.** "measured" = seen in the code, the render or a measured value by a reviewer or the jury; "unverified" = depends on server behaviour or a flow not exercised in the review.

**Fix count.** Phase 1: 10 · Phase 2: 8 · Phase 3: 35 (3a 4, 3b 11, 3c 9, 3d 11) · Phase 4: 8 · total 61. Owner decides: 8 (O1-O8).

## System values after Phase 1 (spec card)

```text
SPACING                                  TYPE
[ ] Gap      16 between dashboard blocks; 24 between groups; 32 between form groups
[ ] Gutter   12 between rows and diff columns
[ ] Padding  var(--panel-padding) 12-20; badges and chips 8 per side
[ ] Rails    one content rail; panel padding is the inner rail
[ ] Radius   22 panel / 16 soft (menus, trays, notices, strip cells, nodes) / 12 control, diff box / 8 chip, keycap / pill
[ ] Font     Figtree UI, Bricolage h1 + dialog + wordmark, Fragment Mono IDs
[ ] Sizes    12 meta, badge, mono / 14 body, label, table / 16 section, reading / 20 hero, dialog, wordmark / title clamp 24-30
[ ] Weights  400, 600; 650 Bricolage only
[ ] Heads    16/600 sentence case ink (h2); group labels 14/600 muted; no icon on headings
[ ] Numbers  tabular; review count 20/600; number and noun joined by a no-break space

COLOR                                    SIGNATURE (#47)
[ ] Canvas   #e8ece6 / dark #111512       [ ] "Reaching agents today" (sage) beside "Proposed" (plum),
[ ] Accent   #7b2e66 / dark #e4a3d0:          same words, order and colors on Dashboard, lists,
             primary, current marker,         item strip, version page, editor header, diffs
             focus, prose links           [ ] Badge color = review state; tint = side
[ ] Links    view-all: ink 600 + chevron, plum on hover/focus
[ ] Tint     sage = approved content; plum = proposed content; never on rows, success or empty states
[ ] Shadows  raised, control, float, overlay; plum glow on the primary only (O2)
[ ] Contrast white on plum 8.66; dark 8.78; muted on surface 6.47 / 7.04; accent on accent-tint 7.25 / 7.11

CHROME                                   STATES
[ ] Top bar  tools only, no crumb text, 60   [ ] Empty  no dash, no tint, one named action
[ ] Primary  one per view, names its result  [ ] Long   120-char ID and 160-char summary wrap at 390
[ ] Sidebar  13rem card, 38 links, rail 60   [ ] Dark   badges, tints, strip, diff, minimap measured

WEB
[ ] Widths   390 / 768 / 1280, no horizontal scroll
[ ] Icons    lucide 16 in a fixed slot; none repeating a label
[ ] Focus    2px ring offset 2; rows ::after ring; summary ring radius 12
[ ] Motion   color: cubic-bezier(.2,0,0,1) 140ms; spring for translate only; reduced-motion kept
[ ] Surfaces color-scheme set; ::selection accent-tint + ink
```

## Phase 1: System (tokens, type, weights, radii, elevation, motion, focus, tables, copy characters)

| Id | Checklist | Screen | Problem | Rule / recommendation | Effort | Evidence | Status |
|---|---|---|---|---|---|---|---|
| S1 | #2 | All (tokens) | 9 distinct sizes (11, 12.5, 13.5, 14, 15, 16, 19, 22, 30); 11px badges ×57 on Standards; 13.5 vs 14 is a 3.7% step. | --text-small and --text-meta .75rem (12); --text-label and --text-body .875rem (14, label differs by weight 600); --text-section and --text-reading 1rem (16); new --text-hero, --text-dialog-title and the wordmark 1.25rem (20); --text-title stays clamp(1.5rem, 2.4vw, 1.875rem); mono 12. Update DESIGN.md Typography (O1). | M | .unslop/audit/dashboard/report.md (census); style.css:99-105, :270 | measured |
| S2 | #2 | All (tokens) | 5 weights (400/500/600/650/700); 700 ×7 in the editor; nav links 500. | --weight-heading 700 → 600; wordmark 700 → 650; nav links 500 → 400 (current item 600); replace literal font-weight 500/700 (style.css ×7, editor.css ×1) and font-medium/font-bold with the tokens. | S | .unslop/audit/editor/report.md; style.css:270, :294 | measured |
| S3 | #5, 9 | All (tokens) | 8 distinct radii (4/9/11/12/16/18/22/999 + 3, 50%); 11 vs 12 and 16 vs 18 chosen per component. | 22 panels and sidebar (--radius); 16 menus, trays, notices, strip cells, workflow nodes (--radius-soft; delete --radius-node); 12 controls and diff boxes (--radius-control; delete --radius-option); 8 keycaps and chips (replaces 9/4/3); edge-label pill 999. Update AGENTS.md "Two radii (12px panels, 8px controls)" to "22 panels, 16 soft, 12 controls, 8 chips, pill". | S | .unslop/audit/rule/report.md, .unslop/audit/editor/report.md; style.css:126-130 | measured |
| S4 | #5, 32 | All (tokens) | 6 shadows plus two plum glows; option and control are one soft layer apart. | Merge --elevation-option into --elevation-control (both none in dark). Keep raised, control, float, overlay and --shadow-primary. Remove --shadow-current from .workspace-link-marker if O2 is (a); the plum fill stays. | S | .unslop/audit/dashboard/report.md ("colored glow: span.workspace-link-marker") | measured |
| S5 | #3, 19 | All (tokens) | Two plums 8% apart (#7b2e66, #72295e); 6 raw rgb() colors in components. | --accent-ink: var(--accent) in both themes (accent on accent-tint 7.25 light / 7.11 dark), delete after one release; dark --focus → var(--accent) (8.15 on surface). style.css:311-312 count chip → color-mix(in srgb, var(--on-accent) 22%, transparent); :1241-1244 drafts row hover → var(--row-hover) mixed into the tint. Delete unused --tracking-label. | S | slop-scan #3 (style.css:311, 312, 1241-1244) | measured |
| S6 | #63, 67 | All (tokens) | --motion-ease cubic-bezier(.34, 1.36, .64, 1) overshoots 36% and drives every color transition at 260ms. | Add --motion-ease-out cubic-bezier(.2, 0, 0, 1) at --motion-fast (140ms) for background, color, border and shadow on buttons, nav links, rows, inputs (style.css:249-250, primitives buttonVariants). Keep --motion-ease for translate and layoutId only. Reduced-motion blocks stay. | S | style.css:146, :249-250, :295 | measured |
| S7 | #1 | All (tokens) | Off-scale 10 (badge px-2.5), 21 (brand), 14 (search), 6 (count chip), 3px literals. | Badge and count-chip side padding 8 (--space-2); brand and search padding 12/16; style.css:692 padding 3px → 4, :1665 gap 6px → 8. Name --link-inset (derived from control height) in DESIGN.md so it stops reading as noise. | S | slop-scan #1 (style.css:692, 1665, 1666) | measured |
| S8 | #53, 62 | All (tokens) | ::selection is the browser default; the summary-link ring is a square box inside a 22px panel; a focused workflow edge only changes color. | ::selection { background: var(--accent-tint); color: var(--ink) } in both themes; .summary-link::after border-radius var(--radius-control), inset 2px; .react-flow__edge:focus-visible .react-flow__edge-path stroke-width 2.5. Do not add outlines to rows (artifact). | S | shell focus-summary.png (scratchpad); workflows fix 13 | measured |
| S9 | #57, 8 | Members (shared table rule) | Stacked Members rows overlap and clip at 390: .data-table tbody tr { block-size: 3.25rem } still applies inside the 42rem container query. | .data-table tbody tr { min-block-size: 3.25rem } (min, not fixed) so no stacked table can clip. Ship on its own first if the system PR is delayed. | S | .unslop/audit/members/w390.png; style.css:868, :893-906 | measured |
| S10 | #61, 25 | All (copy) | 5 "..." in UI text, 2 straight apostrophes, "Browse Standards" in Title Case, "2 / Projects" splitting at 768. | "…" in ClassificationControls.tsx:35, ClassificationAdmin.tsx:50, ChangeReview.tsx:103, ClassificationFilter.tsx:49, AdminMcpTokens.tsx:193; ’ in Dashboard.tsx:173 and ConnectMcp.tsx:53; "Browse standards" (Dashboard.tsx:91); no-break space between number and noun in plural() and the kind counts. | S | slop-scan #61, #25; .unslop/audit/dashboard/w768.png | measured |

**Acceptance (Phase 1)**

- Score: rerun `unslop-score.py` with the audit. Expect these penalties gone: #2 weights and sizes, #5 radii and shadows, #3 raw colors, #67 easing, #1 off-scale and distinct spacing, #61 dots and real quotes. With O2 (a), #32 drops to one glow (the primary). Estimate 38 → about 60 (unverified; the remaining ~31 points are the artifacts and false positives in jury.md section 0).
- Census per audited page (`web-audit.mjs`): font sizes 12 / 14 / 16 / 20 / title (+ mono 12), weights 400 / 600 / 650, radii 22 / 16 / 12 / 8 / pill / 50%, shadows raised / control / float / overlay / primary glow.
- Contrast re-measured at the new sizes, light / dark: badge success 5.65 / 7.97, warning 6.40 / 8.24, danger 6.03 / 7.11; accent on accent-tint 7.25 / 7.11 (after the accent-ink merge); dark focus ring accent on surface 8.15; muted on surface 6.47 / 7.04. Nav current label in steady state 8.66 / 8.78 and the "All 45" tab, measured after the slide settles.
- 390 / 768 / 1280 on all 14 audited pages: no horizontal scroll; Members rows don't overlap at 390 (3 members, and with the hold-to-disable warning open); badge widths after 11 → 12px; Changes table fold at 42rem.
- Tests: `pnpm typecheck`, `pnpm test`, `pnpm --dir packages/web test` (the 320px and contrast cases). DESIGN.md (Typography, Shapes, Elevation, Motion) and the AGENTS.md radii line updated in the same PR.

## Phase 2: Shared components (draft-vs-approved, badges, counts, links, icons, dates, empty states, shell location)

| Id | Checklist | Screen | Problem | Rule / recommendation | Effort | Evidence | Status |
|---|---|---|---|---|---|---|---|
| C1 | #47, 24, 20 | Shared | The product's signature is told in five styles on the item page, dropped on the workflow list, and grey on both diff sides. | Build VersionState (two slots: Approved success badge or muted "Not approved"; Draft warning badge "Draft v3" / "Draft v3 · in review") and StateStrip (sage cell "Reaching agents today", plum cell "Proposed"; radius 16 cells, padding var(--panel-padding), no shadow, stack below 40rem). Copy strings in one module. Rule in jury.md section 2. | M | .unslop/audit/rule/w1280.png; Item.tsx:100-148; WorkflowList.tsx:60 | measured |
| C2 | #20, 51, 60 | Shared | Four chip styles in one header row; "In review" grey on Workflows and amber elsewhere; kind badges repeat the icon tile. | Badge 12/600, padding 0 8px, pill. Variants: success (Approved), warning (Draft, In review, Open), danger (Rejected), outline (New, Superseded). Add review variant = warning role (WorkflowList.tsx:282). Remove kind badges ("Rule", "Change", "Workflow") from detail headers. | S | .unslop/audit/rule/w1280.png, .unslop/audit/editor/w1280.png, .unslop/audit/workflows/w1280-grayscale.png | measured |
| C3 | #50 | Shared (tabs) | Every Changes tab count is a filled pill (.change-count). | Counts are tabular --muted text, no fill; only the Open count turns --accent 600 when above 0 (no fill); the selected tab's count follows the tab text. Nav count chip unchanged. | S | .unslop/audit/changes/w1280.png; style.css:908 | measured |
| C4 | #19, 23 | Shared (links) | About 10 plum elements on the admin Dashboard; plum stops meaning "the one thing to do". | .summary-link and .detail-link: --ink 600 + 14px chevron, --accent on hover and focus. Links in prose and notices stay plum and underlined. | S | .unslop/audit/dashboard/w1280.png | measured |
| C5 | #33, 45 | Shared (icons) | Section headings, summary labels and editor tabs carry an icon that repeats the nav icon or the word beside it. | Remove icons from section headings, summary labels and Content/Details/Scope/JSON tabs. Keep them in nav, buttons, empty states and node kinds. | S | Dashboard.tsx (SummaryItem, .section-heading svg); DraftEditor.tsx:27-31, :204-209 | measured |
| C6 | #56, 61, 71 | Shared (dates) | "Dec 15, 2026, 12:13 AM" in every row wraps at 390 and in the Workflows column at 1280; "Review by 2099-12-01" is raw ISO beside a formatted date. | listDate() in shared/text.ts: "Dec 15" in the current year, "Dec 15, 2025" otherwise; white-space: nowrap; tabular; full timestamp in <time title>. Used on Dashboard, Changes, Workflows. Detail pages keep displayDate; ISO dates go through displayDate. | S | .unslop/audit/changes/w390.png, .unslop/audit/workflows/w1280.png; shared/text.ts:23 | measured |
| C7 | #30, 35, 64 | Shared (empty states) | Dashed frames, a pink slab for "no drafts", a 300px illustration for "no tokens", two Clear buttons at once, a text-only Submit empty state. | EmptyState: no frame or 1px --border-quiet solid; no tint; no illustration inside a panel (only a page's first run with no data); title in the UI noun; one action naming what it does. Applies to Standards ("No standards match “zzzzqq”." + Clear search; hide toolbar Clear meanwhile), Submit drafts ("No drafts ready to submit" + Go to Standards), Dashboard drafts (56px untinted strip), MCP tokens, Classification. | M | .unslop/audit/submit/w1280.png, .unslop/audit/dashboard/w1280.png; catalog empty.png, workflows mcp.png (scratchpad) | measured |
| C8 | #17, 60 | Shell | "Workspace > Dashboard", the "Standards workspace" tagline, the nav marker and the h1 name the same place; the crumb is an inert span. | No crumb text in the top bar on any page (collapse toggle and tools stay, height 60). Delete <small>Standards workspace</small> (WorkspaceShell.tsx:38, style.css:271). Back links stay on detail pages. | S | .unslop/audit/dashboard/w1280.png; WorkspaceShell.tsx:107-117, :200-202 | measured |

**Acceptance (Phase 2)**

- Grayscale screenshots of rule, standards, workflows, change: every state is still readable by its word.
- Dark: badges and tab counts on dashboard-dark, rule-dark, editor-dark.
- Tab sweep on Dashboard and Changes: rings still drawn on rows and links (no regression of the `::after` pattern); chevron links show focus.
- Browser cases updated for changed copy: "Browse standards", empty-state titles and actions, no crumb text.
- Date: a row at 390 keeps its date on one line; `<time title>` holds the full timestamp.
- Unit test for `listDate()` (current year, previous year) and for `VersionState` (approved only, draft only, both, in review).

## Phase 3: Per-screen fixes

### PR 3a: Dashboard

| Id | Checklist | Screen | Problem | Rule / recommendation | Effort | Evidence | Status |
|---|---|---|---|---|---|---|---|
| D1 | #11, 41, 65 | Dashboard | The review queue weighs the same as "41 approved"; the primary is always "New draft" while 6 changes wait. | Review value 20/600 tabular (--text-hero): "6 awaiting your review", detail "6 open in total". Reviewers with a queue get primary "Review 6 changes" (to changeList("open")) and "New draft" goes outline; others keep "New draft". Sage tile label "Reaching agents today", value "41 approved". Panel and dividers unchanged. | M | .unslop/audit/dashboard/w1280.png; Dashboard.tsx:87-95, :114-137; style.css:1212 | measured |
| D2 | #17 | Dashboard | "Waiting for your review" and "Recent changes" list the same open Changes. | Reviewers: "Recently decided" lists approved and rejected Changes only, with badge and decision date (C6), cap 5. Members get "Your changes" in Phase 4 (U8). | S | Dashboard.tsx:140-155, :176-190 | measured |
| D3 | #35, 40, 44 | Dashboard | An empty pink "Your drafts" panel (495x110 admin, 1012x455 member) is the loudest block, beside a hole. | .dashboard-drafts takes --accent-tint only with rows; empty, it is a full-width 56px --surface strip under the summary with a muted line (C7). Two columns only when both panels have content. | S | .unslop/audit/dashboard/w1280.png, .unslop/audit/dashboard-dark/w1280-dark.png | measured |
| D4 | #10, 57 | Dashboard | At 390 the summary takes about 370px before the first actionable row. | Below 44rem each report is one 56px row (label left, value right, tabular, 14px chevron, stretched link); detail line and link text hidden. For reviewers the personal panels come before the summary (order). | M | .unslop/audit/dashboard/w390.png; style.css:1223 | measured |

### PR 3b: Standards (list, item detail, project, version, new draft)

| Id | Checklist | Screen | Problem | Rule / recommendation | Effort | Evidence | Status |
|---|---|---|---|---|---|---|---|
| L1 | #16, 43, 47 | Standards list | Status pills drift (x=956 vs 1023) under a "Versions" header; draft-only and approved rows look alike. | VersionState slots, headers "Approved" and "Draft", Approved 7rem and Draft 9.5rem (fits "Draft v3 · in review" at 12px) from 42rem; quiet "Sorted by ID" in the header row. | S | .unslop/audit/standards/w1280.png, .unslop/audit/standards/w1280-grayscale.png; Standards.tsx:243-245, :276-280 | measured |
| L2 | #54, 72, 12 | Standards list | Four control rows before data at 390; label repeats the heading; "Add filter" opens three "No labels" groups with an Apply button that does nothing. | Visible label removed (aria-label kept), placeholder "Search"; Add filter on the search row (icon-only below 30rem); More kinds as the tray's last segment; "71 standards" right-aligned tabular. Hide Add filter when no label exists, or show "No labels yet. An admin can add them in Classification." with no Apply. | S | .unslop/audit/standards/w390.png; Standards.tsx:159-182; catalog addfilter.png (scratchpad) | measured |
| I1 | #17, 60, 47 | Item detail | Draft v2 / Approved v1 is told by header chips, the facts line, an amber notice, the fold and a muted "Changed from" line. | StateStrip (C1) under the title. Remove kind/Draft/Approved chips, the bare "In review" link, the amber .notice.warning and the "Changed from approved v1: Body" line (changed field names move into the plum cell). "Preview where this applies" moves to the plum cell. Keep role="status" text. | M | .unslop/audit/rule/w1280.png, .unslop/audit/rule-dark/w1280-dark.png; Item.tsx:62-76, :100-148; DraftEditor.tsx:211-213 | measured |
| I2 | #33, 72, 13 | Item detail | 5 tabs with icons; "Rule content" h2 repeats the "Content" tab. | Content / Details / Scope / JSON, no icons (C5); History becomes "Version history (2)" in the state strip; delete the section h2, keep the description as 14px --muted helper text. | S | .unslop/audit/rule/w1280.png; RuleFields.tsx:25, :37, :51 | measured |
| I3 | #2, 57 | Item detail | Tabs render at 11px and 64px wide at 390; the change dot floats away from its label. | tabClass --text-label (14) at all widths; min-inline-size 5rem; tray scrolls inside itself; dot absolutely positioned at the label's top right (4px offset). | S | .unslop/audit/rule/w390.png; DraftEditor.tsx:26 | measured |
| I4 | #10, 27 | Item detail | 970px-wide textareas for a 200-character summary. | .draft-editor .field max-inline-size 44rem on the Content tab only; Summary rows=2, Body rows=4 with grow. | S | .unslop/audit/rule/w1280.png | measured |
| I5 | #10, 57 | Item detail | 127px at 390 (15% of the viewport) with a three-sentence note and keyboard hints on touch. | "Saving doesn't publish." + Save draft; ⌘S caps only under (hover: hover); the ownership sentence moves into the plum cell; at 390 status and button on one row (button 44px). | S | .unslop/audit/rule/w390.png; DraftEditor.tsx:259-264 | measured |
| I6 | #43 | Item detail | Near-miss edges at 245, 253, 257, 265px. | Back link padding-inline-start 0 (icon on the panel edge); strip and editor content at var(--panel-padding). | S | .unslop/audit/rule/w1280.png | measured |
| I7 | #8, 72, 31 | Project detail | 11 fields, Git workflow and Classification in one ~1,400px "Fields" tab with hairline dividers. | Identity (ID, mode, remotes, root globs, labels) / Commands (test, lint, run, do not touch, ungated paths) / Git workflow (model, base, protected). 32px (--space-8) between groups, 12px inside, no hairlines. Rail unchanged. | M | .unslop/audit/project/w1280.png; ProjectFields.tsx, GitWorkflowFields.tsx | measured |
| I8 | #26, 56 | Version page | Title "Version 1" loses the standard's name; no state; mixed date formats. | Title = itemTitle; kicker "Version 1" with the C1 badge and words; "Compare with approved v1" link when not the approved version; Review by through displayDate. | M | Item.tsx:162-180; catalog ver.png (scratchpad) | measured |
| I9 | #72, 41 | New draft | Kind is a small 10-option select beside the h1; placeholders look like typed values. | "What are you drafting?" tray: Rule / Project / Agent Profile / More kinds, with the kindDescriptions line under it; h1 stays "New draft"; placeholders start with "e.g. ". | M | NewDraft.tsx:50-57; catalog new.png (scratchpad) | measured |

### PR 3c: Changes, Change review, Submit drafts, Brief preview

| Id | Checklist | Screen | Problem | Rule / recommendation | Effort | Evidence | Status |
|---|---|---|---|---|---|---|---|
| R1 | #47, 24, 58 | Change review | Before and after are the same pale grey; the signature needs the small heading to be read. | Before box --sage-tint, heading "Approved v1" in --sage-ink; after box --accent-tint, heading "Proposed v2" in --accent; body --ink; radius 12, no shadow. New items: the record in --accent-tint. Marks keep their colors (6.01-7.90:1 measured both themes). | M | .unslop/audit/change/w1280.png; ItemDiff.tsx:124-133 | measured |
| R2 | #17, 60, 12 | Change review | Status twice, date twice, a "Change" badge beside a Change icon, a one-item "Items in this Change" list repeating the diff heading. | Drop the second status badge in the panel and the date in the meta line; "Items in this Change" only with 2+ items; keep "New in this Change". Gaps --space-4. | S | .unslop/audit/change/w1280.png; Changes.tsx:120-137, :164-170 | measured |
| R3 | #30, 24 | Change review | Boxed words inside the sentence break reading. | Chip text becomes .sr-only; "Removed text is struck through. Added text is underlined." once above the first diff; "N fields differ" per item. | S | .unslop/audit/change/w390.png; ItemDiff.tsx:71-73, :150-157 | measured |
| R4 | #69 | Change review | The key is Figtree here and mono everywhere else. | Wrap in <code> (Fragment Mono 12); the link keeps --accent. | S | ItemDiff.tsx:146-147 | measured |
| R5 | #11, 18, 65 | Changes list | The list is an archive view; "6" is read three times; reviewers start on All. | Maintainers and admins with open Changes open on the Open tab; status=open sorts by createdAt ascending (server sort, Nest and Worker); header "Submitted, oldest first". Members keep All, newest first. | M | .unslop/audit/changes/w1280.png; Changes.tsx:19, :44-52 | unverified |
| R6 | #41, 18, 17 | Submit drafts | Title field and button sit below an unbounded list; nothing counts the selection; three names for one action. | Bar sticky at bottom var(--space-4), surface, radius 22, padding --space-3: "3 selected" (tabular muted), title field, primary "Submit 3 drafts for review" (disabled "Select drafts to submit" at 0). Entry button and h1 "Submit drafts". | M | .unslop/audit/submit/w1280.png; SubmitDrafts.tsx:139-144 | measured |
| R7 | #12, 16 | Submit drafts | "draft v1" does not say if it is new or edits an approved version; "Open" is ambiguous. | "New" (outline badge) or "Edits approved v3" from ItemSummary.approvedVersion; "Open" → "Open draft". | S | SubmitDrafts.tsx:28, :133 | measured |
| P1 | #17, 50, 11 | Brief preview | 34 rows each repeat "Matches Role demo-coder, demo-reviewer" and a must/should badge; ~3,560px. | "Must (14)" and "Should (20)" headings 14/600 --muted, 24px above, 8px below; no per-row level badge; row: summary 14/600 ink, ID mono 12 --muted; common reason once above ("Matched through Role demo-coder, demo-reviewer"), other reasons per row. Row gap 12. | M | .unslop/audit/preview/w1280.png; BriefPreview.tsx:165-174 | measured |
| P2 | #18, 26 | Brief preview | "Selected Rules (34)" says nothing about the inputs; "View Brief" is a collapsed button below row 34. | Heading "34 Rules for demo-coder in demo-api, any file"; a two-option segment "Rules \| Brief" under it; "Not selected (n)" fold stays; the shortened-Brief notice moves into the Brief view. | M | BriefPreview.tsx:161-187 | measured |

### PR 3d: Workflows and administration

| Id | Checklist | Screen | Problem | Rule / recommendation | Effort | Evidence | Status |
|---|---|---|---|---|---|---|---|
| W1 | #16, 47 | Workflow list | WorkflowList.tsx:60 shows only "Draft v3" when v2 is approved. | VersionState slots (C1); filters keep Draft / In review / Approved. | M | WorkflowList.tsx:60; editor header WorkflowEditor.tsx:613-615 already right | measured |
| W2 | #8, 50 | Workflow list | Rows 66/66/66/92/66px; dates wrap; 4-provider chips wrap to 3 lines. | At most two chips in step order then muted "+2" (full list in title and accessible name); Steps column minmax(3.5rem, .4fr); date via C6. Every row 66px at 1280. | S | .unslop/audit/workflows/w1280.png; workflows.css grid columns | measured |
| W3 | #72, 41, 43 | Workflow editor | 9 controls wrap to two rows (three at 768); Save draft lands last on row two. | Left: Add step · undo · redo · Workflow details · More (Auto-layout, Download configuration, Keyboard shortcuts). Right: Commands ⌘K (ghost) · Save draft. One row above 40rem, 48px tall; icon-only at 390, same order. | M | .unslop/audit/editor/w1280.png, .unslop/audit/editor/w768.png; WorkflowEditor.tsx:641-685 | measured |
| W4 | #19, 40 | Workflow editor | A 130px plum panel (the drafts tint) says "No problems found." below the fold. | Clean: one 36px line on the page ground, check in --success (6.54:1 light, 9.05 dark), "Re-validate" ghost. Issues: the panel in --danger-surface / --warning-surface. Never --accent-tint. | S | .unslop/audit/editor/w1280.png; editor.css .workflow-validation | measured |
| W5 | #2, 17 | Workflow editor | Chips at 11px and body at 12.5px render at 9.4/10.6px at the 0.85 opening zoom; output line repeats its kind. | All card text and edge labels 14px (11.9px at 0.85); effort and kind chips become one meta line "Claude Code · sonnet · Medium"; output name only when it differs from the kind (mono); card 13rem. | M | .unslop/audit/editor/report.md (10.6px SVG text); view.ts READABLE_ZOOM; StepNode.tsx:151-160 | measured |
| W6 | #7, 10 | Workflow editor | 636px canvas, ~235px blank above and below one strip; the last steps are cut off. | --workflow-canvas-height clamp(22rem, content height + 12rem, 100dvh - chrome); 24px right-edge fade (mask on --canvas-well) when steps overflow. Snake layout is O4. | M | .unslop/audit/editor/w1280.png; view.ts fitWorkflow | measured |
| W7 | #12, 17 | Workflow editor | Kind shown three times; disclaimer repeated on list and editor; nothing says what Save draft does. | Drop the "Workflow" badge (C2); meta line from the C1 rule ("Agents get v2 until a draft is approved."); "This screen doesn't start agent sessions." on the list only. | S | .unslop/audit/editor/w1280.png; WorkflowEditor.tsx:611-617 | measured |
| W8 | #14, 39 | Workflow editor | Minimap nodes --surface-3 on --surface: 1.21:1 light, 1.26 dark; 200x150px. | Node fill --field-border (3.73 light, 3.31 dark), no stroke; 160x100. Auto-show logic unchanged. | S | .unslop/audit/editor/w1280.png, .unslop/audit/editor-dark/w1280-dark.png | measured |
| A1 | #12, 64 | Classification | Three dead "No labels / 0" rows; the page never says labels don't affect Rule selection. | One 12px muted line: "Labels group standards for browsing and filtering. They never change which Rules a Brief selects." Empty: C7 compact state, no table. With labels: drop Total; Group column minmax(8rem, max-content). | S | ClassificationAdmin.tsx:57-70; workflows cls.png (scratchpad) | measured |
| A2 | #35, 17, 64 | Connect MCP | 300px illustration for "no tokens"; "Local preview" badge duplicates "Local demo"; admins read "Get a token privately from an admin." | Empty state framed={false}, no illustration, 24px padding; admin step 1 "Issue a token above and hand it over privately."; remove the "Choose a recipient" button; badge per O7. | S | ConnectMcp.tsx:41, :62-68; workflows mcp.png (scratchpad) | measured |
| A3 | #57 | Members | "Save permissions" wraps to two lines and the admin note to three at 768. | Actions column width 22%, white-space: nowrap on the button. | S | .unslop/audit/members/w768.png | measured |

**Acceptance (Phase 3)**

- Per PR: screenshots at 390 / 768 / 1280 light, plus dark for Dashboard, rule and editor; rerun `web-audit.mjs` on the touched pages; no horizontal scroll.
- 3a: Dashboard as admin, maintainer with a queue, maintainer with no queue, member with and without drafts. One primary per view; review value 20/600; at 390 the first actionable row above y=600.
- 3b: state strip with approved only, draft only, both, in review, never approved; a 160-character summary and a 120-character ID in the strip at 390 (cells stack, nothing overflows); dark strip (sage-ink on sage-tint 8.46, accent on accent-tint 7.11). Sticky bar ≤ 64px at 390.
- 3c: diff tints light and dark (ink on tints ≥ 11.3:1, marks ≥ 5.58:1); a 60-character key in the sticky submit bar; Preview page height with 34 Rules (target about 1,900px at 1280, down from 3,560).
- 3d: step cards at the 0.85 opening zoom: no text under 11px; a long model name; minimap nodes ≥ 3:1 both themes; dock in one row at 1280 and 768; Classification with 0, 1 and 40 labels at 390.
- Tests: browser cases updated for copy changes ("Submit drafts", "Selected Rules" heading, tab names), `pnpm test` and the Postgres suite for R5's server sort (Nest and Worker).

## Phase 4: Usability and flow

| Id | Checklist | Screen | Problem | Rule / recommendation | Effort | Evidence | Status |
|---|---|---|---|---|---|---|---|
| U1 | #72, 18 | Standards, Workflows | No way to ask "what is not approved yet" on Standards. | Same 4-segment filter on both lists, client-side over useAllPages (Standards.tsx:215, WorkflowList.tsx:135), state in the URL hash; default All. | M | catalog P1; WorkflowList.tsx filter | measured |
| U2 | #18 | Item detail | At 1280 reviewing several drafts means Back, find your place, open the next. | "Previous" and "Next" links beside "Back to standards", keeping the filter hash. | S | catalog usability P1 | unverified |
| U3 | #18 | Change review | "Approval recorded." ends the flow. | After approve or reject, a "Next open change" link to the oldest open Change (R5 order). | M | review usability | unverified |
| U4 | #18 | Change review | "You cannot review a change you submitted." stops there. | Append "Ask another maintainer or admin to review it." | S | Changes.tsx:147 | measured |
| U5 | #53, 18 | Workflow editor | Editing a step needs the kebab menu or Enter; the only hint is in the wrong drawer; the drawer autofocuses Name with a full ring. | A click on an already-selected card body opens its drawer (kebab and title excepted); canvas hint "Select a step to edit it"; remove the hint from Workflow details; that drawer focuses its heading. | M | workflows U1, U2 (ed-details.png, scratchpad) | measured |
| U6 | #53 | Workflow editor | "Add next step" shows only on hover, focus or selection. | A ghost 24px "+" in --edge after the last step at rest; hover reveal stays on the others. | S | .unslop/audit/editor/report.md (opacity 0 icons) | measured |
| U7 | #24, 34 | Workflow list | The provider tray looks like single-choice tabs but is multi-select; code matches with every (AND). | Checkmark in selected segments; logic and label per O5. | S | WorkflowList.tsx (every); workflows U4 | measured |
| U8 | #18, 17 | Dashboard, Changes | Members cannot find what happened to their own Changes; the list API has no author filter. | author=me query on /changes in Nest and Worker; "Yours" tab on Changes; Dashboard "Your changes" for members (any status, newest first, cap 5). | L | changes.service.ts (no author filter); shell U2 | unverified |

**Acceptance (Phase 4)**

- Task walkthroughs per role: find what is not approved (U1), review three drafts in a row (U2), clear the review queue (U3), edit a step without the menu (U5), find my rejected Change (U8).
- Server tests for `author=me` on both backends; the Worker preview and the Nest preview return the same list.
- No new block without a removal in the same PR; screenshots before and after; final `unslop-score.py --save` for the round.

## Dropped, and why

| Proposal | From | Why dropped |
|---|---|---|
| Group the Standards list by ID area | catalog 4 | Depends on an ID naming convention nothing enforces; adds label rows. The status filter (U1) answers the list's real question. |
| Breadcrumb "Standards > id" on detail pages | shell 2, catalog P2 | Replaced by removing the crumb text (C8): the mono key and the back link already say it. |
| Title weight 650 → 600 | shell 6 | DESIGN.md decision; three weights already pass #2. |
| Diff body text in sage-ink / accent-ink | review 1 | Reading text stays ink; only the box heading takes the side color (J6). |
| "In review" link inside workflow list rows | workflows U5 | A second link inside a linked row breaks the one-link-per-row rule; the editor header links the Change. |
| −/+ glyphs in diff marks | review 8 (optional) | Strike-through and underline already carry it without color. |
| "N days waiting" on open Changes | review usability | Needs baseline wording (#52); oldest-first (R5) covers it for now. |
| Tablet rail from 48rem | shell U6 | Nothing broken at 768; touches the 64rem sidebar logic. |
| Nav group "Setup" for both roles | shell U5 | Intentional today; low value. |
| Dashboard counts endpoint | shell U7 | Not visual; tracked as engineering work outside this plan. |
| Fixes for audit artifacts | audits | Nav 1.07:1, "13 of 31 unfocused", targets under 24px, hidden inputs, opacity-0 add icons, loader gradients, Base UI runtime variables, `!!` casts, the ⌘ glyph, "Edit ID". See jury.md section 0. |
| Workflow snake layout; side-by-side approved text | workflows 6b, catalog 2 | Owner decides (O4, O3): they change a screen's skeleton or cost L. |

## Owner decides

See jury.md section 4 for options. Defaults used by this plan, pending the owner: O1 (a) collapse the type scale; O2 (a) no glow on the nav marker; O3 (b) decide side-by-side after the strip ships; O4 (a) height clamp and fade only; O5 (b) OR for providers; O6 (b) defer item counts; O7 (a) remove "Local preview"; O8 (a) write .unslop/context.md.

## Risks

- **Type collapse grows table and label text 13.5 → 14 and badges 11 → 12.** Changes and Standards rows may wrap earlier; checked at 42rem and 390 in Phase 1 acceptance. Fallback: O1 (b).
- **Merging accent-ink changes the dark focus ring** from #ebb5db to #e4a3d0 (8.28 → 8.15 on the dark surface): still well above 3:1.
- **Tint cells and diff boxes have no edge contrast** (tint on surface 1.17-1.25). They are told apart by their headings; the plan never relies on the fill alone (#24).
- **State strip at 390**: two cells stack (sage first). Long author emails and IDs must wrap (`overflow-wrap: anywhere`); verify with 160-character content.
- **Dark minimap**: `--edge` would sit at 3.00:1 on the dark surface; the plan uses `--field-border` (3.31) instead.
- **Copy changes break browser cases** (they assert accessible names): budget the case updates inside each PR.
- **Two backends**: R5 (server sort), U8 (author filter) and O6 must land in Nest and Worker together, with D1 migrations untouched (query only).
- **Client-side filters over useAllPages** (U1) only see up to `maxListRows`; above that the count must say so.
- **Removing the crumb** removes the only location text in the top bar at 390; the page h1 and the back link carry it.
- **Score honesty**: about half the remaining penalty is artifacts and false positives; the plan does not change code to silence the scanner (O8 records them instead).


## Owner decisions (made by the agent on 2026-12-15, owner delegated)

- O1 (a): collapse the type scale to 12 / 14 / 16 / 20 / title clamp.
- O2 (a): remove --shadow-current from the nav marker; only the primary glows. Amend DESIGN.md's glow rule.
- O3 (b): no side-by-side approved text now; the state strip's "View approved text" link (version page) covers it. Revisit after the strip ships.
- O4 (a): canvas height clamp plus right-edge fade only; no snake layout.
- O5 (b): provider filter matches any (some), label "Providers", checkmark on selected segments.
- O6 (b): defer item counts on Change rows (needs both backends; out of this round).
- O7 (a): remove the "Local preview" badge on Connect MCP.
- O8 (a): write .unslop/context.md (local, untracked).
