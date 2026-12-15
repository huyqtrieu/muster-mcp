# Atelier: the console's new visual world

Date: 2026-12-14
Status: approved (the user chose the Atelier comp on 2026-12-14 out of three directions)

## Intent

The user finds the console rough and stiff ("thô và cứng"). After a softening pass they asked for a redesign and chose
**Atelier**, a warm studio with tinted surfaces and rounded geometry, from three comps. This replaces the visual world
"The Field Manual" across the whole console. Product truth, content, copy, behaviour and accessibility stay as they are.

## The approved comp

`docs/superpowers/specs/atelier/comp.html` (open it in a browser; the black bar switches Dashboard, Standards and the
workflow editor, light and dark; `?screen=dashboard|standards|editor&theme=light|dark`). Screenshots sit beside it. The comp
is the visual contract for colour, type, radius, elevation, motion and shell; its content is illustrative, the app's real
screens and copy win.

## C. warm-studio: "Atelier", a warm studio with tinted surfaces and rounded geometry

**Idea.** A workshop table: a sage-stone ground, with a floating rounded sidebar card and canvas card on it. Each panel takes a different tint by what it holds: the review queue is white, the catalog sage, and your drafts plum. One deep plum accent fills the current nav item and the primary action. The geometry is round and friendly, and hover has a little spring.

**Palette, light / dark**

| Role | Light | Dark |
| --- | --- | --- |
| Ground (sage stone) | #e8ece6 | #111512 |
| Card / surface | #fcfdfb (sidebar #f6f8f4) | #1b211d (sidebar #181d19) |
| Ink | #1c261f | #eaf0e9 |
| Muted | #536058 | #a1ada3 |
| Fig plum (accent) | #7b2e66 (text #72295e, tint #f5e7f0) | #e4a3d0 (text #ebb5db, tint #3a2334) |
| Sage tint (gates, catalog) | #e1ebdc / ink #2f4a35 | #24342a / ink #b9d7bf |

**Type.** Bricolage Grotesque 650–700 for page titles and the drawer title only, at 30px. Figtree for UI at 14 / 13.5 / 12.5px, with 600 on buttons. Fragment Mono for IDs.

**Radius and elevation.**
- Radii: cards 22px, controls 12px, nodes 18px, pills for badges, search and filter buttons.
- Shadows are soft and tinted green, never grey-black. The plum primary and plum current nav item carry a plum glow.
- The tinted panels (catalog, drafts) have no shadow, so only the white cards lift.

**Density.** Medium. Controls are 38px and table rows about 65px.

**Motion.** Lively but brief: 260ms on cubic-bezier(.34,1.36,.64,1), with a slight overshoot. Buttons and nodes lift 1–2px on hover, the nav pill springs to the new item, and the effort segment slides. All of it turns off under `prefers-reduced-motion`.

**Why it fits Muster.** It makes "anyone can propose" feel welcoming, and it has the most personality and warmth. Tinting by kind helps people find their way: the sage gates, where a person approves, read differently from the plum agent steps.

**Trade-offs.** It is the most decorative, so it risks the "strangeness without purpose" failure in a tool used every day. The plum-filled current nav item is loud next to the plum primary button. Plum sits fairly near the rejected red, so the status labels matter. Tinted panels must stay tied to meaning, or they become the "identical SaaS cards" this brief rules out.

---



## Goals

- Every token in `packages/web/src/style.css` (and the Tailwind theme mapping) takes the Atelier values above, light and
  dark. The comp's CSS variables block is the source for exact values (`--bg`, `--surface`, `--surface-2`, `--surface-3`,
  `--ink`, `--ink-2`, `--muted`, `--line`, `--field-line`, `--accent*`, `--primary-*`, `--ok/warn/bad(-bg)`, shadows, motion).
- Fonts: Bricolage Grotesque (page titles and drawer titles only), Figtree (all UI), Fragment Mono (IDs, code), self-hosted
  through @fontsource packages, replacing Inter. No request to Google Fonts at runtime.
- Shell: a floating rounded sidebar card on the sage ground, the current nav item filled plum with its glow (dark: no glow),
  count pills, a pill search field, the brand set in the title face.
- Components: plum primary button with glow and a 1px hover lift; outline and ghost buttons on the new surfaces; pill
  badges; 12px controls; 22px cards; the kind/segment control as a tray with raised options; tables in 22px cards.
- Tinting by meaning, never decoration: on the Dashboard "Your drafts" sits on the plum tint and the approved-standards
  summary on the sage tint, both without shadow; review-queue and recent-changes panels stay white cards. On the workflow
  canvas, gates (where a person decides) are sage and agent steps plum-tinted; the canvas is a 22px card with a dot grid.
- Motion: 260ms on cubic-bezier(.34,1.36,.64,1) for lifts, the nav indicator and segment sliders; everything off under
  `prefers-reduced-motion`.

## Non-goals

- Layout or flow changes beyond the shell; new features; copy changes (except where a component's old wording was tied
  to the old look, which should not occur).
- Changing review-state colour meaning: green, amber and red stay review state only, always with a text label.

## Constraints

- AGENTS.md accessibility floor still holds and its tests must pass: visible focus, 4.5:1 text and 3:1 UI contrast in
  both themes, reduced motion, no horizontal scroll at 320px.
- One accent (fig plum). Plum sits near rejected red: status keeps its text label everywhere.
- Tokens only, each colour with a dark counterpart. Sentence case; no uppercase or tracked labels.
- The old rules that the new world replaces are updated, not silently broken: AGENTS.md "Two radii (12px panels, 8px
  controls)" and "No shadows on nested elements", and DESIGN.md as a whole (North Star "The Atelier").

## Approaches

The direction was chosen by the user from three comps (Stillwater, Survey, Atelier); Atelier won. Implementation is
code-led: remap tokens first so every screen moves at once, then fix the shell, the pages that tint by meaning, and the
canvas, then record the system in DESIGN.md.

## Left to the builder

Exact mapping of each existing token to the comp's, how Kokonut-adapted components pick the tokens up, and small spacing
adjustments needed to make the new radii and fonts sit well.
