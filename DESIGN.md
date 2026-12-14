---
name: Muster
description: A field manual for a team's AI-agent coding standards, authored by anyone and approved by review.
colors:
  canvas: "#f4f6f9"
  surface: "#ffffff"
  sidebar: "#f6f8fb"
  surface-muted: "#eaf0f6"
  surface-pressed: "#dce7f3"
  ink: "#192438"
  muted: "#556479"
  border: "#dce3ec"
  border-quiet: "#e8edf3"
  row-hover: "#f2f5f9"
  field-border: "#718098"
  accent: "#2459a5"
  accent-hover: "#1b487e"
  accent-pressed: "#15376b"
  accent-tint: "#e7f0fc"
  on-accent: "#ffffff"
  success: "#21573d"
  success-surface: "#e4f4e9"
  success-border: "#a8c1b2"
  warning: "#64400d"
  warning-surface: "#fbf2da"
  warning-border: "#c9b68c"
  danger: "#851f28"
  danger-surface: "#faebef"
  danger-border: "#99585e"
typography:
  title:
    fontFamily: "Inter Variable, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "clamp(1.25rem, 1.8vw, 1.375rem)"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.022em"
  section:
    fontFamily: "Inter Variable, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: "Inter Variable, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  reading:
    fontFamily: "Inter Variable, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Inter Variable, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.5
  meta:
    fontFamily: "Inter Variable, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: "Inter Variable, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1.25
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Cascadia Mono, Consolas, Liberation Mono, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  radius: "0.75rem"
  radius-control: "0.5rem"
spacing:
  space-1: "0.25rem"
  space-2: "0.5rem"
  space-3: "0.75rem"
  space-4: "1rem"
  space-5: "1.25rem"
  space-6: "1.5rem"
  space-8: "2rem"
  space-16: "4rem"
  page-gutter: "clamp(0.75rem, 2vw, 1.5rem)"
  panel-padding: "clamp(0.75rem, 1.6vw, 1.25rem)"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-control}"
    padding: "0 0.75rem"
    height: "2.25rem"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-primary-active:
    backgroundColor: "{colors.accent-pressed}"
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-control}"
    padding: "0 0.75rem"
    height: "2.25rem"
  button-outline-hover:
    backgroundColor: "{colors.surface-muted}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-control}"
    height: "2.25rem"
  button-danger:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.danger}"
    rounded: "{rounded.radius-control}"
    height: "2.25rem"
  button-disabled:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.muted}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-control}"
    padding: "0.5rem 0.75rem"
    height: "2.25rem"
  badge-approved:
    backgroundColor: "{colors.success-surface}"
    textColor: "{colors.success}"
    typography: "{typography.small}"
    rounded: "{rounded.radius-control}"
    padding: "0.125rem 0.5rem"
  badge-draft:
    backgroundColor: "{colors.warning-surface}"
    textColor: "{colors.warning}"
    typography: "{typography.small}"
    rounded: "{rounded.radius-control}"
    padding: "0.125rem 0.5rem"
  badge-rejected:
    backgroundColor: "{colors.danger-surface}"
    textColor: "{colors.danger}"
    typography: "{typography.small}"
    rounded: "{rounded.radius-control}"
    padding: "0.125rem 0.5rem"
  badge-neutral:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.muted}"
    typography: "{typography.small}"
    rounded: "{rounded.radius-control}"
    padding: "0.125rem 0.5rem"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius}"
    padding: "{spacing.panel-padding}"
  nav-link-current:
    backgroundColor: "{colors.accent-tint}"
    textColor: "{colors.accent-hover}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-control}"
    padding: "0.25rem 0.75rem"
    height: "2.25rem"
  notice:
    backgroundColor: "{colors.accent-tint}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-control}"
    padding: "0.75rem"
  notice-error:
    backgroundColor: "{colors.danger-surface}"
    textColor: "{colors.danger}"
  tab-active:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-control}"
    height: "2.25rem"
---

# Design System: Muster

## Overview

**Creative North Star: "The Field Manual"**

