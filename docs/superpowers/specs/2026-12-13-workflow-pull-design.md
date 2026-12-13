# Pull an approved workflow and run it with per-step standards

Status: approved and shipped (2026-12-13); revised the same day by "Pull by key, standards on demand" below

## Intent

A developer picks up a ticket and asks their coding agent to do it with one of the team's approved workflows. Today they must download `muster-workflow.json` from the console, keep a local standards directory, run `std build`, then `std workflow prepare`, and every step of the run reads the same single Brief written for one Role. The developer still spends time telling the agent what each phase should follow.

This change lets the agent **pull** an approved workflow and the approved standards from Muster in one command, and gives **each step its own Brief** composed for that step's Agent Profile. When the runner says which step is next, the agent reads that step's Brief and works from it. The plan step starts from the ticket plus the standards that apply, so defining a plan takes minutes instead of a back-and-forth.

## Goals

- `std workflow pull` fetches one approved workflow and the approved standards it needs from a Muster server, over the existing MCP endpoint and `MUSTER_MCP_TOKEN`, and writes a ready bundle.
- Standards are **pinned at pull time** (decided by the user): the whole run uses the versions pulled, works offline after the pull, and keeps the existing integrity checks.
- Every format 2 agent step gets its own Brief (gates and checks are run by people or commands and get none); a step that names an Agent Profile, selected with that profile as the Role, the same task and the same target paths. Steps without a profile use the assignment Role.
- The runner tells the agent where the next step's Brief is, and the runbook tells the agent to read it at the start of each step.
- A Claude Code plugin skill walks the agent through pull → start → step loop → validate, so "do ticket X with workflow Y" is enough.

## Non-goals

- No live per-step calls to MCP during a run (the user chose pinning).
- No MCP on the Worker backend (port 8787). Pull works against the Nest server (preview on 8789/8790, MCP at `/mcp`).
- No change to format 1 runs, runbook revision 3, or the console's download flow (it stays as a manual path).
- No writes through MCP: pull is read-only; approval rules and "MCP never exposes drafts or open Changes" stay as they are.
- No ticket-tracker integration (Jira, Linear). The ticket arrives as task text or a file.

## Anti-goals

- A pull that silently mixes standards versions, or replaces the developer's own active local snapshot.
- A token written into any file the CLI produces, logs or prints.
- Briefs that claim to be enforcement. Briefs stay advisory.

## Approaches considered

1. **Pin at pull (chosen).** One pull fetches the workflow and the approved catalog, compiles a snapshot, writes per-step Briefs into the bundle. Offline after pull, one consistent version set, existing handoff checks keep working.
2. **MCP call per phase.** Each phase asks MCP for its Brief. Always newest standards, but a run can change standards mid-way, needs the server online throughout, and the offline integrity checks would have nothing stable to hash. Rejected by the user.
3. **Console download only, per-step Briefs added to prepare.** Smallest change, but keeps the manual download and local standards directory the developer wants to drop. Kept as the existing manual path, not the main flow.

## Design

### Server: two read-only MCP tools (Nest, `packages/server/src/mcp`)

- `list_workflows`: approved workflows only, paged like `list_standards` (`after`, `next`). Each entry: `key`, `name`, `version`, `digest`, step count.
- `export_standards`: the approved items needed to compile a snapshot, full authored bodies, paged (cursor `after`, page size fixed server-side, e.g. 50). Each entry: `key`, `version`, `digest`, `item`. The response carries a catalog marker (the highest approval sequence or an equivalent) so the client can detect that approvals moved between pages and restart the export instead of mixing versions.
- `get_standard` already returns an approved workflow by `workflow:<id>`; pull uses it for the workflow itself.
- Same annotations, logging, auth and error shape as the existing tools. Drafts and open Changes are never returned.

### Runtime: `std workflow pull`

```
std workflow pull <workflow-key> --server <origin> --dest <new-directory> --task <text> | --task-file <file>
                  [--role <role>] [--inventory <file>] [paths...]
```

Target paths are optional; see "Pull by key, standards on demand" below.

