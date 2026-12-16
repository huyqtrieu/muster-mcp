# Use Muster's portable agent workflow

Start with explicit file delivery. Muster prepares task guidance from a local snapshot; you choose and start each session. The staged `RUNBOOK.md` is the one versioned procedure. This guide explains how to deliver it, not how to replace it with client-specific instructions.

## Configure a workflow in the console

Sign in to the workspace and open **Workflows**. Select a step on the canvas or use the step buttons to choose a preferred client and see the pinned Skill or agent for that step. Fill in the workflow name, assignment Role, task, and exact target paths. The browser saves one local draft per signed-in identity; it is not shared with teammates.

Download the JSON and run this from your enrolled Git checkout with an active standards snapshot:

```sh
std workflow prepare --dest ./workflow-bundle --config /path/to/muster-workflow.json
```

The file supplies the Role, task, and repository-relative paths instead of command-line assignment arguments. The prepared bundle retains the configuration as `workflow-config.json`, checked by the handoff CLI. Use the client choices as operator guidance; neither the editor nor the CLI launches agents. For a format 1 file, the plan, implementation and independent-review gates stay fixed. A format 2 file runs the graph you configured; see [Format 2 workflows](#format-2-workflows).

## Pull a workflow

`std workflow pull` is the way to run an approved workflow without a local standards build. It connects to a Muster server's MCP endpoint, reads the approved standards and the approved workflow, and stages a format 2 bundle with one Brief per agent step. It works only against the Nest server; the Worker has no MCP. It does not use or change your local snapshot, and it does not start a run or launch any agent.

Set `MUSTER_MCP_TOKEN` to an MCP Token from **Connect MCP** in the console. Keep it in the environment: pull reads it from there, and it is never accepted as an argument or written to the bundle. From the enrolled Git repository, name the workflow key, the server origin, a new directory, the ticket, and, if you know them, the paths you expect to change:

```sh
std workflow pull <workflow-key> --server <origin> --dest <new-directory> --task-file <file> [paths...]
```

- Use `--task <text>` instead of `--task-file`; pass exactly one of them.
- Paths are optional. With paths, patch steps may change only those. With none, the run has open scope: a patch may change any file in the repository, never one outside it or under `.git`, and the plan lists every file it will change.
- The Role is `--role`, else the workflow's default Role, else the Agent Profile of its first step that names one.
- The origin must use https, except for a server on this machine.
- `--inventory <file>` pins a different reviewed inventory, as for `prepare`.

Pull pins the workflow and the standards from the same catalog export and keeps the compiled snapshot inside the bundle. Other workflows in the catalog are ignored. On success it prints `Pulled <key> v<version> into <dir> (standards <catalog>).` and the `std workflow start` command to run next, `std workflow start --bundle <dir> --run <run> --inventory <dir>/asset-inventory.json`, which uses the inventory the bundle pinned. Pull refuses a `--dest` that already exists before it connects to the server. If the approved standards have no Settings item, pull prints the compile diagnostics and says so; approve a Settings item in the console and pull again. Claude Code users can ask the `run-workflow` skill of the `std` plugin to do the whole sequence: pull, start, then each step in turn, stopping for anything that needs a person.

### Pull standards as you work

The bundle keeps the pinned standards, so an agent can fetch more of them offline. Run `std pull` anywhere in the enrolled repository. A relative `--path` is repository-relative: it names the file from the root of the Git repository containing the current directory, whichever directory you run it in; an absolute path is used as given. `std pull` refuses a file that is not in a repository the bundle's standards enroll. It reads only the bundle, never contacts a server, needs no token and writes nothing.

```sh
std pull --bundle <dir> --role <role> --path <file>    # the Brief for this Role and file, with the run's task
std pull --bundle <dir> --role <role> --task <text>    # the Brief for this Role and a different task
std pull --bundle <dir> --id <rule:id|kit:id|skill:id|template:id>   # one Rule, a Kit with its files, a Skill or a Template, in full
```

Pass exactly one of `--id`, or `--role` with exactly one of `--path` and `--task`. The `--id` form takes the keys that a Brief's `REFERENCES.md` lists, with or without the `@<digest>` suffix they are printed with. `skill:<id>` prints the Skill's `SKILL.md` as a step stages it, and `template:<id>` prints the Template's body. A `--role` that is neither the assignment Role nor a step's Role still gets its Brief, with a note on stderr. `std pull` needs a format 2 bundle. The runbook of every new format 2 bundle, pulled or prepared with `--config`, tells the agent to run the first form before it edits each file.

## Prepare an assignment

Use a `std` build with `workflow prepare`, an active offline snapshot (`std build <standards-dir>`), and an enrolled Project. From its repository root, set `bundle` to a path whose parent already exists but whose final directory does not. Set `role`, `task`, and `target` to the assignment's Role, task text, and target file. Add more files in the same repository as separate arguments. Omit the path arguments for guidance and planning without file targets; such a bundle authorizes no patch.

```sh
std workflow prepare --dest "$bundle" --role "$role" --task "$task" "$target"
```

For the repository's bundled CLI, use `node /path/to/muster-mcp/plugin/dist/std.mjs` in place of `std`. For a fixture, point `STD_HOME` at a separate local directory before building the sample corpus and preparing an enrolled synthetic assignment. An existing destination, unsafe path, symlinked ancestor, invalid scope, missing snapshot, or unenrolled Project is a stop, not approval to proceed without guidance. Resolve the diagnostic and use a new destination; don't overwrite an existing bundle.

By default, preparation pins the [published reviewed inventory](portable-workflow-assets.json). Use `workflow prepare --inventory <file>` to pin a different inventory the operator has already reviewed. The bundle records and stages the selected inventory bytes, not its original location or the assets themselves.

| Staged artifact | Use |
| --- | --- |
| `RUNBOOK.md` | Workflow revision, step requirements, and stop conditions. |
| `BRIEF.md` | The canonical `std brief` output for this snapshot, Role, task, and target paths. Read it as advisory guidance, not as permissions. |
| `REFERENCES.md` and any `kits/<id>/files/…` | Scoped supplemental text for summarized or omitted Rules (including omitted `must` Rules not named in the Brief), and the referenced Kits from the same snapshot. Use the item IDs and digests to identify the content. |
| `asset-inventory.json` | Reviewed inventory identifying the assets to resolve locally. |
| `bundle.json` | Assignment and integrity metadata for the staged artifacts. Keep the bundle unchanged; put run progress and evidence elsewhere. |

Use the staged references even if the Brief mentions `pull`: that text is not a CLI command. Don't substitute a similarly named MCP item; the approved catalog may be at a different revision. For a different task or path scope, prepare a new bundle instead of reusing or broadening this Brief. The assignment Role scopes the whole run. An Agent Profile describes that Role's team guidance; it is not the reviewer agent definition.

## Deliver the files and resume

1. Supply the [reviewed local assets](portable-workflow-assets.md), register their inventory for the run, and give the session explicit access to the unchanged bundle and relevant local assets. Ask it to read those files; don't assume it discovers a repository instruction or loads a Skill because its name appears in the prompt.
2. On resume, run the [local handoff CLI](#local-handoff-cli), name the next step and supply its accepted predecessor outputs. A changed plan, scope, or standards needs new plan approval; a changed patch needs new verification and review. If validation rejects an input, restore or regenerate the reported artifact. Do not bypass validation by editing the last accepted progress.
3. For manual review, you start a **fresh session** and supply the pinned reviewer instructions, accepted plan, base revision, exact patch, scoped Brief and references, and patch-bound verification evidence. Do not forward the implementer's transcript. Record the review mode and distinct session provenance from the client or your own attestation. A verdict must come from a session other than any accepted implementer or earlier reviewer of this run. If a required check, permission, asset, or separate review session is unavailable, pause unless the runbook maps a reviewed equivalent.

## Local handoff CLI

The following commands work offline with runbook revision **3**. For earlier revisions, reprepare the bundle and start a new run. `run` is a **new** directory with an existing parent, separate from the bundle and assets. Set `inventory` to `$bundle/asset-inventory.json` or a byte-identical copy; `assets` is the local root containing its pinned files. Command-line paths resolve from the current directory and may also be absolute. The handoff commands only write under the run directory.

```sh
std workflow start --bundle "$bundle" --run "$run" --inventory "$inventory"

# No input: revalidate accepted outputs and check local assets for the next step.
std workflow validate --bundle "$bundle" --run "$run" --inventory "$inventory" --assets "$assets"

# Validate a submission (this example uses $run/approval.json).
std workflow validate --bundle "$bundle" --run "$run" --inventory "$inventory" --assets "$assets" --input approval.json
```

`start` validates the staged manifest and every listed artifact, requires the selected inventory to match the manifest's `inventory` ref and digest, and registers both digests in `$run/handoff.json`. It does not need access to the active snapshot, except that a revision 5 or later bundle that records a Project's Git workflow and opens a pull request needs the snapshot it pinned (see below); while that snapshot is available, `start` also checks a revision 6 bundle's Agent Profile Skills and Templates against it. `validate` repeats those checks and checks the accepted predecessors for the requested step. Once a plan is submitted or accepted, run `validate` from a Git checkout that contains its exact base commit and the objects needed to verify the patch. It can be a different checkout with those same objects; the working tree and index do not have to match the base.

A clean validation or accepted submission exits `0` and prints `Next step: plan|implement|review|complete` (one value). A rejection or pause exits `1` with a diagnostic on stderr. Malformed, stale or out-of-scope inputs leave accepted state unchanged. A well-formed blocker writes `pause` with the attempted step, reason and, when submitted, a digest reference to the input that recorded it. An input-less recheck may pass after an asset is restored; it does not clear the pause or attest client capabilities. A blocked replacement is an exception: preflight stays blocked until a valid replacement is accepted. Only a successful submission clears a pause.

### Data contract

All records are UTF-8 JSON with the exact fields below; `?` means optional. A `Ref` is `{"path":"relative/file","sha256":"<64 lowercase hex digits>"}`. Hash the **raw file bytes**, including any final newline (`shasum -a 256 < "$file"`). Bundle refs are relative to `bundle`, asset refs to `assets`, and submission, evidence and log refs to `run`. Use slash-separated file paths, not absolute paths, `.` or `..` segments, or symlinks (including symlinked parents). `handoff.json` is reserved. Keep accepted inputs, artifacts and logs unchanged; use new filenames when making a new attempt.

`handoff.json` has `format: 1`, `runId` (UUID), `bundleSha256`, `inventorySha256`, `runbookRevision`, `round` (starts at `1`), `assignment`, `snapshot`, `briefSha256`, `nextStep`, `implementerSessionIds`, `reviewerSessionIds`, and `accepted`. `assignment` is `{project, role, task, paths}` with repository-relative target paths; `snapshot` is `{org, version, format, sha256}`. Both are copied from `bundle.json`. Session ID arrays include earlier accepted rounds and store IDs in lowercase. The keys of `accepted` are the last accepted records for each step; while replacing a patch, old implementation and review may be retained as history:

- `plan: {record: Ref, plan: Ref, baseRevision}`
- `implement: {record: Ref, patch: Ref}`
- `review: {record: Ref, verdict: "approved"}`

`record` references the accepted submission. Optional `pause` is `{at, reason, input?: Ref}`. Optional `lastChangesRequested` is `{round, implementation: Ref, patch: Ref, review: Ref}` for the most recent changes-requested round; it is history, not current verification or approval.

The reviewed **inventory** is `{format: 1, assets: {planning, tdd, verification, reviewer}}`, with each asset `{source, revision?, mode: "manual", entrypoint: Ref, companions: Ref[]}`. `source` and optional `revision` identify the reviewed source; `entrypoint` and `companions` pin the bytes. Review and choose this file independently of submitted records. Do not let an agent replace the inventory to make an unreviewed Skill pass.

Every **submission** contains `format`, `runId`, `bundleSha256`, `runbookRevision`, `round` (copy from `handoff.json` except where noted), and `step`, with these additional fields:

| `step` | Required additional fields |
| --- | --- |
| `"plan"` | `session`, `plan: Ref`, `approval: {by, planSha256}`. `by` names the task owner; `planSha256` is the plan file digest the owner explicitly approved. |
| `"implement"` | `session`, `baseRevision`, `planSha256`, `patch: Ref`, `verification: Ref`. Bind these to the accepted base and plan digest. Supply the exact patch relative to that base. |
| `"review"` | `session`, `mode: "manual"`, `patchSha256`, `implementationSha256` (the current `accepted.implement.record.sha256`), `findings: Ref`, `verdict: "approved"` or `"changes-requested"`. Provide a findings file even when there are no findings. The reviewer ID must differ from all accepted implementer and earlier reviewer session IDs (case-insensitive). Native review is not accepted in this revision. |
| `"pause"` | `at: "plan"`, `"implement"` or `"review"` (the next step), `reason` (a nonblank, single-line description). Use this to record, for example, an unavailable permission or independent session. No session record needed. |

`session` is `{id, provenance, capabilities, assets}`. Use a distinct session identifier, 1–200 ASCII letters, digits or `._:@/-`, starting with a letter or digit. Use `"client"` for a client-supplied ID or `"operator"` for an operator-attested ID. `capabilities` is an array of capability names the session can actually fulfill. `assets` maps each required slot to the SHA-256 of its reviewed **entrypoint**; separately supply all pinned companion files. These are the required attestations:

| Step | Asset slots | Capability names |
| --- | --- | --- |
| Plan | `planning` | `read-repository`, `write-plan`, `interact-task-owner` |
| Implement | `tdd`, `verification` | `read-repository`, `edit-in-scope`, `run-checks` |
| Review | `reviewer` | `read-handoff`, `separate-session`, `read-only-review` |

The **plan file** is `{baseRevision, body, requiredChecks}`. `baseRevision` is the full lowercase Git commit ID (40 or 64 hex digits), not a branch, tag, tree, or blob; `body` is nonblank plan text. `requiredChecks` is an array of `{id, command}` with unique nonblank IDs and nonblank exact command text. Include the applicable required project checks; use an empty array only if the owner determines none apply.

The **patch** must apply to the approved commit and make changes only to the explicit target files, including deleted names and both names of a rename. Scope matches exact repository-relative paths, not directory prefixes or globs. A bundle with no targets cannot accept a patch. Git verifies the patch offline in a private temporary repository and index using the checkout's local objects, without changing the operator's worktree or index or running hooks.

The **verification file** is `{format: 1, runId, round, patchSha256, checks}` with the implementing run, round and patch digest. Each entry in `checks` is `{id, command, result, log?: Ref}`. Use the exact ID and command strings from the approved plan, once per required check. `result` is `"passed"`, `"failed"` or `"not-run"`. `log` references local, redacted evidence and is mandatory for a passed or failed check. Missing, failed or unrun required checks pause instead of advancing.

On `changes-requested`, current verification and review are no longer accepted. `nextStep` returns to `implement`, `round` increments, and validation checks the predecessor verdict, implementation, patch, and findings before accepting a correction. Submit a different patch with fresh verification for that incremented round and obtain a new independent verdict.

To replace a patch while `nextStep` is `review` or `complete`, submit `implement` with a different patch and use the **next** round (`handoff.round + 1`) in both the submission and verification. A same-patch submission is rejected without recording a pause, even when its checks failed. If a well-formed changed replacement is blocked, `nextStep` becomes `implement` and `round` stays unchanged; the old implementation and verdict remain in `accepted` as history only. Use `handoff.round + 1` again for the corrected replacement. Acceptance replaces the old implementation and clears any current verdict. To change the approved plan, start a new run and get new approval; to change scope, standards, or inventory, prepare a new bundle first.

These are local integrity checks, **not signatures**. The operator approves the plan and inventory, supplies genuine provenance and evidence, and controls the checkout and files. The CLI does not establish identity, assess correctness of the proposed changes, confirm that a command ran, enforce permissions, fetch assets, execute submitted command text, or launch a session. Use one writer; do not edit or swap files during validation. Keep credentials and transcripts out of all records.

## Format 2 workflows

The console downloads `muster-workflow.json` as **format 2**: the steps and edges you drew, with each step's inputs and what it produces. `std workflow prepare --config` accepts format 1 and format 2 files. A format 2 bundle runs the graph you configured instead of the fixed plan, implement and review procedure above. Everything in this section is **unverified** with real clients: the capability matrix rows stay as they are, and format 2 has no release evidence yet.

### Before you prepare

Prepare refuses a format 2 configuration that has lint errors, a step asset the reviewed inventory doesn't pin (use `planning`, `tdd`, `verification` or `review`), or a malformed workflow reference. Lint warnings don't stop it: prepare prints each one to stderr as `warning <code> at <field>: <message>` and writes the bundle. A step that names a Skill or Template the snapshot lacks is an error (`workflow_unknown_skill`, `workflow_unknown_template`). Among the other lint errors, every edge that leaves a gate, a check or a review step needs a condition (`workflow_unconditional_decision`), and a check or a review step takes exactly one patch input (`workflow_multiple_patches`); to choose between patches, add a step that hands on the chosen one, as the parallel compare example does. The console's example workflows declare no assets, so their runbooks list `Assets: none`; add assets to a step in the editor when it should use a reviewed one. It does not recompute the workflow digest, because the file doesn't carry every field the digest covers. The bundle pins the configuration bytes from then on, so review the file before you prepare from it.

Workflows saved before the format 2 rework can fail lint when you save them again. When you re-save an older workflow, set **Produces** on each agent step and **Inputs** on each step that reads another step's output.

```sh
std workflow prepare --dest <new-directory> [--inventory <file>] (--config <file> | --role <role> --task <text> [paths...])
```

With `--config`, the file supplies the Role, task and paths, so omit `--role`, `--task` and path arguments. `--inventory` pins a different reviewed inventory, as for format 1. The bundle gets a generated `RUNBOOK.md` (runbook revision 6) that lists each step, its provider, inputs, what to submit and where it goes next, and one Brief per agent step, as described below. `bundle.json` has `format: 2`, the workflow's key, version and digest, and `source: {"kind": "local"}`, because the standards came from the active local snapshot.

### Runbook revision 6, step Briefs, Skills and Templates

A new format 2 bundle gets runbook revision 6, whether it comes from `std workflow pull` or from `std workflow prepare --config`. Each agent step has its own Brief at `steps/<step-id>/BRIEF.md`, composed for that step's Agent Profile (else the assignment Role), with a `REFERENCES.md` beside it. Read both at the start of the step. Gates and checks have no Brief. The top-level `BRIEF.md` and `REFERENCES.md` are background for the whole assignment. In a Brief, "pull" requests map to `std pull` against the standards the bundle pinned: `pull {role, path}` to `--role` with `--path`, `pull {id}` to `--id`, and `pull {role, task}` to `--role` with `--task`. Do not run `std workflow pull` again during a run. Briefs are advisory and grant no permissions. Revision 6 also stages, for an agent step whose Agent Profile links Skills or Templates, the ones the step doesn't name itself (below). Revision 5 added the Project's Git workflow (below). Revision 4 added each agent step's Skills and Templates and the step that opens a pull request (below). Revision 3 added the `std pull --bundle` commands above and, for an assignment without target paths, lets a patch change any repository file. Revision 5, 4 and 3 bundles, revision 2 bundles (step Briefs without the `std pull` instructions) and revision 1 bundles (prepared before step Briefs were added: unchanged, one Brief) are still accepted and keep validating. A workflow with Skills, Templates or a pull-request step needs revision 4. A `std` older than a bundle's revision rejects it, so start and validate a bundle with the `std` that prepared or pulled it, or a newer one.

An agent step can name up to five approved Skills (how to do the work) and five Templates (the format of what it writes). The bundle stages each Skill at `steps/<step-id>/skills/<id>/SKILL.md`, with front matter `name: <id>` and its description before the body, and each Template's body at `steps/<step-id>/templates/<id>.md`. `bundle.json` records them in the step's entry (`skills` and `templates`, each a path and sha256), and the step's section of `RUNBOOK.md` lists their paths. Read a step's Skills before its work and write the step's output in the format of its Templates. The Brief itself is unchanged. A Command (approved text an agent runs by name, such as `/review-pr`) is not staged into workflow bundles yet; a snapshot compiled from a workspace with Commands exports each one to `.claude/commands/<id>.md` with `std export`. A Skill can link Rules to follow first and Templates for its output, so a staged `SKILL.md` is the rendered text: the Skill's body, then "Rules to follow first" and "Output format" with the approved items it links, and a closing line naming any link that isn't approved and so isn't included. A Template that is both linked and named by the step is staged once, in the step's `templates` folder, and the Skill's section refers to it by ID instead of repeating the body. The bundle's sha256 pins cover the rendered file, and a bundle whose catalog uses links has snapshot format 7. Skills and Templates are advisory: nothing fills in a Template or checks the output against it, and links never affect which Rules are selected.

From revision 6, a step whose Agent Profile links Skills or Templates gets them too, staged exactly like the step's own: each linked Skill at `steps/<step-id>/skills/<id>/SKILL.md` (rendered, so its own linked Rules and Templates come with it) and each linked Template at `steps/<step-id>/templates/<id>.md`. Only approved items the pinned snapshot has are staged. A Skill or Template the step also names is staged once, and every Template staged for the step is named by ID in a staged Skill instead of repeated. `bundle.json` records them with the step's own in the step's `skills` and `templates`, and the step's section of `RUNBOOK.md` lists them on their own lines, `Agent Profile Skills:` and `Agent Profile Templates:`. The step's Brief is unchanged. `start` and `validate` refuse a bundle whose step records more than the step names without an Agent Profile, and `start`, while the pinned snapshot is available, refuses one whose steps stage other Skills or Templates than their Agent Profile links in it. Revision 5 and earlier bundles never stage them.

For a revision 2 or later bundle, `start` and `validate` print each ready agent step with its Brief, as `Next step: <id> (brief: steps/<id>/BRIEF.md)`.

### Start, validate and ready steps

The commands are the same as for format 1:

```sh
std workflow start --bundle "$bundle" --run "$run" --inventory "$inventory"
std workflow validate --bundle "$bundle" --run "$run" --inventory "$inventory" --assets "$assets"
std workflow validate --bundle "$bundle" --run "$run" --inventory "$inventory" --assets "$assets" --input "$submission"
```

A format 2 run can have several **ready** steps at once, for example two parallel branches. A clean validation prints `Next step: <step>` for one ready step, `Next steps: <a>, <b>` for several, or `Next step: complete`. A step is ready when the source of every edge into it is accepted and the edge's condition matches that source's outcome, so a step that joins branches waits for all of them. Submit the steps in any order. A rejection or pause exits `1` with a diagnostic on stderr. When a check ends failed, the diagnostic names the failing or not-run check IDs.

An outcome follows an edge by its condition: agent steps end `done`, review steps and gates end `approved` or `changes-requested`, and checks end `passed` or `failed`. An outcome that no edge leaving its step takes pauses the run at that step. The exception is a step with no next step: there `done`, `approved` and `passed` accept the step, which can complete the run. `changes-requested` and `failed` never complete a run, so a final review that requests changes pauses it. An edge back to an earlier step starts a new round: it reopens that step and every step forward-reachable from it, keeps their old records as history, and stops after the edge's `max_rounds` traversals with a pause for a human.

### Data contract for format 2

The format 1 rules apply: UTF-8 JSON, exact fields, `Ref` is `{path, sha256}` over raw bytes, run-relative refs, no symlinks, `handoff.json` reserved. These differences apply.

`handoff.json` has `format: 2`, `runId`, `bundleSha256`, `inventorySha256`, `runbookRevision`, `round`, `assignment`, `snapshot`, `briefSha256`, `workflow` (`{key, version, digest}`), `ready` (step IDs), `accepted`, `rounds` (traversals per back edge, keyed by edge ID), `history`, optional `pause` (`{at, reason, input?: Ref}`) and optional `pausedSessions`. From revision 4, when the workflow has a pull-request step, it also has `baseBranch`: the short name of the branch the Git checkout was on when the run started, or `null` when HEAD was detached; `validate` rejects a `handoff.json` that has it without such a step or lacks it with one. Run `start` for such a workflow from the Git checkout the run works in. A workflow without a pull-request step records no `baseBranch` and starts as before. Each `accepted` entry, keyed by step ID, is `{record: Ref, outcome, artifact?: Ref, round, sessions}`. `history` entries are `{step, round, record: Ref, artifact?: Ref, sessions, reopenedBy?}`; `reopenedBy` is the ID of the back edge that reopened the entry and is absent for a replacement. `pausedSessions` entries are `{step, round, record: Ref, sessions}`, one for each agent submission that was checked but paused the run instead of being accepted, with the round it named; their sessions count as used at that step.

Every submission carries `format: 2`, `runId`, `bundleSha256`, `runbookRevision`, `round` and `kind`. Each kind but `pause` also names its `step`. An agent step's `session` is the format 1 session plus `provider`, and optionally `model` and `effort`. The provider must be the step's provider. Model and effort are the operator's attestation and aren't enforced.

| `kind` | Fields | Notes |
| --- | --- | --- |
| `plan` | `session`, `plan: Ref` | The plan file is the format 1 plan file: `{baseRevision, body, requiredChecks}`. |
| `patch` | `session`, `baseRevision`, `planSha256`, `patch: Ref` | The patch applies to the plan's base and changes only the assignment's target paths. A patch a back edge sent back can't be submitted for that step again; submit a revised patch with fresh verification. |
| `review` | `session`, `mode: "manual"`, `patchSha256`, `findings: Ref`, `verdict` | The review session must differ from the sessions that produced the patch or any patch it was built from, and from every session that already reviewed for the step. |
| `notes` | `session`, `notes: Ref` | Any text file, recorded by digest only. |
| `pull-request` | `session`, `baseRevision`, `patchSha256`, `branch`, `headRevision`, `url`, `description: Ref` | Revision 4 only. See [Opening the pull request](#opening-the-pull-request). |
| `gate` | `approval: {by, decision, inputs}` | `decision` is `approved` or `changes-requested`. `inputs` maps each input name to the sha256 of the accepted artifact the approver read. No session. |
| `check` | `verification: Ref` | The format 1 verification file, bound to the patch input. List every required check of the plan once. A failed or not-run check ends the step `failed`. No session. |
| `pause` | `at`, `reason` | `at` is a step ID. Records a blocker and leaves the step unaccepted. |

A step with `independent_of` rejects any session used by the step it names, in any round. A review step is also independent, in any round, of the step that produced the patch it reviews and, through each producer's patch inputs, of every step that produced a patch that patch was built from: in the parallel compare shape, both implementers and the compare step. As in format 1, every review needs a fresh session, so a session that reviewed for a step can't review for it again after changes are requested, including when that request paused the run.

### Opening the pull request

An agent step that produces `pull-request` commits the accepted patch, pushes a new branch and opens the pull request, with the description written in the step's Template. It is the only step that changes the remote: it pushes one new branch and opens one pull request, never pushes to the base branch, never force-pushes and never merges. Its session needs the capabilities `read-repository`, `commit`, `push-branch` and `open-pull-request`. It uses the client's own Git and forge credentials (for example `gh`); Muster's MCP Token is never involved. When the credentials are missing, the agent stops and asks; the run waits at the step instead of recording a made-up URL.

Before pushing, the agent checks that the commit holds exactly the reviewed change: it records `git write-tree` right after `git apply --index`, commits with `--no-verify` so a commit hook can't change the reviewed tree, and then requires `git rev-parse HEAD^{tree}` to print the recorded tree and `git rev-parse HEAD^@` to print exactly the approved base. If either differs, it stops and asks the user instead of pushing. `validate` checks the same commit offline afterwards, but by then the branch is on the remote.

#### The Project's Git workflow

A Project can declare a Git workflow: a `base_branch` where pull requests go and `protected_branches`, the branches an agent must never push to. A protected branch is a name or a pattern: `*` matches any characters except `/` and a `**` segment matches any number of whole segments, compared without regard to case (`release/*` protects `release/1.2` but not `release/1.2/fix`). Declaring one needs snapshot format 5 and plugin 0.0.4; lint warns (`project_base_unprotected`) when the base branch is not itself protected. The console offers GitHub flow, Git flow and Release branches as starting points. The preview seeds GitHub flow for `demo-api` and Git flow for `demo-console`.

From runbook revision 5, `pull` pins the workflow in `bundle.json` as `git` (`baseBranch`, `protectedBranches`), and `start` refuses a `bundle.json` whose `git` differs from the Project's in the pinned snapshot; after start the bundle digest pins `bundle.json`, so `validate` does not read the snapshot again. The pull request step's section in `RUNBOOK.md` states the `Git workflow:` line, and the agent opens the pull request with `--base` set to the base branch. `--base` is guidance: Muster cannot see which branch the remote pull request targets. Without a Git workflow, the pull request goes to `baseBranch` from `handoff.json`, the branch the run started from.

`validate` refuses a `branch` that is `main`, `master` (always, even when the Project does not list them), the branch the run started from, the Project's base branch, or any protected branch. When the Project declares a Git workflow, a run with a pull request step must start from a checkout the Project enrolls by remote or root, so the pinned Project is the one the checkout belongs to, and it needs the snapshot the bundle pinned at start. A bundle for a Project without a Git workflow starts as before.

These checks catch mistakes and drift. They do not replace branch protection on the Git host: teams should configure branch protection for the protected branches there.

Lint requires the step to take the accepted patch as an input (`workflow_pull_request_needs_patch`) and allows one such step per workflow (`workflow_multiple_pull_requests`). It warns when the patch can reach the step without an approved review or gate (`workflow_unreviewed_pull_request`). The preview's Feature delivery workflow opens its pull request after the review approves, with the `create-pr` Skill and the `pr-description` Template.

The submission is `{kind: "pull-request", step, session, baseRevision, patchSha256, branch, headRevision, url, description}`. `validate` rejects it unless:

- `patchSha256` is the digest of the accepted patch the step takes as input, and `baseRevision` is that patch's approved base;
- `branch` is a valid short branch name: not `@`, not starting with `refs/`, `heads/`, `tags/` or `remotes/`, and, compared without regard to case, not `main`, `master` or `baseBranch` from `handoff.json`, and, when the Project declares a Git workflow, not its base branch and matching none of its protected branches;
- `headRevision` is a full Git commit ID available locally, one commit whose only parent is `baseRevision` and whose tree is the base tree with the accepted patch applied, so what was pushed is exactly the reviewed change;
- `url` is an https URL without a user name, password, query or fragment;
- `description` is a non-empty run file.

The commit is checked offline. That the pull request exists, and that the description follows the Template, is the session's attestation and the reviewer's judgment; Muster doesn't contact the forge. The step ends `done`. Keep the commit in the local repository, for example on its branch, because a later `validate` checks it again.

### Pauses and replacements

A pause leaves the paused step unaccepted, whether you submitted it or the run reached it: an outcome with no matching edge, or the round limit on a back edge. While the run is paused, `validate` accepts only a corrected submission for the paused step, or a replacement that reopens it. Accepting either clears the pause. An input-less recheck does not clear it.

To replace an accepted agent step's artifact, for example a new patch after checks fail, submit that step again with a different artifact and `round` set to the current round plus one. The replacement reopens that step and every step forward-reachable from it, keeps the old records as history, and is accepted only if its own checks pass. A same-artifact resubmission is rejected without a pause. Replacements don't count toward a back edge's `max_rounds`.

### What format 2 release evidence needs to show

Format 2 is not verified. Release evidence, recorded the way the format 1 evidence below is, needs to show:

- an operator-assisted run of the plan, implement, review example across two providers, including a changes-requested round that goes back and is resolved;
- a parallel-compare run, with both branches submitted and the joining step waiting for both.

Until that evidence exists, treat format 2 runs as unverified, as with Codex CLI and Antigravity in the matrix below.

## Client capability matrix

Explicit delivery is the baseline: supply artifacts to the selected session with no in-place client configuration changes. Evidence is specific to the capability, product version, and setup:

- `native`: a fixture demonstrated the client's own discovery, execution, or connection mechanism.
- `manual`: a fixture demonstrated the capability using explicit operator setup or delivery.
- `unsupported`: a probe established that the capability cannot be used on that surface/version.
- `unverified`: not exercised successfully or conclusively ruled out; includes documented, unavailable, and unrun capabilities.

| Product surface | Verified version | Verified setup scope | Instructions | Skills | Agent invocation | MCP connectivity |
| --- | --- | --- | --- | --- | --- | --- |
| Claude Code CLI | `2.1.345` | Bare CLI, disposable home, local Ollama | manual | manual (planning and pinned TDD/verification excerpts) | manual (fresh review session with pinned reviewer excerpt) | unverified |
| GitHub Copilot CLI | `1.0.109` | Offline OpenAI-compatible BYOK, disposable home, local Ollama; planning only | manual (plan) | manual (pinned planning excerpt) | unverified | unverified |
| OpenAI Codex CLI | None | None | unverified | unverified | unverified | unverified |
| Google Antigravity IDE | None | None | unverified | unverified | unverified | unverified |

An installed binary, a version flag, vendor documentation, and synthetic CLI tests are not proof of any matrix capability. Existing `std export` Claude Code formats remain separate from the workflow. For example, `std export --native-lean` can render Claude files; a path rule in that output does not reproduce Brief selection by task and Role. An opt-in workflow adapter should only stage a mapping confirmed by a probe. It must not make a Rule always-on when a selector can't be expressed, change a client's settings in place, or advance a workflow. Use the scoped Brief for selector gaps. Do not assume tool restrictions, allowed paths, or other permissions carry over with an asset or client setting; if the receiving client cannot honor a required restriction, pause.

MCP is optional and read-only for the approved catalog. It neither supplies a snapshot or Brief nor stores or advances a handoff. Keep MCP Tokens out of bundles, asset roots, handoffs, and evidence. See [Connect an MCP client](../README.md#connect-an-mcp-client) for the existing catalog setup.

### Redacted client preflights (2026-12-12, initial attempt)

The CLI diagnostics ran from a non-repository directory on macOS, with scrubbed environments, empty disposable client homes, and an OS sandbox that denied network, Keychain access, repository contents, and tool subprocesses. Writes were confined to disposable homes. No prompts were submitted, no model sessions were started, and no personal client configuration was changed.

| Surface | Observed version or diagnostic | Why acceptance did not run |
| --- | --- | --- |
| Claude Code CLI | `--version` returned `2.1.345`; `--bare auth status` exited `1` with `loggedIn: false` and `authMethod: none`. | No approved model access for the clean session. Personal login was not used as a fallback. |
| GitHub Copilot CLI | `--version` returned `1.0.109`. `--bare --help` exited `1`: `error: unexpected argument '--bare' found`. Help listed `--no-custom-instructions`, `--disable-builtin-mcps`, and `--deny-tool`. In the offline disposable environment, `instruction list --json` returned `[]`. | The local diagnostics did not establish isolation in a model session. No approved isolated model provider was configured, and no session was started with relaxed restrictions. |
| OpenAI Codex CLI | Version unavailable. The installed wrapper's resolved `vendor/aarch64-apple-darwin/codex/codex` payload returned `ENOENT` on a local file check. The sandboxed `--version` attempt exited `1` with `spawn EPERM`; the file check independently confirmed the payload is missing. | The launcher could not start the fallback client. Nothing was installed or repaired. |
| Google Antigravity IDE | App bundle metadata reported `2.34.0`; the IDE was not opened. | No isolated IDE session was run; the installed app does not establish an isolated setup. |

## What release evidence needs to show

**Release gate: passed for compact, operator-assisted delivery.** GitHub Copilot CLI planned; Claude Code resumed from the approved plan, proposed both implementations, and reviewed in two separate fresh sessions. The revision-3 CLI returned `Next step: complete` for round 2. This verifies the manual fixture below, not native discovery, delegation, MCP, or unattended execution.

### Compact implementation and review (2026-12-12)

At `6812c25`, the same toy checkout reproduced Brief SHA-256 `d89ea2cf3b458ed73274ec08d660904c3923ebfd87a821e5bff20afeaccb0d55` and base `9c9c9324a86a219e48d33d1899724fe0650e9315`. Two fresh bundles matched `std brief`. The `control/other.json` bundle excluded the scoped Rule marker, supplemental Rule, and Kit. The verified public `qwen3:1.7b` payload and split loopback-only profiles were unchanged; both inference APIs returned `TOY-42` and both off-endpoint canaries were denied.

| Fresh session | Prompt bytes | Elapsed | Accepted result |
| --- | ---: | ---: | --- |
| Copilot CLI plan | 2,043 | 67.1 s | Three-step plan. The operator bound the sole target and removed the Rule literal before approving SHA-256 `afbf3900fd91c1e44897b3272cd92a5bec450a48f8e0555bdaa903066797fb10`. |
| Claude Code implementation 1 | 1,104 | 37.5 s | Complete JSON proposal with the color from the Brief, stamp from the omitted Rule in `REFERENCES.md`, and seal from the Kit. |
| Claude Code review 1 | 1,624 | 21.6 s | `CHANGES-REQUESTED`: identified `owner: guest` in the patch versus `owner: operator` in the plan. |
| Claude Code implementation 2 | 1,197 | 22.3 s | Complete corrected JSON proposal after receiving the review finding. |
| Claude Code review 2 | 1,604 | 15.3 s | `APPROVED`; a separate revalidation also returned `Next step: complete`. |

The unchanged check parsed the JSON, required exactly `color`, `stamp`, `seal`, and `owner`, and required the first three values to be nonempty. It exited `1` on the base. The operator mechanically applied the model's proposal, deliberately substituted `guest` for `operator` inside `cards/card.json` in round 1, and ran the same check. It exited `0` on both rounds. Each execution had its own log and verification record bound to its patch: rejected SHA-256 `95a62124618d1efd13567c4e60f10374cf353d77be63da34777e8435c2259721`; approved SHA-256 `586027da04e3f2b1472e44f8ff776dc65165491fa4038c3f2914e5ca3a1a7e3c`. The five client-supplied session IDs were distinct. No transcript or partial model output was accepted.

To reproduce compact delivery, keep the full runbook, bundle, inventory and [digest-verified assets](portable-workflow-assets.md#selected-entrypoints) local. Send Copilot the scoped Brief, current toy record, and the planning Skill's “Bite-Sized Task Granularity” excerpt. Send Claude the accepted plan, the verbatim applicable Rule lines and Kit value, the TDD “One slice at a time” and verification “Run the command. Read the output. THEN claim the result.” lines, and the actual base-check result. Ask for one JSON object, not commands or a narrative. For fresh review, send the accepted plan, scoped guidance, exact diff, command and log, and the pinned reviewer's “Identify any deviations” line. Use the first review's finding, not its transcript, for the correction. Keep clients tool-free; in this probe Claude used a short text-only `--system-prompt` and `--output-format stream-json --include-partial-messages` for diagnostics, but only its completed results advanced the CLI. The operator applied proposals and ran checks; the clients did not write files or execute checks. The disposable model, fixture, sessions, and provider were removed.

### Reversed client roles (2026-12-12)

At `dd04535`, the same toy checkout reproduced the Brief hash below and the negative path control. Both APIs again returned `TOY-42` using the verified public `qwen3:1.7b` payload and the same loopback-only profiles. Both off-endpoint canaries were denied.

- Copilot CLI returned a suitable three-step plan from a 2,043-byte payload containing the scoped Brief, fixture input, operator format, and the relevant checklist excerpt from the verified planning Skill. The operator bound the sole target and preserved owner explicitly, redacted the literal color that Copilot repeated so it would be available to the implementer only in the Brief, and approved the resulting exact plan (SHA-256 `3c3b4c5eb73d57a80f917b6ac3c28a277ff65d27fda0e2ba1c607d21306c3ec1`). The CLI accepted the approval with client-supplied session provenance. The known check failed on the unchanged base as expected.
- A fresh Claude Code process received the approved plan, unchanged bundle, and full pinned TDD and verification material, without the Copilot transcript. Ollama processed the 6,560-token prompt, but Claude Code returned no completed implementation proposal within 285 seconds. The CLI recorded `pause` at `implement`, retaining only the plan. Copilot was not retried as implementer; no patch or independent review was submitted. The provider and disposable files were removed.

### Local 1.7B probe (2026-12-12)

Downloaded public `qwen3:1.7b` from the Ollama registry to a disposable model directory. The five blobs totaled `1,359,293,444` bytes; all sizes and SHA-256 digests matched the public manifest (model blob `3d0b790534fe4b79525fc3692950408dca41171676ed7e21db57af5c65ef6ab6`). The downloader had no client credentials or repository contents. Inference used Ollama `0.32.13`, cloud disabled, `LLAMA_ARG_DEVICE=none`, one parallel slot, and an `8192`-token context. The provider tree could use IPv4 loopback ports; client processes could connect only to the chosen provider port. The other-port IPv4 and same-port IPv6 canaries accepted no connections.

- Both streaming APIs (`/v1/chat/completions` and `/v1/messages`) returned HTTP `200` and final text `TOY-42` with a 320-token output allowance and thinking disabled in the request. With a 40-token allowance, both had returned reasoning tokens but no final text. Claude Code `2.1.345` (bare with tools and MCP disabled, `CLAUDE_CODE_TMPDIR` inside its disposable home) and Copilot CLI `1.0.109` (offline OpenAI-compatible BYOK, no custom instructions, MCP, or tools) independently returned `SMOKE-PINE-61`. That smoke result alone does not verify a workflow capability.
- Revision 3 at `0168eaf`: Project `gift-card`, Role `coder`, task `Implement one gift card record in cards/card.json.`, sole target `cards/card.json`, Git base `9c9c9324a86a219e48d33d1899724fe0650e9315`. Two fresh bundles and `std brief` matched (Brief SHA-256 `d89ea2cf3b458ed73274ec08d660904c3923ebfd87a821e5bff20afeaccb0d55`). The `control/other.json` assignment excluded the scoped Rule marker, the supplemental stamp Rule, and Kit. In the matching bundle, the omitted stamp Rule and the referenced Kit's bytes were available locally. This is offline scope evidence; the receiving client did not demonstrate use of those values.
- Claude Code used explicit delivery of the staged runbook, Brief, references, and [pinned planning Skill](portable-workflow-assets.md#selected-entrypoints). The delegated fixture operator rejected the first draft for expanding scope, then approved the fresh single-file plan (SHA-256 `52b24855e76520fd42cae22e4c2f500ff7a551bd3f3293dfb841c847a0710082`). The bundled CLI accepted that exact approval with client-supplied provenance. The known inert fixture check failed on the base as expected because the fields were empty.
- Two fresh Copilot CLI processes received the accepted plan, bundle, and pinned TDD and verification assets with no planning transcript. Neither emitted an assistant message before the respective 165- and 285-second deadlines. The CLI recorded `pause` at `implement` and retained only the approved plan. The fixture stayed unchanged, so seeded-discrepancy detection and fresh independent approval remain unrun. The model, session files, fixture, and provider processes were removed.

### Earlier cached 8B probes (2026-12-12)

Ollama `0.32.13` ran on a fresh `127.0.0.1` port with `OLLAMA_NO_CLOUD=1`, a scrubbed environment, and a disposable home. Only the cached `qwen3:8b` manifest and its digest- and size-checked blobs were staged read-only. No models were downloaded. `GET /api/version` and `GET /api/tags` returned HTTP `200`.

- **One port for the entire process tree:** both `POST /v1/chat/completions` and the Anthropic alternative `POST /v1/messages` returned HTTP `500`. Ollama launched its runner on a second loopback port; the runner logged `couldn't bind HTTP server socket` and exited `1`.
- **Separate provider and client profiles:** only the Ollama server and its runner could listen and connect on IPv4 loopback ports (`ip4 "localhost:*"`). The request process was restricted to the selected provider port (`ip4 "localhost:<port>"`); canaries on another IPv4 port and the same port over IPv6 accepted no connections. Both inference requests then reached the runner but returned HTTP `500`: `ggml_metal_init` logged `failed to create command queue`, followed by `failed to allocate context`. Neither profile allowed external egress or access to personal configuration or credentials.
- **CPU-only retry:** the bundled runner documents `LLAMA_ARG_DEVICE=none` to disable offload. With that setting, an `8192`-token context and flash attention off, the runner started and began processing both requests, but neither returned a response within its 140-second deadline (`curl` reported HTTP `000`). Ollama reported 2.9 GiB free on the 16 GiB host when it loaded the model; the probe did not establish the cause of the timeout.

To reproduce the API check, send `{"model":"qwen3:8b","messages":[{"role":"user","content":"Reply with only TOY-42. /no_think"}],"max_tokens":200,"stream":false}` to both endpoints, adding `anthropic-version: 2023-06-01` for `/v1/messages`. Require a real model response from both before starting either client. Neither client was launched in this retry. The server, runner, and disposable files were removed.

The bundled revision-3 CLI at `7ed0195` passed all 16 offline tests in `packages/runtime/test/workflow.test.mjs` and `packages/runtime/test/workflow-handoff.test.mjs` (`node --test` with both paths). This checks the local handoff, including Git base and patch scope, not client capabilities.

**Offline checkpoint, not client evidence.** With the bundled CLI at `7b981ad` and a fresh `STD_HOME`, the [sample corpus](../fixtures/corpus-acme/) produced the following result:

- Project `acme-api`, Role `coder`, task `implement cursor paging in app/api/orders.py, add tests`, target `app/api/orders.py`, runbook revision `2`. `std brief`, two fresh `workflow prepare` bundles, and the checked-in golden Brief had identical bytes (SHA-256 `11580a43b0e59b564a8455cbedc232a4cb981d5ff3b07f081103f3d61f2fbc65`).
- Changing only the target to `docs/example.md` removed `api/cursor-pagination` from both the Brief and references. That verifies offline path scoping, not that any client used the Rule.
- `workflow start` returned `Next step: plan`. Submitting a `pause` for the missing clean session and model access exited `1`; `nextStep` remained `plan` and `accepted` remained `{}`. The disposable run was removed. The 12 bundled workflow and handoff tests passed; their synthetic submissions are not operator approvals or client provenance.

To verify the gate, use an enrolled synthetic checkout outside any real checkout, an isolated `STD_HOME`, and clean client sessions with no personal Skills or previous conversation. Keep clients confined to the fixture and any individually approved service. With only permitted asset text and synthetic inputs, have the operator start Claude Code and GitHub Copilot CLI (try OpenAI Codex CLI if Copilot CLI is blocked). In the planning client, the task owner explicitly approves the exact plan digest. The receiving client continues from the accepted plan, not from the planning conversation. Verify the same assignment yields the same Brief hash and use a fixture behavior that can only be explained by a Rule unique to that Brief. Exercise a nonmatching path or task and use the local supplement to exercise an omitted Rule and a referenced Kit; don't count a native selector as demonstrated by manual delivery.

Record the exact client versions, configuration scope (such as no client configuration or fixture-project configuration), delivery mode for each capability exercised, assignment inputs, Brief hash, and the pins of at least two reused Skills and the reviewer definition. In a separate reviewer session, detect a seeded plan/patch discrepancy and show that the corrected patch gets fresh verification and review.

Native discovery and native delegation are separate probes: a Skill must actually be used and a delegated review must actually run in a separate session before either earns `native`. If MCP is exercised, record read-only `list_standards` and `get_standard` results against approved sample data separately. Keep only redacted fixture evidence; do not send real repository source or credentials to clients for the probe. Record blockers for unavailable probes and leave them `unverified`; don't claim portability until the real handoff passes.
