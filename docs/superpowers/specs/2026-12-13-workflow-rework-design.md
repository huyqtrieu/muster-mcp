# Workflow rework: many team workflows, a drag-and-drop graph editor, multi-provider agents

Status: draft for review (2026-12-13)

## Intent

Teams need more than one fixed plan → implement → review sequence. People should be able to:

- configure many workflows;
- shape each one on a canvas by dragging steps and connecting them;
- give every step its own agent, with a provider (Claude Code, GitHub Copilot CLI, OpenAI Codex, Google Antigravity), a current model, and an effort level that provider actually supports;
- find and manage those workflows in one place.

The console still never launches agents. It authors workflow definitions, and operators run them with the `std` CLI and their own clients (PRODUCT.md, "Say the boundary").

## What exists today (constraints)

- **One workflow per browser.** `packages/web/src/features/workflows/Workflows.tsx` keeps a single configuration in `localStorage` (`muster.workflow-draft.v1:<email>`). It isn't shared or reviewed.
- **The three steps are fixed in the contract, not only the UI.** `packages/core/src/workflow.ts` (`format: 1`) and `std workflow prepare` / `handoff` (`RUNBOOK.md`, `handoff.json nextStep: plan|implement|review|complete`) hard-code the plan, implement and review gates. Release evidence in `docs/portable-agent-workflow.md` was recorded against them.
- **Per-agent model and effort exist only for Claude Code,** on Agent Profiles: `native.model` and `native.effort` with `claudeEffortLevels` in `packages/core/src/schema.ts`.
- **React Flow (`@xyflow/react`) is already a dependency.** The canvas is locked (`nodesDraggable={false}`).
- **Item kinds are enforced in three places:** the worker D1 and Nest Postgres migrations (`CHECK (kind IN (...))`) and the core `authoredItemSchema` discriminated union.

## Goals

1. Many workflows, shared by the team, with search, filters and status in a management view.
2. A canvas editor: add, drag, connect and delete steps; an inspector for the selected step; validation that explains problems in plain words.
3. Each agent step chooses provider → model → effort from a registry. The effort choices follow the chosen model. The registry offers "latest" aliases where the provider has them.
4. Starter templates encode the research findings below, so a new workflow starts from a good shape.
5. The existing fixed workflow keeps working (format 1 configs, the CLI, and the recorded evidence).

## Non-goals

- Launching, scheduling or monitoring agent runs from the console.
- Storing provider credentials or API keys.
- Free-form scripting inside steps. Steps reference Agent Profiles, Skills/Kits and gates; they don't embed code.

## Anti-goals (a failure even if it technically works)

- A model picker that lists models a provider doesn't offer, or effort levels a model rejects, with no warning.
- Graphs that can loop forever or reach a merge step that never gets its inputs.
- Losing the review guarantee: an unapproved workflow must not look as trustworthy as an approved one.

## Research: what makes multi-agent workflows effective

Sources: 2026 guides on multi-agent coding workflows and orchestration frameworks (LangGraph, CrewAI), and the "strong single agent baseline" paper (arXiv 2601.12307). The model docs are listed under "Provider registry".

1. **Explicit graph, typed handoffs.** Model the workflow as nodes and edges with declared inputs and outputs. Each step consumes a named artifact (plan, patch, review, research notes), not the previous agent's scratchpad. This is how the existing CLI already works (`approval.json`, patch digests), so it generalizes cleanly.
2. **Deterministic gates between agents.** Human approval, required checks and independent review are first-class nodes, not prose in a prompt.
3. **Bounded loops only.** "Changes requested → implement again" needs a maximum number of rounds and an exit to a human.
4. **Parallelism with isolation and a merge.** Fan-out works when each branch has its own checkout and a single explicit join step (compare and choose, or integrate). Unbounded peer chatter is a known failure mode, because it is hard to trace and prone to loops.
5. **Don't over-split.** A strong single agent is a hard baseline. Add a step only when it brings a different role, provider or gate. Templates should stay small.
6. **Independence where it matters.** Review should run in a different session, and ideally a different provider or model, from implementation.

## Approaches considered

| Approach | Trade-off | Decision |
| --- | --- | --- |
| **A. Workflows as a new authored kind (`workflow`)**, stored like Rules and Agent Profiles | Gets versions, drafts, review via Changes, history, catalog search and MCP read for free. Costs a migration in both backends and core schema/canonical/layout updates. | **Chosen.** Team-shared and reviewable is the point, and governance matches the rest of Muster. |
| B. Separate workflow tables and API in each backend | Freer schema evolution, but it duplicates versioning, review and permissions in two backends. | Rejected: double the work, with no review. |
| C. Keep browser storage and add multi-workflow tabs | Cheapest, but nothing is shared or managed. | Rejected: fails goal 1. |