1. Read `MUSTER_MCP_TOKEN` from the environment only; refuse with a clear message when it is missing. Never print or write it.
2. Connect to `<origin>/mcp` with the MCP client SDK (`@modelcontextprotocol/client`, already used by server tests; esbuild bundles it into `plugin/dist/std.mjs`).
3. Read the workflow (`get_standard`) and the full approved export (`export_standards`, restarting if the catalog marker changes, giving up after a few tries).
4. Compile the items with `compileStandards` into a snapshot held **inside the bundle** (`snapshot.json`). The developer's active local snapshot is not touched.
5. Resolve the assignment against the current repository as `prepare --config` does today (enrolled project from the pulled snapshot, safe relative paths). Role: see call 3 below.
6. Build the format 2 configuration with `toWorkflowConfiguration`, run the same lint and inventory checks as `prepare`, and write the bundle.

`std workflow prepare --config` keeps working and also gains per-step Briefs, using the active local snapshot as today.

### Bundle additions (format 2)

- `steps/<step-id>/BRIEF.md` and `steps/<step-id>/REFERENCES.md` (plus staged kit files) for every step, composed with `composeBriefWithReferences` using the step's profile as Role (fallback: assignment Role). The step's own instructions are appended to the task text for rule selection only if that matches how `resolveRules` uses task tags; otherwise the task stays the ticket text. (Builder's call, recorded in the plan.)
- `snapshot.json` when the bundle came from pull, with its sha256 in `bundle.json`.
- `bundle.json` records each step Brief's path and sha256 and a `source`: `{ kind: "pull", server, workflow: {key, version, digest}, catalog marker }` or `{ kind: "local" }`. The top-level `BRIEF.md` stays (assignment Role) for compatibility.
- The format 2 runbook gains revision 2 (call 4): at the start of every step, read `steps/<id>/BRIEF.md` and its references; the top-level Brief is background only.

### Runner

- `std workflow start` and `validate` already print "Next step: <id>" / "Next steps: …". They also print the Brief path for each ready step, e.g. `Next step: implement (brief: steps/implement/BRIEF.md)`.
- Integrity checks cover the new files: a changed step Brief or snapshot blocks validation exactly like a changed top-level Brief does today.

### Claude Code plugin skill

`plugin/skills/run-workflow/SKILL.md`: when the user asks to do a ticket with a Muster workflow, the agent (1) runs `std workflow pull` with the ticket as `--task-file`, (2) `std workflow start`, (3) loops: read the next step's Brief, do the step's work, write its submission, `std workflow validate`, until complete or paused, (4) reports pauses to the user rather than guessing. Other clients follow the same steps from `RUNBOOK.md`.

### Docs

`docs/portable-agent-workflow.md` gains a "Pull a workflow" section; `AGENTS.md` command list gains `std workflow pull`; the architecture doc's "This workflow does not download the MCP catalog" line is updated.

## Constraints

- Node ≥ 22.18, ESM, TypeScript 7 strict with `.ts` imports; zod 4 for every MCP response the CLI reads.
- `plugin/dist/std.mjs` must match `pnpm build` in every commit that changes runtime or core.
- `MUSTER_MCP_TOKEN` stays in the environment only.
- Canonical digests and `canonical.ts` are untouched.
- Format 2 remains "not yet release-verified"; this does not change that label.

## Failure cases the builder must handle

- Missing token, 401, non-loopback http origin (require https unless loopback), server without MCP (Worker): clear one-line errors.
- Workflow key not approved or not a workflow.
- Approvals change during the export: restart, never mix.
- A step profile that does not exist in the pulled snapshot: lint already errors; keep that.
- Repository not enrolled in any project of the pulled snapshot.
- `--dest` exists: refuse, as `prepare` does.

## Calls made after the builder check

These were open in the first draft; each is a call made for the user to check, not something they decided.

1. **Target paths.** Superseded by the user's decision in "Pull by key, standards on demand": paths are optional, and a run without them may change any file in the repository. (During the first implementation pull briefly required a path, because core's `isRelativePath` rejects `.`; the revision below avoids that by recording no paths instead of the root.)
2. **Which items are compiled.** Pull compiles every approved item except workflows other than the pulled one, so an unrelated broken workflow never blocks a pull. If the remaining catalog still fails `compileStandards`, pull stops and prints the diagnostics; the fix is a Change in the console.
3. **Default Role.** `--role` wins; otherwise the workflow item's `assignment_defaults.role`; otherwise the profile of the first step, in `workflowOrder`, that names one; otherwise pull refuses and asks for `--role`. (The first draft wrongly said the project carries `assignment_defaults`.)
4. **No break for existing runs.** The format 2 runbook gains revision 2 for bundles with per-step Briefs. Bundles and runs at revision 1 keep validating against the frozen revision 1 text; `manifestV2` accepts both.
5. **Snapshot identity.** A pulled snapshot uses org `muster` and a version derived from the catalog marker, so two pulls of the same approved catalog produce identical bytes.
6. **Catalog marker without a migration.** `export_standards` returns a marker that is the sha256 of the sorted `key@version:digest` list of every approved item, computed per call. If the marker differs between pages, the client restarts (up to 3 times). No Postgres migration.
7. **What a step profile changes.** It only chooses that step's Brief and is recorded per step in `bundle.json`. The assignment Role recorded in `handoff.json` is unchanged and still fixed for the run.
8. **Servers.** https to any host, http only to loopback. Only loopback is tested in this change.
9. **The word "pull" in Briefs.** Revision 2 of the runbook said "pull" inside a Brief means the staged `REFERENCES.md`; revision 3 (below) maps it to `std pull` against the bundle's pinned standards. Neither ever means running `std workflow pull` again during a run.

