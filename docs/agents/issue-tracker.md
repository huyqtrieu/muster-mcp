# Issue tracker: Local Markdown

## Specs and tickets

- Spec: `.scratch/<feature-slug>/spec.md`.
- Ticket: `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`, one file per ticket.
- Put `Status:` near the top, using [triage-labels.md](triage-labels.md). Append discussion under `## Comments`.

Write and read tickets at the matching local path. `.scratch/` is Git-ignored; it is not a shared issue tracker. If a ticket number is ambiguous, ask for the path.

## Wayfinder

- Map: `.scratch/<effort>/map.md`. Children: `.scratch/<effort>/issues/<NN>-<slug>.md`.
- Set each child's `Type:` to `research`, `prototype`, `grilling`, or `task`. List dependencies by number in `Blocked by:`.
- Take the lowest-numbered open, unclaimed child whose blockers are all `resolved`. Set `Status: claimed` before work.
- Add `## Answer`, set `Status: resolved`, and link the answer from the map's **Decisions-so-far** section.
