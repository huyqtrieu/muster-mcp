# Console enhancements: Brief preview, change markers, batch submit, personal dashboard, tidy-ups and Project usage

Date: 2026-12-14
Status: proposed

## Intent

Authors and reviewers keep asking two questions the console can't answer today: "will this Rule reach the right place?" and
"what am I about to propose?". The draft-to-review loop also costs more clicks than it should: drafts are submitted one at a
time, nobody sees their own unsubmitted drafts, and reviewers find their queue only through the Changes list. These six
changes answer those questions in the console and shorten that loop. They change no rule-selection behaviour.

## Goals

1. **Brief preview.** Anyone signed in picks a Role, a Project, an optional file path, an optional task and the Stacks to
   assume, and sees which approved Rules a Brief would select, which it would not and why, any slot conflicts, and the
   composed Brief text.
2. **Changes from approved, in the editor.** While editing an item that has an approved version, the editor lists the fields
   that differ from it, live, including unsaved edits.
3. **Submit several drafts in one Change.** A page lists your own saved drafts that are not approved and not already in an
   open Change; you tick any of them and submit them under one title.
4. **A dashboard that starts with your work.** "Waiting for your review" (maintainers and admins) and "Your drafts" sit above
   Recent changes.
5. **Tidy-ups.** The Standards list shows its Tech stack column only when some listed item has a Tech stack label. The
   Change title starts filled in from the item, and stays editable and required.
6. **What a Project is used by.** A Project's detail page shows the approved Rules scoped to it and the Fixtures that name
   it, with a link to preview a Brief in that Project.

## Non-goals

- Detecting Stacks from a repository. The console can't read manifests, so the preview asks which Stacks to assume and says
  so.
- Running agents, writing files, or editing standards from the preview.
- Renaming Project or changing its fields (ruled out by the user on 2026-12-14).
- Inline review comments on fields.

## Anti-goals

- The preview reading as enforcement. Briefs stay advisory; its copy says it shows what `std` would select.
- Any path that exposes drafts or open Changes over MCP, or drafts through the new approved-standards endpoint.
- Two backends drifting: every API change lands in both the Nest server and the Worker, with tests.

## Constraints

- AGENTS.md and DESIGN.md hold: tokens only with dark-theme counterparts, sentence case, one accent, status colour only for
  review state with a text label, visible focus, 4.5:1 text contrast, `prefers-reduced-motion`, no horizontal scroll at
  320px. Every new screen gets browser cases asserting on roles and names.
- Item keys and the draft/approved split are unchanged. Approval is still the only thing that moves approved.
- Classification, Discovery Tags, Skills, Templates and a Project's Git workflow still never affect rule selection.
- `@std/core` stays free of Node imports; the console compiles and resolves with the same core code the CLI uses.
- `plugin/dist/std.mjs` must match `pnpm build` if core changes.

## Approaches considered

**Where the preview computes selection.**

- **A. Compile in the console from an approved-standards endpoint (chosen).** One new read endpoint returns approved items a
  page at a time, in the same shape as the MCP `export_standards` tool. The console compiles them with
  `compileStandards` and runs `resolveRules`/`composeBrief` from `@std/core`. Every change to an input re-renders
  instantly, the same data serves goal 6, and selection logic exists once.
- **B. A server preview endpoint.** The server resolves and returns decisions. Every keystroke is a round trip, and both
  backends would need the resolution wiring.
- **C. Fetch each approved version from the existing item endpoints.** No new endpoint, but one request per item, which
  doesn't scale past a pilot catalog.

**Where the "your drafts" facts come from.**

- **Extend the catalog list rows (chosen).** Each `/api/items` row gains `draftAuthor` (string or null) and `inReview`
  (true when an open Change includes the current draft version). One paged read serves the dashboard, the batch submit page
  and the existing workflow counts.
- **Fan out to item detail.** The dashboard does this today for workflow drafts, with a concurrency cap; it costs one request
  per pending item.

## Design

### 1. Brief preview

