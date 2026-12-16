---
name: Muster
description: An atelier for a team's AI-agent coding standards, authored by anyone and approved by review.
colors:
  canvas: "#e8ece6"
  surface: "#fcfdfb"
  sidebar: "#f6f8f4"
  surface-2: "#f0f3ee"
  surface-3: "#e3e9e0"
  surface-pressed: "#d6dfd2"
  ink: "#1c261f"
  ink-2: "#38443b"
  muted: "#536058"
  border: "#dce3d9"
  border-quiet: "#e8ede6"
  border-strong: "#b3bfb1"
  field-border: "#7a8679"
  field-line: "#c8d1c5"
  accent: "#7b2e66"
  accent-hover: "#682556"
  accent-pressed: "#57204a"
  accent-tint: "#f5e7f0"
  accent-ink: "#7b2e66"
  on-accent: "#ffffff"
  sage-tint: "#e1ebdc"
  sage-ink: "#2f4a35"
  success: "#2b683c"
  success-surface: "#e1f0e3"
  success-border: "#94bb9d"
  warning: "#784907"
  warning-surface: "#f7ead0"
  warning-border: "#cfae6e"
  danger: "#9f2b28"
  danger-surface: "#f8e4e1"
  danger-border: "#c0706a"
typography:
  title:
    fontFamily: "Bricolage Grotesque Variable, Figtree Variable, system-ui, sans-serif"
    fontSize: "clamp(1.5rem, 2.4vw, 1.875rem)"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  section:
    fontFamily: "Figtree Variable, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  reading:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.5
  meta:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: "Figtree Variable, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.25
  mono:
    fontFamily: "Fragment Mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Cascadia Mono, Consolas, Liberation Mono, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  radius: "1.375rem"
  radius-soft: "1rem"
  radius-control: "0.75rem"
  radius-chip: "0.5rem"
  radius-pill: "999px"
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
    padding: "0 1rem"
    height: "2.375rem"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-primary-active:
    backgroundColor: "{colors.accent-pressed}"
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-control}"
    padding: "0 1rem"
    height: "2.375rem"
  button-outline-hover:
    backgroundColor: "{colors.surface-2}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-control}"
    height: "2.375rem"
  button-danger:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.danger}"
    rounded: "{rounded.radius-control}"
    height: "2.375rem"
  button-disabled:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.muted}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-control}"
    padding: "0.5rem 0.75rem"
    height: "2.375rem"
  badge-approved:
    backgroundColor: "{colors.success-surface}"
    textColor: "{colors.success}"
    typography: "{typography.small}"
    rounded: "{rounded.radius-pill}"
    padding: "0.125rem 0.5rem"
  badge-draft:
    backgroundColor: "{colors.warning-surface}"
    textColor: "{colors.warning}"
    typography: "{typography.small}"
    rounded: "{rounded.radius-pill}"
    padding: "0.125rem 0.5rem"
  badge-rejected:
    backgroundColor: "{colors.danger-surface}"
    textColor: "{colors.danger}"
    typography: "{typography.small}"
    rounded: "{rounded.radius-pill}"
    padding: "0.125rem 0.5rem"
  badge-neutral:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.muted}"
    typography: "{typography.small}"
    rounded: "{rounded.radius-pill}"
    padding: "0.125rem 0.5rem"
  badge-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-2}"
    typography: "{typography.small}"
    rounded: "{rounded.radius-pill}"
    padding: "0.125rem 0.5rem"
  state-cell-approved:
    backgroundColor: "{colors.success-surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-soft}"
    padding: "{spacing.panel-padding}"
  state-cell-proposed:
    backgroundColor: "{colors.accent-tint}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-soft}"
    padding: "{spacing.panel-padding}"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius}"
    padding: "{spacing.panel-padding}"
  panel-drafts:
    backgroundColor: "{colors.accent-tint}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.radius}"
    padding: "{spacing.panel-padding}"
  panel-catalog:
    backgroundColor: "{colors.sage-tint}"
    textColor: "{colors.sage-ink}"
    rounded: "{rounded.radius}"
    padding: "{spacing.panel-padding}"
  nav-link-current:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-control}"
    padding: "0.25rem 0.75rem"
    height: "2.375rem"
  notice:
    backgroundColor: "{colors.accent-tint}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-soft}"
    padding: "0.75rem"
  notice-error:
    backgroundColor: "{colors.danger-surface}"
    textColor: "{colors.danger}"
  tab-tray:
    backgroundColor: "{colors.surface-3}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-soft}"
  tab-active:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.radius-control}"
    height: "2.375rem"
  workflow-node-agent:
    backgroundColor: "{colors.accent-tint}"
    textColor: "{colors.ink}"
    rounded: "{rounded.radius-soft}"
  workflow-node-gate:
    backgroundColor: "{colors.sage-tint}"
    textColor: "{colors.sage-ink}"
    rounded: "{rounded.radius-soft}"
---

# Design System: Muster

## Overview

**Creative North Star: "The Atelier"**

Muster's console is a quiet workshop for a team's standards. The ground is a sage stone, the cards are soft and rounded, and one fig plum marks what you can act on. Everything still reads like a reference you trust: the ID is the ID as stored, a version number means exactly that version, and every action says what it does and doesn't do. The warmth is in the surfaces and the motion, never in the copy.

The console remains a working tool: a 14px body and labels, 38px controls, a 4px spacing grid and lists that show many items per screen. Color is rationed. One plum accent means action, selection and focus. Three status hues mean approved, draft or rejected, and always carry a text label. A second family, tint, is allowed only when it names a kind of thing (see The Tint By Meaning Rule). Structure comes from rounded cards, tonal surfaces, white hairlines and soft green-tinted shadows.

Rejected: the generic SaaS card kit (gradient washes, identical cards with the same shadow everywhere, hero stats), tracked-out ALL-CAPS eyebrows above every heading, and decorative tint that means nothing.

