# Workflow Rework, Plan 3: Format 2 Runner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let operators run a reviewed format 2 workflow offline with `std workflow prepare / start / validate`, with joins, bounded loops, gates, checks and independent review, while format 1 keeps working unchanged.

**Architecture:**
- **Format first.** Core gains `inputs[]` and `agent.produces` with stricter lint (Task 1), and the console catches up (Task 2).
- **Runtime layers.** The runtime adds:
  - a pure graph-run state machine (Task 3);
  - a format 2 prepare that writes a generated runbook (Task 4);
  - per-kind submission checks that reuse format 1's git and patch helpers (Task 5);
  - the `start`/`validate` commands, which dispatch on `bundle.json` format (Task 6).
- **Docs last.** Docs record the contract and say format 2 is unverified until release evidence exists (Task 7).

**Tech Stack:** TypeScript 7 (NodeNext, `.ts` imports), zod 4, node:test, esbuild bundle in `plugin/dist/std.mjs`, React 19 console for Task 2.

**Spec:** `docs/superpowers/specs/2026-12-13-workflow-rework-design.md`. The section "Revision for the format 2 runner" is binding for this plan.

**Depends on:** Plans 1 and 2 (merged in `main` at `a3316b7`).

## Global Constraints

- **Format 1 is frozen.** Every existing test in `packages/runtime/test/` passes unmodified. Format 1 output stays `Next step: plan|implement|review|complete`, and runbook revision 3 is unchanged.
- **Commands stay offline.** The handoff commands only write under the run directory and never launch sessions, fetch assets or run submitted commands.
- **Integrity.** Hash raw file bytes. Refs are `{path, sha256}` with safe relative paths, the same rules as format 1 (`workflow-files.ts`). Malformed, stale or out-of-scope inputs leave accepted state unchanged.
- **Edge IDs** are `${from}->${to}:${when ?? "always"}`, matching core's duplicate rule and the console.
- **Inventory slots** are `planning`, `tdd`, `verification` and `reviewer`. Step asset key `review` maps to slot `reviewer`.
- **Capabilities by kind:**
  - plan: `read-repository`, `write-plan`;
  - patch: `read-repository`, `edit-in-scope`;
  - review: `read-handoff`, `separate-session`, `read-only-review`;
  - notes: `read-repository`.
- **Format 2 runbook revision** starts at `1`, separate from format 1's `3`.
- **No new dependencies.** Any commit touching core or runtime regenerates and commits `plugin/dist/std.mjs` (`pnpm build`).
- **Copy.** Plain, sentence-case errors that say what to fix. Use glossary terms (Role, Agent Profile, Brief).

## Review Focus

1. **A join submitted early.** Submitting the join step while one parallel branch is unaccepted is rejected with "waiting for: <step>", and state is unchanged. Owner: Task 6, test `a join waits for every branch`.
2. **A loop past its limit.** "Changes requested" one more time than `max_rounds` pauses with "round limit reached; hand to a human" and doesn't reopen implement. Owner: Task 3, test `the round limit pauses instead of looping`.
3. **A reviewer reusing the implementer's session.** It is rejected (case-insensitive), including sessions from earlier rounds. Owner: Task 5, test `a review from an implementer session is rejected`.
4. **An old format 1 bundle under the new CLI.** It runs exactly as before. Owner: Task 6, test `format 1 bundles keep the format 1 contract` (start, then validate with a plan, prints `Next step: implement`).
5. **A format 2 config with lint errors or a mismatched workflow digest.** `prepare` refuses it with the lint codes and creates no bundle. Owner: Task 4, test `prepare refuses a workflow with lint errors`.

---

### Task 1: Core format revision (inputs, produces, lint)

**Files:**
- Modify: `packages/core/src/schema.ts` (`workflowStepSchema`, about lines 150-170)
- Modify: `packages/core/src/workflow-graph.ts` (lint, plus a new export)
- Modify: `packages/core/src/index.ts` (export the new function)
- Test: `packages/core/test/workflow-schema.test.mjs` and `packages/core/test/workflow-graph.test.mjs`
- Modify: `plugin/dist/std.mjs` (rebuild)