Muster's console treats a team's standards as a well-kept technical manual. It is printed in plain type, indexed by exact IDs, and consulted mid-task by people who already know what they want. Everything on the screen should read like a reference you trust: the ID is the ID as stored, a version number means exactly that version, and every action says what it does and doesn't do. The interface stays out of the way so the standard itself is the thing you read.

The console is a dense developer tool, closer to an IDE side panel than a marketing dashboard. It uses compact type (a 14px body and 13px labels), 36px controls, tight 4px-based spacing, and lists that show many items per screen. Color is rationed: one ink-blue for action, selection and focus, and three status hues that only ever mean approved, draft or rejected. Structure comes from hairline borders, tonal surfaces and a small set of shadows, not from decoration.

Rejected: the generic SaaS card kit (gradient washes, identical rounded cards with the same shadow everywhere, hero stats), and template chrome such as tracked-out ALL-CAPS eyebrows above every heading.

**Key Characteristics:**
- Dense and tool-like: compact type, 36px controls, a 4px spacing grid.
- One action color (Review Ink); status colors are reserved for review state.
- Exact, literal identifiers in monospace that are never transformed.
- Sentence case everywhere, with no tracked capitals.
- Light theme by default, plus a complete dark theme and a follow-the-system choice, switched from the top bar or the account menu (remembered in the browser).

## Colors

A cool blue-grey neutral field with a single ink-blue for decisions. Status hues are muted and paired with tinted surfaces, so they inform without shouting.