**Key Characteristics:**
- Sage-stone ground, soft cards (22px), 16px soft surfaces, 12px controls, 8px chips, pill badges.
- One action color (Atelier Plum). Tint only by meaning: drafts take a plum tint, catalog and gates take sage.
- Soft green-tinted shadows. A plum glow appears only on the primary button and only in the light theme; the nav marker and the chosen segment are flat plum fills.
- Titles in Bricolage Grotesque, UI text in Figtree, IDs in Fragment Mono.
- Exact, literal identifiers in monospace that are never transformed.
- Sentence case everywhere, with no tracked capitals.
- One type scale (12, 14, 16, 20 and the page title), two weights (400, 600; 650 for Bricolage titles only) and one motion scale. Spring motion is kept for movement and removed under reduced motion.
- Light theme by default, plus a complete dark theme and a follow-the-system choice, switched from the top bar or the account menu (remembered in the browser).

## Colors

A sage-stone neutral field with a single fig plum for decisions. Sage is the second family and is used only as a tint. Status hues are muted and paired with tinted surfaces, so they inform without shouting. Values below are from `packages/web/src/style.css` (`:root` and `:root[data-theme="dark"]`).

### Neutrals
| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--canvas` | #e8ece6 | #111512 | page ground |
| `--surface` | #fcfdfb | #1b211d | cards, inputs, popovers |
| `--sidebar` | #f6f8f4 | #181d19 | the floating sidebar card |
| `--surface-2` | #f0f3ee | #222924 | search pill, row hover, muted fills |
| `--surface-3` | #e3e9e0 | #2b332d | trays, ghost hover |
| `--surface-raised` | #fcfdfb | #39433b | the raised option inside a tray |
| `--surface-pressed` | #d6dfd2 | #343d36 | pressed fills |
| `--ink` | #1c261f | #eaf0e9 | text and headings |
| `--ink-2` | #38443b | #c8d1c8 | secondary ink, nav links |
| `--muted` | #536058 | #a1ada3 | metadata, hints |
| `--border` | #dce3d9 | #2c352e | dividers |
| `--border-quiet` | #e8ede6 | #252d27 | row dividers |
| `--border-strong` | #b3bfb1 | #4b574d | stronger outlines |
| `--panel-border` | rgb(255 255 255 / 70%) | #28302a | card hairline |
| `--field-border` | #7a8679 | #67736a | input outlines |
| `--field-line` | #c8d1c5 | #3f4a41 | quiet edge of outline buttons |

Muted text keeps 4.5:1 on every surface it sits on. `field-border` keeps 3:1 against every surface a field sits on, including the sage-stone ground (3.19:1); `field-line` is the quiet edge of outline buttons and is not a boundary on its own.

### Accent and tint
| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--accent` | #7b2e66 | #e4a3d0 | primary, current item, focus |
| `--accent-hover` | #682556 | #edb8dd | hover |
| `--accent-pressed` | #57204a | #d98fc3 | pressed |
| `--accent-tint` | #f5e7f0 | #3a2334 | drafts and agent steps |
| `--accent-ink` | #7b2e66 (accent) | #e4a3d0 (accent) | plum text on tints |
| `--on-accent` | #ffffff | #2a0f22 | text on the accent |
| `--focus` | #7b2e66 (accent) | #e4a3d0 (accent) | focus ring |
| `--sage-tint` | #e1ebdc | #24342a | catalog summary, gates |
| `--sage-ink` | #2f4a35 | #b9d7bf | text on sage |

- **Atelier Plum** (`--accent`): the primary button, links, the current navigation item, the active tab indicator, focus rings and selected options.
- **Plum tint** (`--accent-tint`, text `--accent-ink`): drafts. The Dashboard's Your drafts panel, agent steps on the workflow canvas, informational notices and the highlighted option in menus.
- **Sage tint** (`--sage-tint`, text `--sage-ink`): the catalog. The "Reaching agents today" summary and gates on the canvas. The avatar is a decorative sage disc.