**Interfaces:**
- Produces:
  - `workflowStepSchema`:
    - `inputs: string[]` (nonblank, unique, at most 10, optional);
    - `agent.produces: "plan" | "patch" | "review" | "notes"` (optional; absent means `notes`);
    - `input` is removed from the output type.
    - A `z.preprocess` turns a legacy `input: "x"` into `inputs: ["x"]`. It rejects an object that has both.
  - `export type ArtifactKind = "plan" | "patch" | "review" | "notes"` and `export const producedKind = (step) => ArtifactKind | null` (null for gate and check).
  - `export function workflowEdges(item: Pick<WorkflowItem, "steps" | "edges">): { forward: WorkflowEdge[]; back: WorkflowEdge[] }`. It uses the same order-independent classification lint uses, and is exported from `@std/core` and `@std/core/workflow-graph`.
  - `export function resolveInput(item, stepId, name): { step: string; kind: ArtifactKind | null } | null`. It resolves an output name or upstream step ID to its producing upstream step.
- New lint codes, all severity error unless noted:
  - `workflow_patch_needs_plan`;
  - `workflow_needs_patch` (review and check steps);
  - `workflow_join_inputs` (a join that lacks a branch output; replaces `workflow_unjoined_branch`'s input part);
  - `workflow_condition_source` (a `when` from the wrong step type or kind);
  - `workflow_unapproved_plan` (warning: no gate lists the plan before a patch step).
  - The field path is `steps.N` or `edges.N`, as Plan 2's validation panel expects.

- [ ] **Step 1: Write the failing tests:**
  - `a legacy input parses as inputs`: `{ input: "plan" }` parses to `{ inputs: ["plan"] }`, and both fields together is a parse error.
  - `a patch step without a plan input is an error`: lint returns `workflow_patch_needs_plan` at `steps.<n>`.
  - `a join must consume every branch output`: two patch branches joined by a compare step with `inputs: ["plan"]` gives `workflow_join_inputs`; with `["plan", "patch-a", "patch-b"]` there are no errors.
  - `changes_requested may only leave a review or a gate`: from a check step it gives `workflow_condition_source`.
  - `workflowEdges splits forward and back edges in any order`: for all edge permutations of the plan → implement → review loop, `back` is exactly the `review->implement:changes_requested` edge.
- [ ] **Step 2:** Run `pnpm --dir packages/core test` (or `node --test packages/core/test`). Expect FAIL.
- [ ] **Step 3: Implement.** The canonical digest includes the new fields through `steps`. Don't touch `canonical.ts`.
- [ ] **Step 4:** Run `pnpm typecheck && pnpm test && pnpm build`. Expect PASS, with `plugin/dist` regenerated.
- [ ] **Step 5: Commit** with `Let workflow steps take several inputs and declare what they produce`.

### Task 2: Console catch-up (inspector, templates)

**Files:**
- Modify: `packages/web/src/features/workflows/Inspector.tsx`, `templates.ts`, `StepNode.tsx` and `graph.ts` (only if an action needs the new fields)
- Test: `packages/web/browser/workflows.cases.mjs` and `packages/web/browser/workflow-templates.test.mjs`

**Interfaces:**
- Consumes: Task 1's schema, `producedKind`, `resolveInput` and lint codes.
- **Inspector:**
  - An agent step gets a "Produces" select: Plan, Patch, Review, Notes.
  - Every step gets an "Inputs" checkbox group listing the upstream outputs (label `<output> (from <step label>)`).
  - An unknown stored value stays visible and checked, as it does today for single input.
- **Node card:** shows the produced kind as a small text label next to the output.
- **Templates:**
  - `plan-implement-review`: plan produces plan; implement produces patch with inputs `[plan]`; checks and review take `[patch]`.
  - `parallel-compare`: two patch steps from `[plan]`, then `compare` (produces patch, inputs `[plan, patch-claude, patch-codex]`), then checks `[patch]`, then review.
  - `research-build-review` becomes research (notes) → plan (plan, inputs `[research]`) → approve-plan gate → build (patch, `[plan]`) → checks → review. Keep the label "Research, build, review".
  - `blank`: one agent step that produces notes.

- [ ] **Step 1: Write the failing tests:**
  - `every template is valid` now also asserts that every patch step has a plan input and the compare step lists both patches.
  - Browser case `a join step takes both branch outputs`: tick two inputs on a step and expect the saved PUT body to have `inputs` of length 2.
  - Browser case `produces sets the artifact kind`: choose Patch, then save; the body has `agent.produces: "patch"`.
- [ ] **Step 2:** Run `pnpm --dir packages/web test` and `pnpm test`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `pnpm --dir packages/web typecheck && pnpm --dir packages/web test && pnpm test && pnpm build:app`. Expect PASS.
- [ ] **Step 5: Commit** with `Choose step inputs and artifact kinds in the workflow editor`.

### Task 3: Graph-run state machine (pure)

**Files:**
- Create: `packages/runtime/src/workflow-graph-run.ts`
- Test: `packages/runtime/test/workflow-graph-run.test.mjs`

**Interfaces:**
- Consumes: `workflowEdges`, `workflowOrder`, `resolveInput` and `producedKind` from core.
- Produces:
  - `type Outcome = "done" | "approved" | "changes-requested" | "passed" | "failed"`
  - `type Accepted = { record: Artifact; outcome: Outcome; artifact?: Artifact; round: number; sessions: string[] }`
  - `type RunState = { round: number; accepted: Record<string, Accepted>; rounds: Record<string, number>; history: Array<{ step: string; round: number; record: Artifact; sessions: string[] }> }`
  - `initialRun(): RunState`
  - `readySteps(graph, state): string[]`, in `workflowOrder` order.
  - `waitingFor(graph, state, step): string[]`: the unaccepted or not-taken predecessors.
  - `acceptStep(graph, state, step, entry): { state: RunState; pause?: string }`. It throws `Error("<step> is not ready; waiting for: a, b")` when the step isn't ready.
  - `isComplete(graph, state): boolean`
- Edge conditions map to outcomes:
  - `always` matches any outcome;
  - `approved` matches `approved`;
  - `changes_requested` matches `changes-requested`;
  - `passed` / `failed` match the same words.
- Back edges:
  - Following one increments `state.round` and `rounds[edgeId]`.
  - It moves the target and every step forward-reachable from the target up to and including the source from `accepted` into `history`.
  - Beyond `max_rounds` it returns `pause: "round limit reached; hand to a human"` with state unchanged except the source's acceptance.
- An outcome that matches no outgoing edge of a step with outgoing edges returns `pause: "<step> ended <outcome>, and no edge continues from it"`.

- [ ] **Step 1: Write the failing tests:**
  - `the start step is the only ready step`.
  - `a join waits for both branches`: after one branch is accepted, `readySteps` excludes the join and `waitingFor` names the other branch.
  - `changes requested reopens implement and everything after it`: round goes 1 → 2, and `accepted` keeps only plan and approve-plan.
  - `the round limit pauses instead of looping`: with `max_rounds: 2`, the third changes-requested pauses with the exact reason.
  - `a failed check with no failed edge pauses`.
  - `complete after the end step`: `isComplete` is true after review is approved and false before.
- [ ] **Step 2:** Run `node --test packages/runtime/test/workflow-graph-run.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.** Keep it pure: no I/O and no Date.
- [ ] **Step 4:** Run the test, then `pnpm typecheck`. Expect PASS.
- [ ] **Step 5: Commit** with `Model format 2 workflow runs as a pure state machine`.

### Task 4: Format 2 prepare and generated runbook

**Files:**
- Create: `packages/runtime/src/workflow-runbook-v2.ts` and `packages/runtime/src/workflow-records-v2.ts` (manifest v2 only here; Task 5 adds the rest)
- Modify: `packages/runtime/src/cli/workflow-prepare.ts` (parse `anyWorkflowConfiguration` and branch on `format`)
- Test: `packages/runtime/test/workflow-v2-prepare.test.mjs`
- Modify: `plugin/dist/std.mjs`

**Interfaces:**
- Produces:
  - `graphRunbookRevision = 1`
  - `renderGraphRunbook(config: WorkflowConfigurationV2): string`. It is deterministic and lists, in `workflowOrder`:
    - each step's type, produced kind, provider/model/effort, Agent Profile, assets (slot names), inputs and `independent_of`;
    - the submission fields for that kind (from the spec revision);
    - outgoing edges with their conditions and round limits;
    - the three commands with placeholders.
  - `manifestV2 = manifest.extend({ format: z.literal(2), workflow: z.strictObject({ key, version, digest }), runbook: artifact.extend({ path: z.literal("RUNBOOK.md"), revision: z.literal(1) }) })`
- Behavior:
  - `prepare --config <format 2 file>` runs `lintWorkflow({steps, edges}, { agentProfiles: <snapshot agent IDs> })` and refuses on any error, printing `code at field: message` lines.
  - Every step's assets must exist in the inventory (after the `review` → `reviewer` mapping).
  - It writes BRIEF.md, REFERENCES.md, the inventory, `workflow-config.json` (the config with the resolved assignment), the generated RUNBOOK.md and `bundle.json` (format 2, written last).
  - Format 1 configs go through the unchanged path.

- [ ] **Step 1: Write the failing tests:**
  - `prepare writes a format 2 bundle`: `bundle.json` has `format: 2` and `workflow.key`. RUNBOOK.md contains the step headings in order and "at most 3 rounds".
  - `prepare refuses a workflow with lint errors`: a config with a patch step lacking a plan input exits non-zero, names `workflow_patch_needs_plan`, and leaves no dest directory.
  - `the runbook is deterministic`: two prepares of the same config give byte-identical RUNBOOK.md.
  - `format 1 prepare is unchanged`: the existing `workflow.test.mjs` passes untouched.
- [ ] **Step 2:** Run `node --test packages/runtime/test/workflow-v2-prepare.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.** Follow the existing tests' fixture pattern (temp `STD_HOME`, built corpus, enrolled git repo).
- [ ] **Step 4:** Run `pnpm typecheck && pnpm test && pnpm build`. Expect PASS.
- [ ] **Step 5: Commit** with `Prepare format 2 workflow bundles with a generated runbook`.

### Task 5: Format 2 submissions and per-kind checks

**Files:**
- Modify: `packages/runtime/src/workflow-records-v2.ts` (add the handoff and submission schemas)
- Create: `packages/runtime/src/workflow-checks-v2.ts`
- Modify: `packages/runtime/src/cli/workflow-handoff.ts` only to export shared helpers it already has (`checkAssets`, session checks) without changing their behavior
- Test: `packages/runtime/test/workflow-v2-checks.test.mjs`

**Interfaces:**
- Consumes: Task 3's `Accepted` and `RunState`; `checkBase` and `checkPatch` (`workflow-git.ts`); format 1's `plan` and `verification` schemas (`workflow-records.ts`).
- Produces:
  - `handoffV2`: the format 1 identity fields with `format: 2`, plus:
    - `inventorySha256`, `assignment`, `snapshot`, `briefSha256`, `workflow` ref;
    - `ready: string[]`;
    - `accepted`, `rounds`, `history` (Task 3 shapes);
    - `pause?: { at: string; reason: string; input?: Artifact }`.
  - `submissionV2`: identity (`format: 2`) plus `step: <step id>`, discriminated by `kind`:
    - `plan`: `{ session, plan: Ref }`
    - `patch`: `{ session, baseRevision, planSha256, patch: Ref }`
    - `review`: `{ session, mode: "manual", patchSha256, findings: Ref, verdict }`
    - `notes`: `{ session, notes: Ref }`
    - `gate`: `{ approval: { by, decision: "approved" | "changes-requested", inputs: Record<string, sha256> } }`
    - `check`: `{ verification: Ref }`, using format 1's verification schema bound to the patch digest
    - `pause`: `{ at: <step id>, reason }`
    - `session` extends format 1's session with `provider` (required) plus `model?` and `effort?`.
  - `checkSubmissionV2(ctx, graph, state, submission): Promise<Accepted>`. It throws plain errors, enforcing:
    - the kind matches the step;
    - the session provider equals the step's provider;
    - capabilities and asset entrypoint digests match (slot mapping as in Global Constraints);
    - patch: base equals the plan input's accepted `baseRevision` and stays inside the target paths (`checkPatch`);
    - check: every required check from that plan appears once with matching command, and the outcome is `passed` only if all passed;
    - gate: `inputs` digests equal the accepted artifacts of its inputs;
    - review: `patchSha256` equals the accepted patch input;
    - independence: `independent_of` sessions, plus the sessions that produced the reviewed patch, compared case-insensitively across `history`.

- [ ] **Step 1: Write the failing tests:**
  - `a review from an implementer session is rejected` (also with a different letter case, and from an earlier round in `history`).
  - `a patch outside the target paths is rejected`.
  - `a gate must approve the exact plan digest`.
  - `a check missing a required check fails, and one not-run check fails`.
  - `a session from the wrong provider is rejected` (message names both providers).
- [ ] **Step 2:** Run `node --test packages/runtime/test/workflow-v2-checks.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.** Reuse the format 1 helpers; don't copy their bodies.
- [ ] **Step 4:** Run `pnpm typecheck && pnpm test`. Expect PASS, with every format 1 test untouched.
- [ ] **Step 5: Commit** with `Check format 2 submissions by artifact kind`.

### Task 6: `start` and `validate` for format 2

**Files:**
- Create: `packages/runtime/src/cli/workflow-handoff-v2.ts`
- Modify: `packages/runtime/src/cli/workflow-handoff.ts` (dispatch on `bundle.json` `format`, keeping format 1 code paths byte-for-byte in behavior)
- Modify: `packages/runtime/src/cli.ts` (usage text mentions format 2 output)
- Test: `packages/runtime/test/workflow-v2-handoff.test.mjs`
- Modify: `plugin/dist/std.mjs`

**Interfaces:**
- Consumes: Tasks 3-5.
- Behavior:
  - `start` validates the v2 manifest, artifacts and inventory as format 1 does, and writes `handoff.json` (`handoffV2`) with `ready` = the start step.
  - `validate` without `--input` re-checks accepted artifacts and prints the ready steps.
  - `validate --input <file>`:
    - parses `submissionV2`, then requires that the step is in `ready`; otherwise it exits 1 with "<step> is not ready; waiting for: …";
    - runs `checkSubmissionV2`, then `acceptStep`, and saves.
  - Output:
    - one ready step: `Next step: <id>`;
    - several: `Next steps: <a>, <b>`;
    - done: `Next step: complete`;
    - paused: exit 1 and `Paused at <step>: <reason>` on stderr.
  - A `pause` submission records the pause. Only an accepted submission for the paused step clears it, as in format 1.

- [ ] **Step 1: Write the failing tests:**
  - `plan, gate, implement, checks and review run to complete`: this is the main template end to end with real git fixtures. Round 1 gets changes requested and round 2 is approved; expect `Next step: complete`.
  - `a join waits for every branch`: in parallel-compare, submitting compare after one branch exits 1 with "waiting for: implement-codex", and `handoff.json` bytes are unchanged.
  - `parallel branches are both ready`: after the plan is approved, stdout is `Next steps: implement-claude, implement-codex`.
  - `format 1 bundles keep the format 1 contract`: start, then validate with a plan prints `Next step: implement`.
- [ ] **Step 2:** Run `node --test packages/runtime/test/workflow-v2-handoff.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `pnpm typecheck && pnpm test && pnpm build`. Expect PASS, with `plugin/dist` regenerated.
- [ ] **Step 5: Commit** with `Run format 2 workflows with std workflow start and validate`.

### Task 7: Docs and release gate

**Files:**
- Modify: `docs/portable-agent-workflow.md`:
  - a new "Format 2 workflows" section covering the prepare flags, ready steps, the data contract from Task 5 and the examples;
  - the capability matrix keeps its rows, and a note says format 2 is unverified;
  - a new "What format 2 release evidence needs to show" list: an operator-assisted run of the main template across two providers with a changes-requested round, and a parallel-compare run.
- Modify: `README.md` (CLI usage line only, if it lists the workflow commands)
- Modify: `AGENTS.md` ("Offline runtime" bullet: format 1 and format 2)
- Modify: `packages/web/src/features/workflows/DownloadConfiguration.tsx` (copy only: the dialog says `std workflow prepare --config muster-workflow.json` prepares it, and that format 2 runs are not yet release-verified)
- Test: the existing browser case for the download dialog, with its copy updated

- [ ] **Step 1:** Update the download dialog's browser case to expect the new copy. Run it and expect FAIL.
- [ ] **Step 2:** Write the docs and copy. Every command in the docs must match the CLI usage text exactly.
- [ ] **Step 3:** Run `pnpm --dir packages/web test && pnpm typecheck && pnpm test`. Expect PASS. Then run `STD_HOME="$(mktemp -d)" node plugin/dist/std.mjs workflow prepare --help` or the usage error, and check that it matches the docs.
- [ ] **Step 4: Commit** with `Document format 2 workflow runs and their release gate`.

## After this plan

Recording real release evidence for format 2 is operator work with real clients, not something a subagent can fake. Track it as a follow-up, in the same style as the format 1 evidence in `docs/portable-agent-workflow.md`.