For the CLI, the choice is between a big-bang rewrite of the fixed runner and adding format 2 beside format 1. **Chosen: phase it.** The CLI keeps format 1. Format 2 gets a generic graph runner in phase 3, so console work ships without waiting on it.

## Design

### Data model: `kind: workflow` (core)

```yaml
kind: workflow
id: team/feature-delivery          # path-style ID, like Rules
name: Feature delivery
description: Plan, build in parallel, review independently.
classification: { tags: [delivery] }   # discovery only, excluded from digest
assignment_defaults: { role: coder }   # optional; task and paths are supplied per run
steps:
  - id: plan
    type: agent                     # agent | gate | check
    label: Plan
    agent:
      provider: copilot-cli         # registry key
      model: claude-opus-5.5        # registry model ID, an alias ("auto", "opus"), or custom
      effort: high                  # must be allowed for that provider and model
      profile: planner              # optional Agent Profile ID (role instructions, done list)
      assets: [planning]            # reviewed Skill/Kit inventory keys
      output: plan                  # artifact this step produces
  - id: approve-plan
    type: gate                      # a human approves the exact input artifact
    input: plan
  - { id: implement, type: agent, agent: { provider: claude-code, model: sonnet, effort: medium, output: patch } }
  - { id: checks, type: check, input: patch }          # required checks pass on the exact patch
  - { id: review, type: agent, agent: { provider: codex, model: gpt-6.2-sol, effort: high, output: review }, independent_of: implement }
edges:
  - { from: plan, to: approve-plan }
  - { from: approve-plan, to: implement }
  - { from: implement, to: checks }
  - { from: checks, to: review }
  - { from: review, to: implement, when: changes_requested, max_rounds: 3 }
layout: { plan: { x: 0, y: 0 } }   # canvas positions; excluded from the digest like classification
```

**Validation** (core lint, shared by the console, both backends and the CLI):

- unique step IDs;
- exactly one start step;
- every step reachable from the start, and a path from every step to an end;
- any edge that goes back (a cycle) needs `when` and `max_rounds`, at most 10;
- a fan-out of two or more agent steps must rejoin at one step that consumes all branch outputs;
- each `input` must be produced upstream;
- `independent_of` must name an upstream agent step;
- provider, model and effort must match the registry (warnings for custom models, errors for impossible efforts).

### Provider registry (core, `packages/core/src/providers.ts`)

Data-only and versioned, with `verifiedAt` and `source` per provider so it can be refreshed in one place. Each model lists its effort levels and default. Effort values use one vocabulary, `none | minimal | low | medium | high | xhigh | max | ultra`, mapped to each provider's own labels. For example, Antigravity's "Extra" is `xhigh`. Custom model IDs are allowed with a warning and the provider-wide effort list. Values as read on 2026-12-12:

- **Claude Code** (code.claude.com/docs/en/model-config)
  - Aliases resolve to the newest model: `default`, `opus` → Opus 5.5, `sonnet` → Sonnet 5.5, `haiku` → Haiku 5.5, `fable` → Fable 5.2 (Fable 5 in Claude apps gateway sessions), `opusplan`, and the `[1m]` variants.
  - Pinned IDs: `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`.
  - Effort: low, medium, high, xhigh, max on Fable, Opus/Sonnet/Haiku 5.5, Opus/Sonnet 5 and Opus 4.8/4.7. Opus/Sonnet 4.6 have no xhigh.
  - Default effort is medium on Fable 5.2 and the 5.5 models.
  - Subagents set `model` and `effort` in their frontmatter.