### Status
| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--success` | #2b683c | #86d19b | approved |
| `--success-surface` | #e1f0e3 | #1a2e20 |  |
| `--success-border` | #94bb9d | #3f7350 |  |
| `--warning` | #784907 | #ecbe6a | draft, open |
| `--warning-surface` | #f7ead0 | #33291a |  |
| `--warning-border` | #cfae6e | #84693a |  |
| `--danger` | #9f2b28 | #f39f96 | rejected, errors |
| `--danger-surface` | #f8e4e1 | #3b2220 |  |
| `--danger-border` | #c0706a | #b0625c |  |

Approved Green marks approved versions and active members. Draft Amber marks unapproved drafts and open Changes. Rejected Red marks rejected Changes, destructive actions, errors and disabled access.

### Canvas tokens
The workflow canvas scopes its own tokens on `.workflow-canvas` (`features/workflows/editor.css`), each with a dark override:

| Token | Light | Dark |
| --- | --- | --- |
| `--canvas-well` | #eef1ec | #141915 |
| `--canvas-dot` | #c3ccc0 | #2f382f |
| `--edge` | #7a877b | #5f6d61 |

### Named Rules
**The Meaningful Color Rule.** Color carries meaning or nothing at all. Atelier Plum marks what you can act on or what is selected. Green, amber and red only describe review state or errors (the "Local demo" marker is a neutral pill, not amber), and they always sit beside a text label.

**The Tint By Meaning Rule.** A tinted surface says what kind of thing it holds: plum tint for drafts and agent steps, sage tint for the catalog and gates. Tint is never decoration, never a third family, and tinted surfaces carry no shadow.

**The Two Themes Rule.** Every color is a token with a dark-theme counterpart under `:root[data-theme="dark"]`. Never hard-code a hex value in a component.

## Typography

**Title:** Bricolage Grotesque Variable (`@fontsource-variable/bricolage-grotesque`, opsz and wght axes), falling back to Figtree. It sets the page heading (`h1`), dialog and drawer titles and the brand name.
**Sans:** Figtree Variable (`@fontsource-variable/figtree`), falling back to system-ui. Friendly and legible at small sizes.
**Mono:** Fragment Mono (`@fontsource/fragment-mono`, 400), then the system monospace (ui-monospace, SFMono-Regular, Menlo, Monaco, Cascadia Mono, Consolas, Liberation Mono) so it never falls to Courier. It sets IDs, digests and JSON source exactly as stored.

All three faces are bundled with the console; nothing is requested from a font service.

### Hierarchy
- **Title** (Bricolage 650, clamp 24–30px, 1.2, −0.025em): the one page heading (`h1`). Page titles carry no subtitle. Dialog and drawer titles are 20px in the same face.
- **Section** (600, 16px, 1.2): panel and section headings (`h2`).
- **Body** (400, 14px, 1.5): default UI text.
- **Reading** (400, 16px, 1.5): text a person is writing or reading at length, such as editor fields and Rule bodies. On coarse pointers every field uses 16px.
- **Label** (600, 14px): field labels, buttons, navigation, table text.
- **Meta** (400, 12px): breadcrumbs, table headers, timestamps, hints.
- **Small** (600, 12px): badges and counts only.
- **Mono** (12px, 1.5): IDs, digests, JSON source and the CLI commands shown in the console.

The scale has five steps (12, 14, 16, 20 and the fluid title) and two weights (`--weight-regular` 400 for running text and quiet labels, `--weight-emphasis` 600 for everything emphasized), plus `--weight-title` 650 for Bricolage titles only. Weights are always set through these tokens, never as literal numbers. Nothing between them is introduced.

### Named Rules
**The Literal Source Rule.** IDs, keys, digests and source appear exactly as stored, in monospace when shown as code. Never uppercase, truncate without a title, or restyle an identifier.

**The Sentence Case Rule.** Headings, labels, nav group names, column headers and eyebrows use sentence case at normal tracking. There are no ALL-CAPS labels.

## Layout

A 60px top bar (`--topbar-height`), transparent on the canvas with no rule beneath it, sits over a single content column of up to 100rem. It holds the sidebar control and the breadcrumb on the left, and the workspace search button (⌘K), the "Local demo" marker, the dark-theme switch and the account menu on the right; every one of them fits a 320px screen, where the marker moves into the account menu. Gutters scale from 12px to 24px (`page-gutter`), and panels pad 12–20px (`panel-padding`). From 64rem up, a 13rem sidebar (`sidebar-width`) floats on the left as a rounded card inset 12px from the screen edge (`shell-inset`); it folds to a 60px icon rail (`rail-width`) and remembers that choice. Below 64rem it becomes a slide-in sheet opened from the top bar.

Spacing follows a 4px grid (`space-1` to `space-16`). Components mostly use 4, 8 and 12px internally and 16px between the blocks of a page. Layouts respond to their containers (`workspace`, `catalog`, `editor`, `review`) rather than only to the viewport:
- The Library docks into a list (18rem, up to 24rem on wide windows) beside the detail at 75rem of workspace width. Lists page ten rows at a time (the Library, Workflows and Changes).
- At the same 75rem, pages use two columns: Preview a Brief puts its form in a sticky 23rem column beside the results (Rules fill columns of at least 22rem); Members adds a 20rem "What each role can do" panel beside the table, whose Role, Access and Actions columns are only as wide as their content; Classification puts its form in a 22rem column left of the Group and Labels table (every group listed, an empty one saying "No labels yet"); Connect MCP puts the client setup in a 24rem column beside the tokens, in reading order (right of an admin's token panel, left of a member's assigned tokens), with Copy configuration under its steps. At 1280px windows these pages stay one column, and their skeletons take the same columns. Dashboard (two panels side by side under its summary), Changes, the Change review, New workflow and Submit drafts also use the extra width above that threshold.
- The workflow editor's canvas fills the window: it runs from its place on the page to the bottom of the window (never under 22rem), and Full screen hides the sidebar and top bar so the canvas takes the whole window.
- Diffs go side by side at 48rem of review width.
- The editor's two-column grids stack below 33–39rem.
- Changes table metadata folds under the title below 42rem.
- Every view must fit a 320px viewport without horizontal scroll.

**The Layout Skeleton Rule.** Every route has a skeleton drawn from its own layout classes (`routeSkeleton`), at the same columns and breakpoints as the page, so a loader never collapses to 0px and nothing jumps when the content lands. A new route or a new column ships with its skeleton.

Content is left-aligned. Primary actions sit at the right end of a page heading or of an editor's action bar.

## Elevation & Depth

Surfaces are soft and lifted. Cards float above the sage ground on shadows tinted from the green ink (`rgb(30 52 36)`), never black or grey, with a white hairline (`--panel-border`) that turns into a dark hairline in the dark theme. Dark shadows are plain and deep, with an inset top highlight on cards.

**Shadow Vocabulary:**
- **Raised** (`--elevation-raised`, `0 1px 2px rgb(30 52 36 / 5%), 0 14px 30px -18px rgb(30 52 36 / 22%)`): `.panel` cards, the floating sidebar, the Library and Workflows lists.
- **Control** (`--elevation-control`, `0 1px 2px rgb(30 52 36 / 6%)`): outline buttons, the raised option inside a tab tray and other small interactive elements. None in dark.
- **Recessed** (`--elevation-recessed`, `inset 0 1px 2px rgb(30 52 36 / 6%)`): the pressed state of outline, ghost and danger buttons.
- **Float** (`--elevation-float`, `0 1px 2px rgb(30 52 36 / 6%), 0 12px 28px -14px rgb(30 52 36 / 30%)`): select menus, the account menu, tooltips, workflow toolbars and the minimap.
- **Overlay** (`--elevation-overlay`, `0 1px 2px rgb(30 52 36 / 6%), 0 24px 50px -20px rgb(30 52 36 / 35%)`): dialogs, the navigation sheet and the workflow drawer, over a 42% green-black scrim (68% in dark).
- **Plum glow** (`--shadow-primary`, `0 1px 2px rgb(123 46 102 / 30%), 0 6px 14px -6px rgb(123 46 102 / 50%)`): the primary button only. `none` in dark. The nav marker and the chosen segment fill are plum too, and have no glow.
- **Node** (`--shadow-node`) and **selection halo** (`--shadow-sel`, a 4px plum ring at 16% plus a plum drop): workflow nodes, scoped to the canvas.

### Named Rules
**The One Lift Per Layer Rule.** Raised is for top-level cards and the sidebar, Control is for small interactive elements, Float and Overlay are for floating layers. Don't put a shadow on badges, rows or anything nested inside a card.

**The Plum Glow Rule.** Plum light is reserved for the one primary button in a view. No other element glows: the current nav item and the chosen segment are flat plum fills, and tinted panels carry no shadow at all. A screen with segmented filters still shows one glow.

## Shapes

Radii come in four sizes plus pills. Cards (`radius`, 22px): panels, the floating sidebar, lists, the canvas and the drawer. Soft surfaces (`radius-soft`, 16px): trays, notices, menus and popups, canvas toolbars, workflow nodes and state cells. Controls (`radius-control`, 12px): buttons, inputs, nav links, tray options and their sliding indicator, code blocks and diff panes. Chips (`radius-chip`, 8px): keycaps and the marks inside a diff. Badges, the search field and count chips are pills (`radius-pill`, 999px), and the avatar is round. Borders are 1px and always run all the way round. Never draw a coloured bar down one side of a rounded box. A 2px line (`rule-emphasis`) is kept for the active tab underline and workflow edges only. A framed empty state is a panel with a quiet border.

## Components

### Buttons
Sentence-case commands with an icon before the label, 12px radius, 16px side padding.
- **Primary:** Atelier Plum fill, white label (dark label on the lighter plum in dark), Plum glow. It darkens and lifts 1px on hover (not under reduced motion); when pressed it darkens further and loses the glow. Use one per view.
- **Outline:** a surface fill with a Field Line edge and the Control shadow, used for secondary commands. Surface 2 fill on hover, recessed when pressed.
- **Ghost:** transparent, used for icon buttons and tertiary actions in toolbars.
- **Danger:** a surface fill with a red outline and red text, used for destructive actions, which always confirm in a dialog or by a hold (see Hold to confirm).
- **Sizes:** 38px high (44px on coarse pointers); the icon size is a 38px square. Colour, border and shadow ease over `motion-fast` (140ms) on `motion-ease-out`; the 1px lift moves on the spring over `motion-lift` (260ms).
- **Disabled:** Surface 2 fill and muted text, with no shadow and no pointer events.
- **Focus:** a 2px plum outline (`--focus`, the lighter plum ink in dark) at a 2px offset, inset (−1px) on fields.

### Badges
Small 12px semibold pills (999px radius, 8px side padding) on soft tinted fills with no border, in tabular numerals so a column of versions ("Approved v12", "Draft v12 · in review") keeps its width, from one `Badge` primitive with variants: `success` (Approved), `warning` (Draft; `review` looks the same and marks a version waiting for review), `danger` (Rejected), `secondary` (Neutral: "Not approved", provider names) and `outline` (New, Superseded, Admin, a token's expiry, classification labels), which alone keeps a hairline border. Detail headers carry no kind badge; the heading icon already says the kind. On the sage "Reaching agents today" cell the Approved pill sits on the surface with a sage border, since a pill the colour of its cell would vanish. Text keeps 4.5:1 on its fill in both themes. Badges always carry their meaning in text, such as "Draft v2" or "Approved v1".

### Inputs and selects
A surface fill with a 1px Field Border and 12px radius, 38px high (textareas grow), and 14px text (16px in the editor and on touch). The label sits above in label type and the hint below in 12px muted. Focus switches the border to Atelier Plum. When disabled, the fill is muted, the text is muted, and the cursor is not-allowed. Selects use the same trigger with a chevron, and their menus are 16px-radius Float overlays where the selected option is shown in Atelier Plum.

### Navigation
A floating sidebar card (22px radius, white hairline, Raised shadow) on the sidebar tone, inset 12px from the screen. The brand name is set in the title face, with no divider under it. Below it, the primary links (Dashboard, Standards, Changes, Workflows) sit in an unlabelled group, then sentence-case groups (12px muted labels): Setup (Connect MCP) for members, and Administration (Members, Classification, and Connect MCP, where admins issue MCP Tokens) for admins. Links are 38px high with a 12px radius, 16px muted icons and Ink 2 text, inset by `--link-inset` (half of what the control height leaves around a 16px icon, 11px), so each icon sits in a square that stays put when the sidebar folds to the rail; hover fills with Surface 3. The current link is filled with Atelier Plum, with white text and icon and no glow. The fill is one marker that slides to the link you choose (`motion-panel`). Changes shows a small plum-tint pill with the count of open Changes the reviewer can act on (inverted on the current item). There is no footer.

- **Rail:** from 64rem, the sidebar control at the start of the top bar folds the sidebar to icons and back (`Collapse sidebar` / `Expand sidebar`, with `aria-expanded`). Icons keep their position while the column narrows and the labels fade; the labels stay in the accessibility tree and appear as tooltips on hover and focus. Group labels become hairlines, and the review count moves onto the icon's corner.
- **Sheet:** on narrow screens the same navigation opens in a sheet that slides in from the left.
- **Tooltips:** small inverted labels (Ink fill, Surface text) with the Overlay shadow, for icon-only controls only. They never carry information the control's own name lacks.

### Top bar and account menu
The top bar is transparent on the canvas. Its controls are adapted from Kokonut UI (`shared/ui/kokonut/`, each file credits its source).
- **Theme switch** (`Dark theme`, pressed when dark) flips light and dark in one click. Its sun folds into a moon (the rays retract one after another while a bite slides over the disc), and the new theme spreads from the button as a growing circle (`motion-reveal`). Under reduced motion it switches at once.
- **Workspace search** is a pill on Surface 2 (`Search workspace`, 15rem wide) that draws its shortcut as keycaps on the surface; the caps sink while their keys are held. Below 40rem of workspace width it folds to an icon button and the caps hide; they also hide on coarse pointers.
- **Account menu** opens from a 28px round avatar button on the sage tint (`Account`) at the right end. The panel sits over its trigger and grows out of the avatar's own rectangle (a clip that opens on `motion-panel` and folds back on `motion-exit`), then its body fades in. It shows the email and role, a Theme row (Light, Dark, System as one segmented choice whose plum fill slides to the chosen option; System follows `prefers-color-scheme` until changed), and End demo session in a demo. Menus share the select menu's look: 16px-radius Float overlays and plum tint for the highlighted option. The "Local demo" marker is a neutral Surface 2 pill with a dot.

### Workspace search
⌘K (Ctrl+K elsewhere) or the top bar's search button opens one palette dialog: a combobox over a grouped listbox of pages, the New draft action and approved standards found by the catalog API as you type (keys shown literally in monospace; drafts never appear). Matched letters are bold, a Recent group leads before anything is typed, and the list's height springs to fit its results. It only navigates. The workflow editor keeps its own ⌘K palette, so the workspace one stays closed on that screen and whenever another dialog is open.

### Dashboard summary
Under the Dashboard heading, one panel split into three short reports with hairline dividers: Review queue (open Changes, and how many await your review or were submitted by you), Reaching agents today (the approved count and the three most common kinds, workflows excluded) and Workflows (approved, in review and drafts). Each report is a muted label with no icon, one count sentence at section size with tabular numerals, one muted detail line and an Ink link with a 14px chevron that turns plum on hover (View open changes, View all standards, View workflows); the link stretches over the report, so the whole report opens its page. Counts come from the existing list APIs; a report shows a skeleton line while it loads and says so when its data can't load. Reaching agents today sits on the sage tint with sage-ink text and carries no shadow.
- **Reviewer lead:** when Changes by others wait, the Review queue value reads "6 awaiting your review" at 20px (`--text-hero`) with "N open in total" beneath, and the page heading's primary action is "Review 6 changes" (to the Open tab), with New draft as an outline button. Members, and reviewers with nothing waiting, keep New draft as the primary.
- **Narrow:** below 44rem of workspace width each report is one 56px row: label left, value right, then the chevron; the detail line and the link text are hidden (the link keeps its name for assistive tech). For reviewers the personal panels come before the summary.

### State strip and version state
Two shared components (`shared/standards/version-state.tsx`) tell the approved-versus-proposed story the same way on every screen, with every word in `version-copy.ts`. **VersionState** is two slots: an approved badge (`Approved v1`, or `Not approved` as a neutral badge), then a draft badge (`Draft v2`, `Draft v2 · in review`). The draft slot stays in place when empty so columns of them line up; it is used in the Library and Workflows lists and headings. **StateStrip** sits under an item's title: two cells (16px radius, panel padding) side by side, stacked below 40rem of workspace width. The sage-green cell (`success-surface`, "Reaching agents today") holds the approved badge, a summary and a View approved text link, or "Nothing reaches agents yet" when nothing is approved. The plum-tint cell ("Proposed") holds the draft badge, the fields it changes, a note about saving and the actions that act on the draft (Open the Change, submit), with 20px between its links. The strip ends with its two cells: the version history switch (**HistorySwitch**, "Version history (2)") sits with what it swaps, at the end of the editor's tab row outside the tray, or at the top right of the read-only source panel. On an item page the two badges are polite live regions, so an approval or a review found is announced, while the field list and notes stay quiet as the author types. A version page that isn't the approved version links to it as "View approved v1". The tint says the side; the heading and badge say the state, so color is never the only cue. A rail beside the editor appears only when it holds something (the submit step or a Project's "Used by this Project"); otherwise the editor takes the full width.

### Change marker
A small dot in the tab label’s own color (`.tab-change-dot`, `currentColor`) after an editor tab's label when a field in that tab differs from the approved version. The dot is decorative; the tab's accessible name adds ", has changes", and a muted line under the tabs lists the changed fields ("Changed from approved v2: …"). It marks where to look; the Diff holds the full comparison.

### Dashboard personal panels
Under the summary, "Waiting for your review" (maintainers and admins: open Changes by others, newest first, five at most) and "Your drafts" (unsubmitted drafts, five at most, with a Submit drafts link) are flush panels of linked rows ("Your drafts" sits on the plum tint with plum-ink text, no border and no shadow; "Waiting for your review" stays on the surface), side by side when the workspace is at least 44rem wide and both have rows, stacked otherwise. An empty one is a 56px untinted strip with a plain sentence. From 75rem of workspace width the Dashboard always has two columns under the summary: a reviewer's Waiting for your review beside Recently decided, with Your drafts across both under them; a member's Your changes beside Your drafts, where an empty drafts strip stays in the right column, so nothing changes place when the drafts load.

Below them, one flush panel of linked rows with a status badge, five at most; the badges share one column right after the widest title, not the panel's far edge, and the panel's skeleton holds all five rows. Reviewers get "Recently decided": approved and rejected Changes, latest decision first, each dated by its decision ("Decided Dec 15", from the Change's `reviewedAt`), with View all changes opening the All tab. Members get "Your changes": their own Changes in any status, newest first, with View all yours opening the Yours tab.

### Toasts
Requests that change something (approve, reject, save permissions, revoke an MCP token) show one toast that follows the request: a muted ring spins while it runs, closes, then draws a check (Approved Green) or a bang (Rejected Red) as the title rolls over to the outcome. Toasts stack in the bottom corner on the Overlay shadow, fan out on hover or focus, dismiss with their button, Escape or a swipe, and a success leaves after 5 seconds unless the pointer, focus or a hidden tab holds it. One polite status region (`Notifications`) announces them. When a page already reports a failure in place, its toast leaves quietly instead of repeating the error.

### Hold to confirm
Irreversible actions outside the editors (revoke an MCP token, disable a member's access) confirm by holding a danger button instead of a dialog: the fill tracks the hold (1.2 seconds), drains back after an early release, and a completed hold turns the button solid Rejected Red with a drawn check. The keyboard path is holding Enter or Space; the button's description says so, and its accessible name stays the idle label (`Hold to revoke Laptop`). A hold that isn't the row's main job waits behind a step: a Members row shows its role at rest and a ghost "Disable access…" in Rejected Red text, which reveals the warning, the hold (focused) and Cancel in place; a disabled member's row offers an outline "Restore access" instead. A role change is a permission change, so it isn't optimistic: a chosen role shows "Save role" beside it, and the row's role follows only once the server confirms.

### Empty states and loading
Empty lists use one plain `EmptyState` (`shared/ui/kokonut/empty-state.tsx`), on every list including Workflows: a title that is a sentence ending in a period ("No standards yet."), in body size and semibold, an optional line of context in muted label size (22rem at most) and, when there is one, the real action that fills the list (New draft, Show all changes, Choose a recipient), all centred. A first-run list offers the action that fills it (primary New draft on the Library and Submit drafts, New workflow on Workflows), and the page heading's own New draft or New workflow steps aside meanwhile, so the page has one primary. A refused Classification label says which label and group it was ("“logging” wasn’t added to Tags."). A screen offers one clear action at a time: while Standards or Workflows shows its empty result, that result's Clear search or Clear filters is the only one, and the toolbar's Clear and the search field's clear button step aside. Framed, it is a panel with a quiet border; inside a panel it drops its own frame (`framed={false}`). There is no illustration. A page or section that is loading shows its own shape, never a spinner: skeleton bars laid out in the page's classes (`shared/ui/skeletons.tsx`), each in the line box of the text it stands in for and never narrower than 24px, under the page's real heading and intro. An item shows its heading, the two state cells and the editor with its tab tray; a Change its diff beside its review; a workflow its action bar over the canvas well; Members its table with three rows; Preview a Brief its form and its results panel; Submit drafts its list and submit bar; Classification its Group and Labels table; Connect MCP its token rows; a duplicated workflow its name step; and a short list inside a section, such as a Project's usage, two skeleton records (`Loading`), so a panel never holds a card with its own shadow. While a page's code loads, the same skeleton stands in the content area (`routeSkeleton`), so a first visit shows one loading state. Label pickers show their fields or checkbox rows, and the Library's Stack row holds its tray in place while the labels load, so the toolbar doesn't move. The shapes are hidden from assistive tech, their region is marked busy and a status line says what is loading (`Loading item…`); under reduced motion they hold still, and the content fades in where its shape was. The Changes list shows its status filter at once, with a skeleton for each count, over six skeleton rows at the table's row height. While the session loads, after 200ms, the shell's frame appears (the sidebar card with the brand and five link lines, and the top bar with the search pill's shape) around an empty content area. After an add, issue or revoke, a list that has already shown stays in place, marked busy, until the reloaded one lands; it never falls back to its skeleton. A Classification label shows in its group the moment it is added, at 60% opacity until the server confirms it, and comes back out, with its text back in the field, if the server refuses it. Page intros under a heading use one style, `.page-note` (body size, muted, 60ch at most, 8px under the h1).

### Search field
Search runs as you type, 300ms after the last key, and Enter searches at once; there is no search button. A leading icon turns into a quiet spinner while results are pending, a clear button (`Clear search`) appears once the field has text (unless the page's empty result already offers the clear action), and a `/` key hint shows the shortcut on pointer devices. While a new search loads, the previous results stay in place at 60% opacity instead of disappearing; a first load shows skeleton rows in the list's own frame, so results don't move the page.

### Panels and tables
`.panel` is a surface card with a white hairline (`--panel-border`), 22px radius and the Raised shadow. Tables sit flush inside one panel: a 12px header on the sidebar tone, 14px rows at least 52px tall divided by the quiet border (the row's `block-size`, which a table row treats as a minimum; a table stacked into cards on a narrow screen resets it to `auto` with a 52px `min-block-size`), row hover on Surface 2, and tabular numerals for dates and counts.

**List dates.** Rows show a short date from `listDate` (`shared/text.ts`): "Dec 15" in the current year and "Dec 15, 2025" otherwise, in tabular numerals (`.list-date`, `ListDate`). The full timestamp is the element's `title`.

**Linked rows.** A row that opens something (Changes, the Dashboard's panels, Workflows, the Library) is one click target. It keeps one accessible link, named by the title alone; the link stretches over the whole row, so any point of the row opens it. List titles are Ink and semibold with no underline; the row's hover fill, a Surface Pressed fill and a 2px plum focus ring inset on the row say it is clickable. Controls inside a row (the Workflows actions menu) sit above the stretched link. Links inside prose and notices keep their underline.

### Catalog record (signature)
The Library list is the manual's index. Each row shows a 32px tonal icon square with a per-kind icon (Rule, Project or Agent Profile), the ID or summary in label weight with the kind beneath it, the VersionState pair (an approved badge, then a draft badge), and a trailing chevron at the row's end that appears only on the hovered, focused or current row (touch screens show it on every row). The name column stops at 48rem, so on a wide list the badges stay near the names. Hover tints the row with Surface 2. The current row gets the plum tint, and its icon square turns white with a plum icon. Docked beside a detail, rows drop the icon and labels to stay compact.

### Linked standards
The item page's "What agents get with it" and "Used by" blocks sit in the usage rail as quiet lists (`.linked-usage`): each entry is a linked title with an approval badge on one line and its key in mono beneath. An entry agents won't get carries a "Not approved" badge and a plain note, never a status color alone. The editors' link fields ("Rules to follow first", "Output format", "Skills") reuse the workflow step's checkbox list (`.item-choices`), scrolling inside 18rem when a workspace holds many items.

### Editor tabs
A segmented control, a borderless Surface 3 tray (16px radius) holding 12px-radius options, built on the shared smooth tabs component (`shared/ui/smooth-tabs.tsx`, adapted from Kokonut UI's Swipe Tabs). The active tab is raised on Surface Raised with the Control shadow and a slim plum underline; that raised surface is one indicator that slides to the chosen tab on a critically damped spring (`motion-panel`) and passes behind the other labels. A newly chosen panel fades in with a small slide in the direction of the change; the old panel leaves at once, so a field never exists twice. The indicator is drawn from a fractional tab position, so it can also be dragged: pressing the chosen tab and dragging along the row carries the indicator under the pointer (stretching a little past either end), and letting go chooses the tab it is nearest to, with the drag's speed handed to the spring. On touch, a sideways swipe across the panel (not one that starts in a field or in something that scrolls sideways) moves the panel and the indicator with the finger and, past a quarter of the width or with a flick, chooses the neighbouring tab; a vertical swipe still scrolls the page. Arrow keys, Home and End move focus and Enter or Space selects; a held arrow key jumps instead of queueing slides. Tabs are text labels only (Content, Details, Scope, JSON), with no icon; a tab whose fields differ from approved adds the change marker.

### Segmented filters
The kind filter on the Library (All, Rules, Projects, Agent Profiles, with the rarer kinds, Commands among them, behind a "More kinds" select), the Stack row, the Status filter on the Library and Workflows (All, Draft, In review, Approved), the status filter on Changes, the kind tray on New draft, Rules | Brief on the Brief preview and the version choice when downloading a workflow configuration share one dense segmented row on the Surface 3 tray. The chosen option sits on one flat plum fill (white text, no glow, since only the primary button glows; at least 3:1 against the tray) that slides to the new segment (`motion-panel`); it is placed without motion on first paint, and it can be dragged to another segment like the tab indicator. Each row is a radio group with one tab stop, and the arrow keys, Home and End move the choice. A filter used less often waits behind "Add filter" (Classification labels on Standards, Providers on Workflows), and every active one shows as a removable outline chip in the filter row, so a filter is never hidden. The one exception is the stack the Stack row shows as chosen, which isn't repeated as a chip. Providers apply as they are ticked; there is nothing to apply.

The **Stack row** sits after Add filter when Classification is on: a radio group named Stack with All stacks and one segment per registered Tech stack label, each with its icon and its display name ("typescript" reads "TypeScript"; the address and filter keep the stored label). Label chips and the Add filter options use the same names, while Classification lists the stored labels as they are. It picks one stack, and it is absent when no Tech stack labels exist. With a stack chosen and no kind, results are grouped by kind under section headings that read "Rules · 10" (the count of the whole group across pages), in the order Rules, Skills, Templates, Commands, then the other kinds; a chosen kind brings back the single list. The Rule editor's Scope tab offers "Add label" when a `when.stacks` value matches a Tech stack label the Rule doesn't carry; it never changes `when`.

### Tool dock
The workflow editor's actions and its step palette are tool docks adapted from Kokonut UI's Tool Dock (`shared/ui/kokonut/tool-dock.tsx`). Each is a toolbar with one tab stop: the arrow keys (left and right along the action row and the palette), Home and End move along it, skipping hidden and disabled actions. One plate on the Surface 3 tone slides on a critically damped spring to the action under the pointer or keyboard focus (it appears in place and doesn't move under reduced motion). Actions show a tooltip in the shared tip style after 400ms, at once while moving along the dock, and on keyboard focus; it names the action and draws its shortcut as keycaps (Undo ⌘ Z, Command palette ⌘ K, Save draft ⌘ S, Keyboard shortcuts ?). Escape hides it. Every action keeps its name, `aria-keyshortcuts` and editor shortcut, and the narrow-screen Add step menu is the dock's flyout. The action row and the step palette are framed rows (16px radius, white hairline, Float shadow) lying over the canvas's top left, so a wide workflow keeps the canvas's full width.

### Validation alert
The workflow editor's Validation panel is an inline alert adapted from Kokonut UI's Inline Alert. Its tone says whether anything blocks saving: Rejected Red while there are errors, Draft Amber for warnings only, and the plum tint once nothing is found; the new tone wipes in across the old one from the start edge (no wipe under reduced motion). A round icon in the tone's ink swaps with a small blur, and one line under the heading rolls over to say where things stand ("Saving is blocked.", "Nothing blocks saving.", "No problems found."). In the editor the alert lives in the action toolbar as a status: a glyph and the same line, with the error count as the Show findings or Hide findings toggle that drops the Findings list under the toolbar. The failed checks are listed there, each a row that selects its step or connection; Escape, a press outside or choosing a finding closes the list. Re-validate checks the draft again, reloading the approved Skills and Templates it is checked against; while it runs the icon turns into a spinner and the line reads "Checking the draft again…".

### Save status
The workflow editor's actions and the draft editor's Save row show one neutral pill adapted from Kokonut UI's Save Status: Editing while changes are being made, Unsaved changes after a short pause, Saving while the request runs, then Saved with a drawn check that settles into "Saved just now" and ages. It is empty while nothing has changed or been saved, and it is a polite status, so each word is announced. Saving and submitting for review also show a promise toast.

### Notices
A tinted block (16px radius) with a full 1px border and 14px text. Info notices use the plum tint, warnings (such as "draft in review") use Draft Amber, and errors use Rejected Red.

### Diff
Approved and proposed panes side by side, the approved side on the sage tint and the proposed side on the plum tint, each headed by its version: "Approved v1" against "Proposed v2" while the Change is open, and "Previously approved v1" against "Approved v2" once it is approved. Removed spans are struck through on Rejected Red and added spans are underlined on Approved Green, each led by a small outlined "Removed" or "Added" tag. Color is never the only cue. A legend sits above the fields, and a context line (summary, level, where the Rule applies) keeps the whole Rule in view. Content fields lead and identity fields trail. New items show only the proposed side.

### Workflow canvas and step node (signature)
The canvas is a 22px card with a white hairline on the sage well (`--canvas-well`), dotted in `--canvas-dot`, with edges 2px in `--edge`; loop edges are dashed with round caps. A step is a 208px (13rem) card button (16px radius, Node shadow) showing a 38px icon square on the surface, the step number in eyebrow style, the step name and the preferred client. Tint says what the step is: agent steps sit on the plum tint with a plum-ink icon, gates on the sage tint with a sage-ink icon, checks on the surface. Hover lifts the card 2px (not under reduced motion); selected cards take a plum border and the selection halo. Toolbars, view controls and the minimap are 16px framed rows with the Float shadow. A connection's condition label is a small surface pill with a hairline border that sits on its line where there is room, beside it where there isn't, and otherwise just clear of the cards with a dotted leader to the line; a loop's label sits on its run under the cards. Labels never cover a card, a handle or another label. The canvas fills the window below the page heading; Full screen (button, F, Esc to leave) hides the sidebar and top bar, floats the action toolbar over the canvas and hides the minimap, and fitting keeps steps clear of the toolbar and minimap. The editor opens with the whole workflow fitted at 85–100%; one too wide for that opens at 85% from its first step with the minimap shown, and Fit view (⌘0) follows the same rule. The step drawer is a 22px card on the Overlay shadow, titled in the title face. It leads with the basics (label, ID, type, provider, model and effort, Instructions, Agent Profile); "Skills, Templates and assets" and "Inputs and outputs" wait in two quiet folds whose triggers say in muted text what is set inside ("1 Skill · 1 Template", "plan → patch"). Choosing a validation finding about a folded field opens its fold and focuses the field.

## Do's and Don'ts

### Do:
- **Do** use the CSS custom properties in `packages/web/src/style.css` (and the canvas tokens in `features/workflows/editor.css`) for every color, size, radius, shadow and duration.
- **Do** give every route a layout skeleton, never a spinner, and add its columns to the skeleton when a page gains them.
- **Do** keep controls 38px high (`--control-height`), rising to 44px on coarse pointers.
- **Do** show IDs, digests and source literally in monospace, and give truncated text a `title`.
- **Do** pair every status color with a text label ("Draft v2", "Rejected").
- **Do** mark the current item with plum: a flat plum fill on the nav item, plum tint and text elsewhere.
- **Do** tint only by meaning: plum tint for drafts and agent steps, sage tint for the catalog and gates.
- **Do** use the radii by role: 22px cards, 16px soft surfaces (trays, notices, menus, workflow nodes, state cells), 12px controls and tray options, 8px chips, pills for badges.
- **Do** use soft green-tinted shadows, and the plum glow only on the primary button.
- **Do** give every detail view the same heading: icon, title, literal key, and only the badges that say a state (such as a Change's status). No kind badge: the icon says the kind.
- **Do** keep text contrast at 4.5:1 or more and borders, focus rings and indicators at 3:1 or more, in both themes.
- **Do** use the motion tokens only for responses to user actions, and remove all of it under `prefers-reduced-motion`:
  - `motion-fast` (140ms): hover, focus and press feedback (color, background, border and shadow ease on `motion-ease-out`), menu, popover and tooltip entry.
  - `motion-route` (160ms): the new page fading up 4px in the content area, a new tab panel fading in with an 8px slide in the direction of the change, and a list, table or detail page fading in once when it replaces its loading state. On a route change a click-through, inert picture of the old content fades out over the new page, so only the content cross-fades while the top bar and sidebar hold still, and a click made during the fade lands at once. (Route changes don't use the View Transitions API, which holds every click until it ends.)
  - `motion-panel` (220ms): the navigation sheet, the rail fold, the theme cross-fade, and the tab, filter and current-page indicators sliding between options. Indicators use a critically damped spring that settles in this time, never a bounce.
  - `motion-lift` (260ms): the 1px primary lift and card hover lifts (translate, on the spring).
  - `motion-exit` (100ms): menus, popovers, tooltips, dialogs, the navigation sheet and the old page leaving. Exits are quicker than entries.
  - `motion-reveal` (420ms): the new theme spreading from the theme switch as a circle.
  - Component motion uses `motion/react` (`shared/ui/motion.tsx`): `LazyMotion` loads its features after first paint, and `MotionConfig reducedMotion="user"` removes movement under reduced motion.
  - Color and shadow changes ease on `motion-ease-out` (`cubic-bezier(.2, 0, 0, 1)`). The spring-like `motion-ease` (`cubic-bezier(.34, 1.36, .64, 1)`, a slight overshoot) is kept for movement only: `translate` and shared-layout (`layoutId`) indicators. Exits ease in on `motion-ease-exit` (`cubic-bezier(.4, 0, 1, 1)`). Menus, popovers, tooltips and dialogs scale in from 97% at their anchor's origin.

### Don't:
- **Don't** use uppercase or letter-spaced labels anywhere, or put an eyebrow label above a heading.
- **Don't** draw a coloured bar down one side of a card, notice, row or nav item.
- **Don't** add a second accent, gradients or decorative color. Tint carries meaning or it is not used.
- **Don't** put shadows on nested elements, badges, rows or tinted panels, or let any element but the primary button glow. The nav marker and the chosen segment do not glow.
- **Don't** introduce a radius outside the set: 22px, 16px, 12px, 8px and pills. The round avatar (50%) is the one other shape.
- **Don't** add subtitles under page titles, or a hero or big-number stats band in the console. The Dashboard summary reports counts as short sentences at section size, not as hero metrics.
- **Don't** hard-code hex values, or add a color without its dark-theme counterpart.
- **Don't** keep spring motion under reduced motion.
- **Don't** add a type size or weight outside the scale (12, 14, 16, 20, title; 400, 600, and 650 on Bricolage titles), or ease a color change on the spring.