## Pull by key, standards on demand (user decision, 2026-12-13)

The user wants the agent to pull a workflow the way it pulls a Rule or an Agent Profile: by key, with nothing else declared up front. Standards for the files a step touches are pulled while the step works, as the Brief already tells agents to do (`pull {role, path}`, `pull {id}`, `pull {role, task}`). Pinning at pull time stays: every on-demand pull is answered from the bundle's pinned standards, never from the server.

### Behaviour

- **Pull by key.** `std workflow pull <workflow-key> --server <origin> --dest <dir> (--task <text> | --task-file <file>)` needs no paths. Positional paths stay allowed and still narrow the run. In Claude Code the agent can find the key with the MCP tools `list_workflows` or `get_standard`, as it does for Rules and Agent Profiles.
- **Briefs without paths.** With no paths, each step Brief is composed for the step's Role, the task and the enrolled project only (the Brief header shows `paths none`); rules tied to particular files arrive through on-demand pulls.
- **Open scope.** A format 2 run whose assignment lists no paths accepts a patch that changes any file in the repository. It must still apply to the approved base revision and change something. A run with paths keeps today's rule (only those paths). Format 1 is unchanged and still requires paths.
- **`std pull`.** A new command answers the Brief's pull requests from a bundle:
  - `std pull --bundle <dir> --role <role> --path <file>`: the Brief for that Role, the run's task and that file.
  - `std pull --bundle <dir> --role <role> --task <text>`: the Brief for that Role and another task, with no file.
  - `std pull --bundle <dir> --id <rule:id | kit:id>`: the full text of one Rule, or a Kit with its files.
  It reads the standards the bundle pinned: `snapshot.json` for a pulled bundle, or, for a bundle prepared locally, the active local snapshot only if its sha256 matches `bundle.json`. Otherwise it refuses and says to pull or prepare again. It never contacts a server and never changes the run.
- **Runbook revision 3** for format 2: at the start of each step read the step Brief; before editing a file run `std pull … --role <step role> --path <file>`; resolve `pull {id}` and `pull {role, task}` with `std pull`; when the assignment lists no paths, the plan step lists the files it intends to change and the review step checks the patch against that list. Revisions 1 and 2 stay frozen and accepted.
- **Skill.** The run-workflow skill pulls by key (asking the user or using `list_workflows` to pick the workflow), passes no paths unless the user names them, and pulls standards per file with `std pull`.

### Non-goals of this revision

- No live MCP calls during a run; `std pull` is offline against the bundle.
- No change to the console's download flow or to format 1.
- No machine check that a patch only touches the files the plan listed; the review step does that.

## Left to the builder

- Page size and exact catalog-marker field.
- Exact wording of CLI messages, following the existing CLI tone.