### Primary
- **Review Ink** (#2459a5): the reviewer's ink. Used for the primary button, links, the current navigation item and catalog row, the active tab indicator, focus rings and selected options. It darkens to #1b487e on hover and #15376b when pressed. Its tint (#e7f0fc) backs the current navigation item, the current row and informational notices.

### Neutral
- **Ink** (#192438): all primary text and headings.
- **Muted Slate** (#556479): secondary text, metadata (dates, IDs, submitters, kinds), table headers, icons beside headings. It keeps 4.5:1 on every surface it sits on, hover and pressed fills included, while reading clearly lighter than Ink.
- **Canvas** (#f4f6f9): the page background behind panels.
- **Surface** (#ffffff): panels, inputs, popovers and outline buttons.
- **Sidebar** (#f6f8fb): the navigation rail, table headers, row hover and code blocks.
- **Surface Muted / Pressed** (#eaf0f6 / #dce7f3): hover and pressed fills, neutral badges and disabled controls.
- **Border / Border Quiet** (#dce3ec / #e8edf3): hairline panel outlines and dividers. The quiet border separates rows inside lists and the parts of a split panel.
- **Row Hover** (#f2f5f9): the quiet fill under a list row or table row the pointer is over. Pressed rows use Surface Muted.
- **Field Border** (#718098): input and select outlines, at 3:1 or more against the surface.

### Status
- **Approved Green** (#21573d on #e4f4e9, border #a8c1b2): approved versions and active members.
- **Draft Amber** (#64400d on #fbf2da, border #c9b68c): unapproved drafts and open Changes.
- **Rejected Red** (#851f28 on #faebef, border #99585e): rejected Changes, destructive actions, errors and disabled access.

### Named Rules
**The Meaningful Color Rule.** Color carries meaning or nothing at all. Review Ink marks what you can act on or what is selected. Green, amber and red only describe review state or errors, and they always sit beside a text label.

**The Two Themes Rule.** Every color is a token with a dark-theme counterpart under `:root[data-theme="dark"]`. Never hard-code a hex value in a component.

## Typography

**Sans:** Inter Variable (`@fontsource-variable/inter`), falling back to system-ui. It is neutral and legible at small sizes, which suits dense reading.
**Mono:** the system monospace (ui-monospace, SFMono-Regular, Menlo, Monaco, Cascadia Mono, Consolas, Liberation Mono). Chrome doesn't resolve `ui-monospace`, so the named faces keep it off the browser's Courier fallback. It sets IDs, digests and JSON source exactly as stored.

### Hierarchy
- **Title** (600, clamp 20–22px, 1.2, −0.022em): the one page heading (`h1`). Page titles carry no subtitle.
- **Section** (600, 15px, 1.2): panel and section headings (`h2`).
- **Body** (400, 14px, 1.5): default UI text.
- **Reading** (400, 16px, 1.5): text a person is writing or reading at length, such as editor fields and Rule bodies. On coarse pointers every field uses 16px.
- **Label** (600, 13px): field labels, buttons, navigation, table text.
- **Meta** (400, 12px): breadcrumbs, table headers, timestamps, hints.
- **Small** (600, 11px): badges and counts only.
- **Mono** (12px, 1.5): IDs, digests, JSON source and the CLI commands shown in the console.

### Named Rules
**The Literal Source Rule.** IDs, keys, digests and source appear exactly as stored, in monospace when shown as code. Never uppercase, truncate without a title, or restyle an identifier.

**The Sentence Case Rule.** Headings, labels, nav group names, column headers and eyebrows use sentence case at normal tracking. There are no ALL-CAPS labels.

## Layout

A sticky 48px top bar sits over a single content column of up to 100rem. It holds the sidebar control and the breadcrumb on the left, and the workspace search button (⌘K), the "Local demo" marker, the dark-theme switch and the account menu on the right; every one of them fits a 320px screen, where the marker moves into the account menu. Gutters scale from 12px to 24px (`page-gutter`), and panels pad 12–20px (`panel-padding`). From 64rem up, a 13rem sidebar (`sidebar-width`) sits on the left; it folds to a 60px icon rail (`rail-width`) and remembers that choice. Below 64rem it becomes a slide-in sheet opened from the top bar.

Spacing follows a 4px grid (`space-1` to `space-16`). Components mostly use 4, 8 and 12px internally and 16px between the blocks of a page. Layouts respond to their containers (`workspace`, `catalog`, `editor`, `review`) rather than only to the viewport:
- The catalog docks into an 18rem list beside the detail at 75rem of workspace width.
- Diffs go side by side at 48rem of review width.
- The editor's two-column grids stack below 33–39rem.
- Changes table metadata folds under the title below 42rem.
- Every view must fit a 320px viewport without horizontal scroll.

Content is left-aligned. Primary actions sit at the right end of a page heading or of an editor's action bar.

## Elevation & Depth

The system has light, lifted surfaces. Panels float slightly above the canvas, controls sit on a hairline shadow, and pressed controls look recessed. Shadows are cool-tinted from the ink color and are never black.

**Shadow Vocabulary:**
- **Raised** (`0 1px 2px rgb(19 31 51 / 6%), 0 4px 12px rgb(19 31 51 / 4%)`): `.panel` containers and the Standards and Workflows lists. It is a faint lift: the hairline border does most of the work.
- **Control** (`0 1px 2px rgb(19 31 51 / 6%)`): the primary button, active tab, the catalog list while docked beside a detail, and workflow nodes.
- **Recessed** (`inset 0 1px 2px rgb(19 31 51 / 6%)`): the active (pressed) state of outline, ghost and danger buttons.
- **Overlay** (`0 0.875rem 2.25rem rgb(19 31 51 / 22%), 0 2px 4px rgb(19 31 51 / 8%)`): popovers, select menus, the filter picker, the navigation sheet and dialogs, over a 42% ink scrim.

### Named Rules
**The One Lift Per Layer Rule.** Raised is only for top-level panels, Control is only for small interactive elements, and Overlay is only for floating layers. Don't put a shadow on badges, rows or anything nested inside a panel.

## Shapes

There are two radii. Panels, the catalog list and empty states use 12px (`radius`). Every control uses 8px (`radius-control`): buttons, inputs, badges, tabs, notices, code blocks, diff panes and workflow nodes. Borders are 1px and always run all the way round. Never draw a coloured bar down one side of a rounded box. A 2px line (`rule-emphasis`) is kept for the active tab underline and workflow edges only. Empty states use a dashed border.

## Components

### Buttons
Compact, sentence-case commands with an icon before the label.
- **Primary:** Review Ink fill, white label, Control shadow. It darkens on hover; when pressed it darkens further and loses the shadow. Use one per view.
- **Outline:** a surface fill with a Field Border outline, used for secondary commands. Muted fill on hover, recessed when pressed.
- **Ghost:** transparent, used for icon buttons and tertiary actions in toolbars.
- **Danger:** a surface fill with a red outline and red text, used for destructive actions, which always confirm in a dialog or by a hold (see Hold to confirm).
- **Sizes:** 36px high (44px on coarse pointers); the icon size is a 36px square.
- **Disabled:** muted fill and muted text, with no shadow and no pointer events.
- **Focus:** a 2px Review Ink outline at a 3px offset, inset (−1px) on fields.

### Badges
Small 11px semibold pills on soft tinted fills with no border: Approved, Draft and Rejected follow the status colors, and Neutral uses the muted fill (provider names and "In review" on the Workflows list). Their text keeps 4.5:1 on its fill in both themes. Only the outline variant (the kind badge, Admin) keeps a hairline border. Badges always carry their meaning in text, such as "Draft v2" or "Approved v1".

### Inputs and selects
A surface fill with a 1px Field Border and 8px radius, 36px high (textareas grow), and 13px text (16px in the editor and on touch). The label sits above in 13px semibold and the hint below in 12px muted. Focus switches the border to Review Ink. When disabled, the fill is muted, the text is muted, and the cursor is not-allowed. Selects use the same trigger with a chevron, and their menus are 8px-radius overlays where the selected option is shown in Review Ink.

### Navigation
A sidebar on the sidebar tone. The brand row is as tall as the top bar and shares its hairline. Below it, the primary links (Dashboard, Standards, Changes, Workflows) sit in an unlabelled group, then sentence-case groups (12px muted labels): Setup (Connect MCP) for members, and Administration (Members, Classification, and Connect MCP, where admins issue MCP Tokens) for admins. Links are 36px high with 16px muted icons; the current link gets the Review Ink tint, ink-blue text and an ink-blue icon. The tint is one marker that slides to the link you choose (`motion-panel`). Changes shows a small Review Ink count of open Changes the reviewer can act on. There is no footer.

- **Rail:** from 64rem, the sidebar control at the start of the top bar folds the sidebar to icons and back (`Collapse sidebar` / `Expand sidebar`, with `aria-expanded`). Icons keep their position while the column narrows and the labels fade; the labels stay in the accessibility tree and appear as tooltips on hover and focus. Group labels become hairlines, and the review count moves onto the icon's corner.
- **Sheet:** on narrow screens the same navigation opens in a sheet that slides in from the left.
- **Tooltips:** small inverted labels (Ink fill, Surface text) with the Overlay shadow, for icon-only controls only. They never carry information the control's own name lacks.

### Top bar and account menu
The top bar's controls are adapted from Kokonut UI (`shared/ui/kokonut/`, each file credits its source).
- **Theme switch** (`Dark theme`, pressed when dark) flips light and dark in one click. Its sun folds into a moon (the rays retract one after another while a bite slides over the disc), and the new theme spreads from the button as a growing circle (`motion-reveal`). Under reduced motion it switches at once.
- **Workspace search** is an outline command button (`Search workspace`) that draws its shortcut as keycaps; the caps sink while their keys are held. Below 40rem of workspace width it folds to an icon button and the caps hide; they also hide on coarse pointers.
- **Account menu** opens from a 28px avatar button (`Account`) at the right end. The panel sits over its trigger and grows out of the avatar's own rectangle (a clip that opens on `motion-panel` and folds back on `motion-exit`), then its body fades in. It shows the email and role, a Theme row (Light, Dark, System as one segmented choice whose Review Ink-ringed tint slides to the chosen option; System follows `prefers-color-scheme` until changed), and End demo session in a demo. Menus share the select menu's look: 8px-radius overlays and Review Ink tint for the highlighted option.

### Workspace search
⌘K (Ctrl+K elsewhere) or the top bar's search button opens one palette dialog: a combobox over a grouped listbox of pages, the New draft action and approved standards found by the catalog API as you type (keys shown literally in monospace; drafts never appear). Matched letters are bold, a Recent group leads before anything is typed, and the list's height springs to fit its results. It only navigates. The workflow editor keeps its own ⌘K palette, so the workspace one stays closed on that screen and whenever another dialog is open.

### Dashboard summary
Under the Dashboard heading, one panel split into three short reports with hairline dividers (stacked below 44rem of workspace width): Review queue (open Changes, and how many await your review or were submitted by you), Approved standards (the approved count and the three most common kinds, workflows excluded) and Workflows (approved, in review and drafts). Each report is a muted label with its icon, one count sentence at section size with tabular numerals, one muted detail line and a Review Ink link (View open changes, View all standards, View workflows) that stretches over the report, so the whole report opens its page. Counts come from the existing list APIs; a report shows a skeleton line while it loads and says so when its data can't load. Recent changes follows as a flush panel of linked rows.

### Toasts
Requests that change something (approve, reject, save permissions, revoke an MCP token) show one toast that follows the request: a muted ring spins while it runs, closes, then draws a check (Approved Green) or a bang (Rejected Red) as the title rolls over to the outcome. Toasts stack in the bottom corner on the Overlay shadow, fan out on hover or focus, dismiss with their button, Escape or a swipe, and a success leaves after 5 seconds unless the pointer, focus or a hidden tab holds it. One polite status region (`Notifications`) announces them. When a page already reports a failure in place, its toast leaves quietly instead of repeating the error.

### Hold to confirm
Irreversible actions outside the editors (revoke an MCP token, disable a member's access) confirm by holding a danger button instead of a dialog: the fill tracks the hold (1.2 seconds), drains back after an early release, and a completed hold turns the button solid Rejected Red with a drawn check. The keyboard path is holding Enter or Space; the button's description says so, and its accessible name stays the idle label (`Hold to revoke Laptop`).

### Empty states and loading
Empty lists show a dashed empty state (12px radius) with a small drawing of blank cards, a title, a line of context and, when there is one, the real action that fills the list (New draft, Show all changes, Choose a recipient). Hovering or focusing the action lifts the front card and fans the others. Inside a panel the empty state drops its own panel frame. A page or section that is loading shows a quiet loader in the panel it will fill: two thin Review Ink rings turning beside the label (`Loading changes…`), which stop turning under reduced motion.

### Search field
Search runs as you type, 300ms after the last key, and Enter searches at once; there is no search button. A leading icon turns into a quiet spinner while results are pending, a clear button (`Clear search`) appears once the field has text, and a `/` key hint shows the shortcut on pointer devices. While a new search loads, the previous results stay in place at 60% opacity instead of disappearing; a first load shows skeleton rows in the list's own frame, so results don't move the page.

### Panels and tables
`.panel` is a surface block with a 1px border, 12px radius and the Raised shadow. Tables sit flush inside one panel: a 12px header on the sidebar tone, 13px rows at least 52px tall divided by the quiet border, row hover on the Row Hover tone, and tabular numerals for dates and counts.

**Linked rows.** A row that opens something (Changes, the Dashboard's recent changes, Workflows, Standards) is one click target. It keeps one accessible link, named by the title alone; the link stretches over the whole row, so any point of the row opens it. List titles are Ink and semibold with no underline; the row's hover fill, a Surface Muted pressed fill and a 2px Review Ink focus ring inset on the row say it is clickable. Controls inside a row (the Workflows actions menu) sit above the stretched link. Links inside prose and notices keep their underline.

### Catalog record (signature)
The Standards list is the manual's index. Each row shows a 32px tonal icon square with a per-kind icon (Rule, Project or Agent Profile), the ID or summary in label weight with the kind beneath it, version badges, and a trailing chevron that appears only on the hovered, focused or current row (touch screens show it on every row). Hover tints the row with the Row Hover tone. The current row gets the Review Ink tint, and its icon square turns white with an ink-blue icon. Docked beside a detail, rows drop the icon and labels to stay compact.

### Editor tabs
A segmented control on the muted tone, built on the shared smooth tabs component (`shared/ui/smooth-tabs.tsx`, adapted from Kokonut UI's Swipe Tabs). The active tab is raised on the surface with a Control shadow and a 2px Review Ink underline; that raised surface is one indicator that slides to the chosen tab on a critically damped spring (`motion-panel`) and passes behind the other labels. A newly chosen panel fades in with a small slide in the direction of the change; the old panel leaves at once, so a field never exists twice. The indicator is drawn from a fractional tab position, so it can also be dragged: pressing the chosen tab and dragging along the row carries the indicator under the pointer (stretching a little past either end), and letting go chooses the tab it is nearest to, with the drag's speed handed to the spring. On touch, a sideways swipe across the panel (not one that starts in a field or in something that scrolls sideways) moves the panel and the indicator with the finger and, past a quarter of the width or with a flick, chooses the neighbouring tab; a vertical swipe still scrolls the page. Arrow keys, Home and End move focus and Enter or Space selects; a held arrow key jumps instead of queueing slides. Every tab shows a non-shrinking 16px icon and a label; the icons hide below 30rem.

### Segmented filters
The kind filter on Standards (All, Rules, Projects, Agent Profiles, with the rarer kinds behind a "More kinds" select), the status filter on Changes and the version choice when downloading a workflow configuration share one dense segmented row on the muted tone. The chosen option sits on one Review Ink-ringed tint that slides to the new segment (`motion-panel`); it is placed without motion on first paint, and it can be dragged to another segment like the tab indicator. Each row is a radio group with one tab stop, and the arrow keys, Home and End move the choice.

### Tool dock
The workflow editor's actions and its step palette are tool docks adapted from Kokonut UI's Tool Dock (`shared/ui/kokonut/tool-dock.tsx`). Each is a toolbar with one tab stop: the arrow keys (left and right along the action row and the palette), Home and End move along it, skipping hidden and disabled actions. One plate on the muted tone slides on a critically damped spring to the action under the pointer or keyboard focus (it appears in place and doesn't move under reduced motion). Actions show a tooltip in the shared tip style after 400ms, at once while moving along the dock, and on keyboard focus; it names the action and draws its shortcut as keycaps (Undo ⌘ Z, Command palette ⌘ K, Save draft ⌘ S, Keyboard shortcuts ?). Escape hides it. Every action keeps its name, `aria-keyshortcuts` and editor shortcut, and the narrow-screen Add step menu is the dock's flyout. The action row is framed (12px radius, surface, Control shadow); the step palette is a framed row (8px radius, surface, Control shadow) lying over the canvas's top left, so a wide workflow keeps the canvas's full width.

### Validation alert
The workflow editor's Validation panel is an inline alert adapted from Kokonut UI's Inline Alert. Its tone says whether anything blocks saving: Rejected Red while there are errors, Draft Amber for warnings only, and the Review Ink tint once nothing is found; the new tone wipes in across the old one from the start edge (no wipe under reduced motion). A round icon in the tone's ink swaps with a small blur, and one line under the heading rolls over to say where things stand ("Saving is blocked.", "Nothing blocks saving.", "No problems found."). The failed checks are listed under it, each a row that selects its step or connection, and fold away with Hide findings. Re-validate checks the draft again, reloading the approved Skills and Templates it is checked against; while it runs the icon turns into a spinner and the line reads "Checking the draft again…".

### Save status
The workflow editor's actions and the draft editor's Save row show one neutral pill adapted from Kokonut UI's Save Status: Editing while changes are being made, Unsaved changes after a short pause, Saving while the request runs, then Saved with a drawn check that settles into "Saved just now" and ages. It is empty while nothing has changed or been saved, and it is a polite status, so each word is announced. Saving and submitting for review also show a promise toast.

### Notices
A tinted block with a full 1px border and 13px text. Info notices use the Review Ink tint, warnings (such as "draft in review") use Draft Amber, and errors use Rejected Red.

### Diff
Before and after panes on the sidebar tone. Removed spans are struck through on Rejected Red and added spans are underlined on Approved Green, each led by a small outlined "Removed" or "Added" tag. Color is never the only cue. A legend sits above the fields, and a context line (summary, level, where the Rule applies) keeps the whole Rule in view. Content fields lead and identity fields trail. New items show only the proposed side.

### Workflow step node (signature)
A 192px card button on a dotted canvas, connected by 2px Field Border edges. It shows a 36px tonal icon square, the step number in eyebrow style, the step name and the preferred client. Hover and selected states switch to the Review Ink border and tint. A connection's condition label is a small surface chip with a hairline border that sits on its line where there is room, beside it where there isn't, and otherwise just clear of the cards with a dotted leader to the line; a loop's label sits on its run under the cards. Labels never cover a card, a handle or another label. The editor opens with the whole workflow fitted at 85–100%; one too wide for that opens at 85% from its first step with the minimap shown, and Fit view (⌘0) follows the same rule.

## Do's and Don'ts

### Do:
- **Do** use the CSS custom properties in `packages/web/src/style.css` for every color, size, radius, shadow and duration.
- **Do** keep controls 36px high (`--control-height`), rising to 44px on coarse pointers.
- **Do** show IDs, digests and source literally in monospace, and give truncated text a `title`.
- **Do** pair every status color with a text label ("Draft v2", "Rejected").
- **Do** mark the current item with the Review Ink tint and ink-blue text or icon.
- **Do** give every detail view the same heading: icon, title, literal key, then a row of badges led by an outlined kind badge.
- **Do** keep text contrast at 4.5:1 or more and borders, focus rings and indicators at 3:1 or more, in both themes.
- **Do** use the motion tokens only for responses to user actions, and remove all of it under `prefers-reduced-motion`:
  - `motion-fast` (140ms): hover, focus and press feedback, menu, popover and tooltip entry.
  - `motion-route` (160ms): the new page fading up 4px in the content area, a new tab panel fading in with an 8px slide in the direction of the change, and a list or table fading in once when it replaces its loading state. On a route change a click-through, inert picture of the old content fades out over the new page, so only the content cross-fades while the top bar and sidebar hold still, and a click made during the fade lands at once. (Route changes don't use the View Transitions API, which holds every click until it ends.)
  - `motion-panel` (220ms): the navigation sheet, the rail fold, the theme cross-fade, and the tab, filter and current-page indicators sliding between options. Indicators use a critically damped spring that settles in this time, never a bounce.
  - `motion-exit` (100ms): menus, popovers, tooltips, dialogs, the navigation sheet and the old page leaving. Exits are quicker than entries.
  - `motion-reveal` (420ms): the new theme spreading from the theme switch as a circle.
  - Component motion uses `motion/react` (`shared/ui/motion.tsx`): `LazyMotion` loads its features after first paint, and `MotionConfig reducedMotion="user"` removes movement under reduced motion.
  - Entries ease out on `motion-ease` (`cubic-bezier(.22, 1, .36, 1)`); exits ease in on `motion-ease-exit` (`cubic-bezier(.4, 0, 1, 1)`). Menus, popovers, tooltips and dialogs scale in from 97% at their anchor's origin.

### Don't:
- **Don't** use uppercase or letter-spaced labels anywhere, or put an eyebrow label above a heading.
- **Don't** draw a coloured bar down one side of a card, notice, row or nav item.
- **Don't** add a second accent, gradients or decorative color.
- **Don't** put shadows on nested elements, badges or rows.
- **Don't** introduce a radius other than 12px for panels and 8px for controls.
- **Don't** add subtitles under page titles, or a hero or big-number stats band in the console. The Dashboard summary reports counts as short sentences at section size, not as hero metrics.
- **Don't** hard-code hex values, or add a color without its dark-theme counterpart.