- **GitHub Copilot CLI** (docs.github.com Copilot CLI command reference)
  - `--model` accepts `auto`.
  - Listed models (from a summary of the page, so verify before release): `claude-sonnet-5.5` (default), `claude-opus-5.5`, `claude-haiku-5.5`, `claude-haiku-4.5`, `gpt-6.2-sol`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6.2-astra`, `gpt-6-astra`, `gpt-6-luna`, `gpt-5.4`, `gpt-5.3-codex`, `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.7-flash`.
  - `--effort` takes low, medium, high, xhigh, max (max is for Anthropic models). The config also allows none and minimal on some models.
  - Custom agents set `model`/`models`, `modelPolicy` and `reasoningEffort`.
- **OpenAI Codex** (Codex config reference)
  - `model` is account-dependent; the docs' example is `gpt-6.2-sol`.
  - `model_reasoning_effort` takes values "such as" low, medium, high, xhigh, max, ultra, depending on the model. When unset, the model default applies.
  - Subagents use `agents.default_subagent_model` and `agents.default_subagent_reasoning_effort`.
  - The registry ships a short model list and encourages "account default" plus custom IDs.
- **Google Antigravity** (antigravity.google/docs/models)
  - Gemini 4 Neon (the default) and Gemini 4 Hydrogen: Low/Medium/High/Extra.
  - Gemini 4 Carbon and Gemini 4 Argon (Enterprise): Low/Medium/High.
  - Gemini 3.8/3.7/3.6 Flash: Low/Medium/High.
  - Gemini 3.1 Pro: Low/High.
  - Claude Opus 5.5: Low/Medium/High; its "(thinking)" variants list no levels.
  - Orchestrator (Neon) is a paired planner and executor that takes no per-step effort.
  - The default level is Medium where adjustable.

The CLI and Agent Profile native settings reuse this registry. `claudeEffortLevels` becomes the Claude Code entry.

### Console

- **Workflows management page** (`#/workflows`):
  - A dense table: name, ID, steps, providers used (chips), status (draft, in review, approved vN), last updated, author.
  - Search, filters for provider, status and tag, and sorting.
  - Row actions: open, duplicate, export JSON.
  - "New workflow" opens a template picker: blank, Plan → Implement → Review (today's flow), Parallel implement and compare, and Research → Plan → Build → Review.
  - The empty state offers to import the browser's old local configuration as a draft.
- **Workflow editor** (`#/workflows/<id>`):
  - A left palette of step types (agent, human gate, check) that drag onto the canvas.
  - The canvas is draggable: snap-to-grid, connect handles, delete, undo/redo, auto-layout, fit view, and keyboard support (arrow keys move the selection, Delete removes it).
  - The right inspector shows the selected step: label; provider → model → effort with dependent choices and a verified date; Agent Profile; assets; input and output. A selected edge shows its condition and max rounds.
  - Validation panel: each problem links to its node or edge.
  - The same save/submit flow as other items (Save draft, Submit for review), with a "Download configuration (format 2)" action.
- The catalog lists workflows under a "Workflows" kind too. MCP `list_standards` and `get_standard` serve approved workflows read-only.

### CLI (phase 3)

`std workflow prepare --config` accepts format 2. It writes a generated `RUNBOOK.md` per graph and `workflow-config.json`. `handoff` generalizes `nextStep` to step IDs and supports parallel branches, bounded rounds and gates. Format 1 behaves exactly as today. New release evidence is needed before claiming portability for format 2.

## Revision for the format 2 runner (2026-12-13, before Plan 3)

Plans 1 and 2 shipped the `workflow` kind with a single `input` per step and free-form output names. That is enough to draw a graph but not to run one: a join step can't name both branch outputs, and the runner can't tell a plan from a patch, so it can't apply the checks format 1 relies on (approved base revision, patch scope, required checks, independent review). Ruling R11 of Plan 1 deferred this to here. Decisions:

### Format changes (core, console)

- **`inputs: string[]` replaces `input`.** Each entry names an output produced upstream (or an upstream step ID, which means that step's output). A join step lists every branch output it consumes. Stored items and format 2 files that still carry `input: "x"` parse as `inputs: ["x"]`, so nothing already saved breaks; saving rewrites them.
- **Agent steps declare what they produce:** `agent.produces: plan | patch | review | notes` (default `notes`). The runner validates each kind differently:
  - `plan`: a plan file `{baseRevision, body, requiredChecks}`, as in format 1.
  - `patch`: a patch against the base revision of a plan listed in `inputs`, limited to the assignment's target paths.
  - `review`: findings plus a verdict, `approved` or `changes-requested`, about a patch listed in `inputs`.
  - `notes`: any text artifact (research, a comparison). It is recorded by digest only.
- **New lint rules:**
  - A `patch` step must list a `plan` output in `inputs`.
  - `review` and `check` steps must list a `patch` output.
  - A join consumes every branch output (this replaces the weaker single-input rule).
  - `when: approved | changes_requested` may only leave a `review` agent step or a gate.
  - `when: passed | failed` may only leave a check step.
  - An edge leaving a gate, a check or a `review` step needs `when`, so a rejection or failure never advances unconditionally (`workflow_unconditional_decision`).
  - A check or `review` step takes exactly one patch input (`workflow_multiple_patches`); a compare step chooses between patches.
  - A `patch` step with no gate approving its plan upstream gets a warning.
- **Templates follow the spec's shapes.** Research → Plan → Build → Checks → Review, and the parallel template's compare step consumes the plan and both patches and produces the chosen `patch`.

### Runner semantics (`std workflow`, format 2)

- **Prepare.** `prepare --config` accepts a format 2 file. It refuses one with lint errors. It writes `bundle.json` with `format: 2`, the workflow ref, and a `RUNBOOK.md` generated from the graph (format 2 runbook revision starts at 1). The Brief, references and inventory work as in format 1.
- **Ready steps.**
  - The start step is ready until accepted.
  - Any other step is ready when every incoming forward edge's source is accepted and that edge's condition matches the source's outcome. This makes joins wait for all branches.
  - Several steps can be ready at once, and the CLI prints `Next steps: a, b`.
- **Outcomes.**
  - Agent steps other than `review` end `done`.
  - Reviews and gates end `approved` or `changes-requested`.
  - Checks end `passed` or `failed` (failed if any required check failed or did not run).
  - If an outcome matches no outgoing edge of its step, the run pauses at that step with that reason. The one exception is a step with no forward outgoing edges, where `done`, `approved` or `passed` accepts the step and can end the run.
  - `changes-requested` and `failed` never end a run: with no edge to take them, they pause it, whether or not the step has outgoing edges. Completion likewise ignores an end step accepted with either.
- **Back edges.**
  - Following a back edge increments `round`.
  - It returns the target and every step reachable from it, side branches included, to "not accepted". Their old records stay in `history`.
  - The count per back edge is kept. The `max_rounds`+1st traversal pauses with "round limit reached; hand to a human" instead of looping.
- **Pauses and recovery.** Recovery works as in format 1.
  - An automatic pause (an outcome with no matching edge, or the round limit) keeps the run's state from before the submission: the step is not accepted. The pause records the step, the reason and the submission.
  - A corrected submission for the paused step clears the pause, for example checks run again with new verification, or a person's review after the round limit.
  - While paused, the run accepts only that, or a replacement that reopens the paused step.
- **Replacement.**
  - An accepted agent step may be submitted again with a different artifact, for example a new patch after checks fail, at round `round`+1.
  - Like a back edge, it reopens that step and every step reachable from it, keeping their old records in `history`. It does not count toward any back edge's `max_rounds`.
  - It is accepted only if its own checks pass. A resubmission with the same artifact is rejected, and no pause is recorded.
- **Completion.** The run is complete when no step is ready, the run is not paused, and at least one end step (no forward outgoing edges) is accepted with `done`, `approved` or `passed`.
- **Independence.**
  - A step with `independent_of: X` rejects a session ID used by any accepted or historical submission for X.
  - A `review` step also rejects the sessions of the step that produced its patch input and, transitively through each producer's patch inputs, of every step that produced a patch it was built from.
  - As in format 1, a `review` step rejects a session that already reviewed for it, in any round.
- **Returned patches.** As in format 1, a patch step rejects a patch whose digest matches an earlier acceptance of that step that a back edge reopened.
- **Provider.** Each agent submission's session names its `provider`, which must equal the step's provider. Model and effort are recorded as the operator's attestation and are not enforced.
- **Assets and capabilities.**
  - Step `assets` map to the reviewed inventory slots, with `review` mapping to `reviewer`.
  - Required capabilities by kind:
    - `plan`: `read-repository`, `write-plan`.
    - `patch`: `read-repository`, `edit-in-scope`.
    - `review`: `read-handoff`, `separate-session`, `read-only-review`.
    - `notes`: `read-repository`.
  - Gates and checks need no session. A gate records `{by, decision, inputs: {output: sha256}}`, and a check records a verification file bound to the patch digest and the plan's required checks.
- **Format 1 is untouched.** `std workflow` picks the format from `bundle.json`.
- **Release evidence.** Format 2 is not claimed portable until release evidence like format 1's has been recorded against it.

### Not in this revision

- Per-step Briefs for an Agent Profile's Role; the bundle keeps one Brief for the assignment's Role.
- Enforcing model or effort.
- Launching sessions.
- Unattended runs.

## Phases

1. **Core and storage:** the `workflow` kind, schema, lint, the provider registry, canonical/digest rules (layout and classification excluded), YAML layout `standards/workflows/<id>.yaml`, and D1 and Postgres migrations adding the kind. Catalog and MCP support.
2. **Console:** the management page, editor (drag and drop, inspector, validation), templates, local-config import, and Agent Profile effort reusing the registry.
3. **CLI runner for format 2** and docs, with release evidence.

## Left to the builder

Exact table columns and widths; React Flow node styling inside DESIGN.md (no side stripes, tokens only); undo/redo implementation; auto-layout algorithm (dagre or elkjs; prefer a small dependency); and the copy for validation messages.

## Calls made without the user (check these)

- Workflows become reviewed, versioned team items, like Rules.
- The console still doesn't run agents.
- The CLI's format 2 runner comes last; format 1 is kept.
- Registry values come from the providers' docs as read on 2026-12-12. Some Copilot and Codex lists came from page summaries and are marked to verify.