- Route `#/preview`, a navigation link "Preview" after Workflows, page title "Preview a Brief".
- Inputs: Role (approved Agent Profiles, required), Project (approved Projects, required, because `std` returns an empty
  Brief outside an enrolled Project), File path (optional), Task (optional), Stacks (multi-select of approved Stacks, with
  a hint that the console can't read the repository so it assumes the Stacks chosen here). Query parameters prefill them
  (`role`, `project`, `path`, `task`, `stacks`, `with`), so the view can be linked.
- Output, in order: selected Rules (summary, level, ID, the reason `resolveRules` gives); slot conflicts and "weakens must"
  problems; a fold "Not selected (n)" with each dropped or indexed Rule and its reason; a fold "View Brief" with the
  composed text and a note when it was truncated. An ungated path shows the ungated reason instead of an empty list.
- `?with=<key>` overlays that item's latest saved draft (read through the existing item endpoint, which every signed-in
  member can already read) on the approved set, and the page says "Includes unapproved draft vN of <key>" above the
  results. The item page gets a link "Preview where this applies" that opens the preview with `with` set; for a Rule it
  also prefills a Project from the Rule's `when.projects` when it names exactly one.
- Data: new `GET /api/standards/approved?after=<key>` on both backends returns
  `{ items: [{ key, version, digest, item }], next, catalog }`, approved versions only, ordered by key. The console reads
  every page; if `catalog` changes between pages it starts again, at most three times, then shows a failure with Retry.
  Compile diagnostics with severity error show as a failure notice listing them.
- Copy states that the preview shows what `std` would select from the approved standards, that Briefs are advisory, and
  that nothing is changed.

### 2. Changes from approved, in the editor

- When the item has an approved version, a line under the editor tabs reads "Changed from approved vN: Summary, Body" (field
  labels as the Change diff names them) or "No changes from approved vN". It updates as you type and in JSON mode.
- For Rules, each section tab that contains a changed field shows a small marker with an accessible name ("Content, has
  changes").
- The field comparison is shared with the Change diff (one function in `shared/standards`), so both name the same fields.
- Items without an approved version show nothing.

### 3. Submit several drafts in one Change

- Route `#/changes/new`, page "Submit drafts for review", linked from the Changes page header ("Submit drafts") and from the
  dashboard's "Your drafts" panel. Members, maintainers and admins can use it.
- Lists the caller's saved drafts that are newer than approved and not in an open Change (from the extended list rows),
  each with its title, kind and draft version, a checkbox, and a link to the item. Select all is offered.
- Change title: prefilled by the rule in goal 5 when one draft is ticked, empty and required when several are.
- Submits `{ title, items: [{ key, etag }] }` (the server already accepts 1 to 50). On success it opens the new Change. On
  a stale draft or an overlapping review it names the item and offers to reload the list.
- The item page's single-draft submit stays as it is.

### 4. Dashboard

- "Waiting for your review": open Changes not authored by you, newest first, up to five, with "View all" to the Open queue.
  Shown only to maintainers and admins.
- "Your drafts": your unsubmitted drafts, up to five, with "Submit drafts" to the batch page. Hidden for read-only roles.
- Both have plain empty states ("Nothing is waiting for your review." / "You have no unsubmitted drafts.").
- The existing summary row and Recent changes stay. The workflow counts use the new `inReview` field instead of fetching
  each pending workflow.

### 5. Tidy-ups

- The Standards list renders the Tech stack column, its header and its narrow-screen label only when at least one row on the
  page has a Tech stack label.
- Change title prefill: "Update <title>" when the item has an approved version, "Add <title>" when it doesn't, where title is
  what the detail heading shows (summary, name or ID).

### 6. What a Project is used by

- On a Project's detail page, a section "Used by this Project" (in the status rail when it shows, otherwise after the
  editor): approved Rules whose `when.projects` includes this Project's ID, linking to each; Fixtures whose `project` is this
  ID; and a link "Preview a Brief in this Project" (`#/preview?project=<id>`). Empty groups say "None".
- Read from the same approved-standards loader as the preview.

## API changes (both backends)

| Endpoint | Change |
| --- | --- |
| `GET /api/standards/approved?after=` | New. Approved versions only, page shape of MCP `export_standards`. Signed-in members. |
| `GET /api/items` rows | Add `draftAuthor: string \| null` and `inReview: boolean`. |

Postgres and Worker tests cover both, including that the approved endpoint never returns a draft and that `inReview`
turns false after approval or rejection.

## Docs

- `docs/glossary.md`: add **Project** ("how Muster recognises one codebase, by Git remote or checkout folder, and the
  commands, paths and Git workflow that apply there") and **Brief preview**.
- `AGENTS.md` and `docs/architecture.md`: the new endpoint and route. `DESIGN.md`: the item status rail and change marker
  if they become reusable components.

## Left to the builder

Component structure, SQL, page sizes, how the loader caches between the preview and the Project panel, and exact copy within
the rules above.
