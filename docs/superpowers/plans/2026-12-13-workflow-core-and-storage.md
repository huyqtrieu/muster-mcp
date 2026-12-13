# Workflow Rework, Plan 1: Core and Storage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `workflow` a first-class authored item kind with a validated agent graph and a provider/model/effort registry, stored and reviewed by both backends and readable over MCP.

**Architecture:** `@std/core` gains the provider registry (`providers.ts`), the workflow item schema and graph lint (`workflow-graph.ts`), and canonical, layout and export support. Both backends allow the new kind through one migration each. Everything else (versions, drafts, Changes, catalog, MCP) already works per kind, so it needs only the kind added to its enums.

**Tech Stack:** TypeScript 7 (strict, NodeNext, `.ts` imports), zod 4, node:test, Cloudflare D1 (SQLite), PostgreSQL via TypeORM.

**Spec:** `docs/superpowers/specs/2026-12-13-workflow-rework-design.md`

## Global Constraints

- Node >= 22.18, pnpm 12.28.0. Use `pnpm install --frozen-lockfile`. Add no new runtime dependencies in this plan.
- Item keys are `kind:id`. A workflow ID is a path ID like Rule IDs (`team/feature-delivery`), validated by the existing `path` schema.
- The workflow digest excludes `layout` and `classification`, and covers every other workflow field.
- Effort vocabulary, verbatim: `none | minimal | low | medium | high | xhigh | max | ultra`.
- Provider keys stay the existing ones: `claude-code`, `copilot-cli`, `codex`, `antigravity`.
- Each registry provider records `verifiedAt: "2026-12-12"` and its `source` URL. Copilot and Codex model lists carry `confidence: "summary"`; Claude Code and Antigravity carry `confidence: "docs"`.
- Back edges need `when` and `max_rounds`, with `1 <= max_rounds <= 10`.
- Format 1 workflow configs and `std workflow prepare` keep working unchanged.
- Run `pnpm typecheck && pnpm test && pnpm build` before each commit. `plugin/dist/std.mjs` must match `pnpm build`.

## Review Focus

1. **A workflow with a cycle and no `max_rounds`.** Lint must report an error naming the edge, not hang. Owner: Task 3, test `lint rejects an unbounded back edge`.
2. **A step that references an Agent Profile ID that doesn't exist.** Expect a warning, not an error, because profiles may be authored later. Owner: Task 3, test `lint warns about a missing Agent Profile`.
3. **Changing only the canvas layout.** The digest must not change, so no new review is needed. Owner: Task 2, test `layout does not change the workflow digest`.
4. **An effort the chosen model doesn't support** (Gemini 3.1 Pro with `medium`). Expect an error that lists the allowed levels `low, high`. Owner: Task 1 (helper) and Task 3 (lint).
5. **An existing D1 database with items and Changes.** The migration must keep every row and foreign key, and old kinds must still save afterwards. Owner: Task 5, test `migration keeps existing items and accepts workflow`.

---

### Task 1: Provider registry

**Files:**
- Create: `packages/core/src/providers.ts`
- Modify: `packages/core/src/index.ts` (export the registry API)
- Modify: `packages/core/src/schema.ts` (derive `claudeEffortLevels` from the registry)
- Modify: `packages/core/package.json` (`"./providers": "./src/providers.ts"`)
- Test: `packages/core/test/providers.test.mjs`

**Interfaces:**
- Produces:
  - `effortLevels`: a readonly tuple of the eight levels in vocabulary order. `type Effort = typeof effortLevels[number]`.
  - `type ProviderModel = { id: string; label: string; efforts: readonly Effort[]; defaultEffort?: Effort; alias?: true; resolvesTo?: string; latest?: true; legacy?: true }`.
  - `type Provider = { id: WorkflowClient; label: string; source: string; verifiedAt: string; confidence: "docs" | "summary"; defaultModel: string; models: readonly ProviderModel[]; effortLabels?: Partial<Record<Effort, string>>; providerEfforts: readonly Effort[] }`.
  - `providers: Readonly<Record<WorkflowClient, Provider>>`.
  - `effortsFor(provider: WorkflowClient, model: string): { efforts: readonly Effort[]; known: boolean }`. A known model returns its own list. An unknown model returns `providerEfforts` with `known: false`.
  - `checkAgentChoice(choice: { provider: string; model?: string; effort?: string }): { severity: "error" | "warning"; field: "provider" | "model" | "effort"; message: string }[]`.
- Consumes: `WorkflowClient` from `packages/core/src/workflow.ts`.

Registry data, verbatim from the spec's "Provider registry" section:

- **claude-code**
  - Aliases: `default`, `opus` → `claude-opus-5-5`, `sonnet` → `claude-sonnet-5-5`, `haiku` → `claude-haiku-5-5`, `fable` → `claude-fable-5-2`, `opusplan`, `opus[1m]`, `sonnet[1m]`.
  - Pinned IDs: the four IDs above, plus `claude-opus-4-6` and `claude-sonnet-4-6` marked `legacy`.
  - Efforts: low, medium, high, xhigh, max on 5.x and Fable; low, medium, high, max on 4.6.
  - `defaultEffort: "medium"` on Fable 5.2 and the 5.5 models.
  - `defaultModel: "default"`.
- **copilot-cli**
  - `auto` (alias), `claude-sonnet-5.5` (default), `claude-opus-5.5`, `claude-haiku-5.5`, `claude-haiku-4.5`, `gpt-6.2-sol`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6.2-astra`, `gpt-6-astra`, `gpt-6-luna`, `gpt-5.4`, `gpt-5.3-codex`, `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.7-flash`.
  - Efforts: low, medium, high, xhigh, max on Anthropic models; low, medium, high, xhigh on the others.
  - `providerEfforts`: none, minimal, low, medium, high, xhigh, max.
- **codex**
  - `account-default` (alias, label "Account default") and `gpt-6.2-sol`.
  - `providerEfforts`: low, medium, high, xhigh, max, ultra. No `defaultEffort` (the model default applies).
- **antigravity**
  - Gemini 4 Neon (`defaultModel`) and Gemini 4 Hydrogen: low, medium, high, xhigh.
  - Gemini 4 Carbon and Gemini 4 Argon: low, medium, high.
  - Gemini 3.8/3.7/3.6 Flash: low, medium, high.
  - Gemini 3.1 Pro: low, high, `defaultEffort: "high"`.
  - Claude Opus 5.5: low, medium, high.
  - Orchestrator (Neon): `efforts: []`.
  - Otherwise `defaultEffort: "medium"`. `effortLabels: { xhigh: "Extra" }`.
  - Use display names as IDs (for example `Gemini 4 Neon`), because the CLI takes `--model "Orchestrator (Neon)"`.

- [ ] **Step 1: Write the failing tests** in `providers.test.mjs`:
  - `every provider lists a default model that exists`: for each provider, `models.some(m => m.id === defaultModel)`.
  - `Gemini 3.1 Pro only allows low and high`: `assert.deepEqual(effortsFor("antigravity", "Gemini 3.1 Pro").efforts, ["low", "high"])`.
  - `unknown models fall back to provider efforts`: `effortsFor("codex", "gpt-7-x")` deep-equals `{ efforts: ["low","medium","high","xhigh","max","ultra"], known: false }`.
  - `checkAgentChoice flags an unsupported effort with allowed values`: `checkAgentChoice({ provider: "antigravity", model: "Gemini 3.1 Pro", effort: "medium" })` has one error on `effort` whose message includes `"low, high"`.
  - `checkAgentChoice warns about custom models`: `{ provider: "claude-code", model: "my-proxy-model" }` gives one warning on `model`.
  - `claudeEffortLevels still matches Claude Code 5.x`: deep-equals `["low","medium","high","xhigh","max"]`.
- [ ] **Step 2: Run** `node --test packages/core/test/providers.test.mjs`. Expect FAIL (module not found).
- [ ] **Step 3: Implement** `providers.ts` as plain data plus the two functions. Set `claudeEffortLevels` in `schema.ts` to `providers["claude-code"].models.find(m => m.id === "claude-opus-5-5")!.efforts`, kept as a const tuple type for `z.enum`.
- [ ] **Step 4: Run** `node --test packages/core/test` and `pnpm --filter @std/core typecheck`. Expect PASS.
- [ ] **Step 5: Commit** with the message `Add a provider, model and effort registry`.

### Task 2: The `workflow` item kind

**Files:**
- Modify: `packages/core/src/schema.ts` (add `workflow` to `authoredItemSchema`)
- Modify: `packages/core/src/canonical.ts` (field list)
- Modify: `packages/core/src/authoring.ts:24` (add `"workflow"` to `itemKinds`)
- Modify: `packages/core/src/classification.ts` (`isClassifiable` includes `workflow`)
- Modify: `packages/core/src/workflow.ts` (add format 2 export)
- Test: `packages/core/test/canonical.test.mjs`, `packages/core/test/workflow-schema.test.mjs`

**Interfaces:**
- Produces:
  - `type WorkflowItem = Extract<AuthoredItem, { kind: "workflow" }>`.
  - Schema fields:
    - `kind`, `id` (path), `name` (1..120 chars), `description?`, `classification?`;
    - `assignment_defaults?: { role?: string }`;
    - `steps`: 1..50 entries of `{ id: /^[a-z][a-z0-9-]{0,39}$/, label (1..60 chars), type: "agent" | "gate" | "check", input?: string, independent_of?: string, agent?: { provider: string; model?: string; effort?: string; profile?: string; assets?: string[]; instructions?: string (<= 2000 chars); output?: string } }`. `agent` is required for `type: "agent"` and forbidden otherwise;
    - `edges`: `{ from: string; to: string; when?: "approved" | "changes_requested" | "passed" | "failed"; max_rounds?: number }[]`;
    - `layout?: Record<stepId, { x: number; y: number }>`.
  - `workflowConfigurationV2`: a zod schema for `{ format: 2, workflow: { key, version, digest }, name, assignment: { role, task, paths }, steps, edges }`.
  - `toWorkflowConfiguration(item: WorkflowItem, ref: { key: string; version: number; digest: string }, assignment: { role: string; task: string; paths: string[] }): WorkflowConfigurationV2`. It drops `layout` and `classification`.
  - `workflowConfiguration` (format 1) is unchanged. Add `anyWorkflowConfiguration = z.discriminatedUnion("format", [...])`.
- Canonical fields for `workflow`: `["name", "description", "assignment_defaults", "steps", "edges"]`. Add `"steps[].agent.assets"` to the order-insensitive `sets` only if the path encoding supports it. Otherwise keep the asset order (assets are ordered by intent) and note it in a comment.

- [ ] **Step 1: Write the failing tests:**
  - `workflow-schema.test.mjs`, `accepts the Plan → Implement → Review template`: a full item parses.
  - `rejects an agent step without agent settings`: `authoredItemSchema.safeParse(...)` fails at path `["steps", 0, "agent"]`.
  - `toWorkflowConfiguration drops layout and classification`: the result has no `layout` key and has `format: 2`.
  - `canonical.test.mjs`, `layout does not change the workflow digest`: `digest(a) === digest({ ...a, layout: { plan: { x: 9, y: 9 } } })`.
  - `a model change does change the workflow digest`.
- [ ] **Step 2: Run** `node --test packages/core/test`. Expect the new tests to FAIL.
- [ ] **Step 3: Implement** the schema, canonical fields, `itemKinds`, `isClassifiable` and the format 2 export.
- [ ] **Step 4: Run** `pnpm --filter @std/core test && pnpm typecheck`. Expect PASS. Fix any exhaustive `switch` on kind that `tsc` reports, for example in `export-native.ts`: workflows aren't exported natively.
- [ ] **Step 5: Commit** with the message `Add the workflow item kind`.

### Task 3: Workflow graph lint

**Files:**
- Create: `packages/core/src/workflow-graph.ts`
- Modify: `packages/core/src/lint.ts` (call it for `kind === "workflow"`, passing the known Agent Profile IDs)
- Test: `packages/core/test/workflow-graph.test.mjs`

**Interfaces:**
- Produces:
  - `lintWorkflow(item: WorkflowItem, context: { agentProfiles: ReadonlySet<string> | null }): LintDiagnostic[]`, using the existing `LintDiagnostic` shape and codes prefixed `workflow_`.
  - `workflowOrder(item: WorkflowItem): string[]`: a topological order that ignores back edges. Plan 2 uses it for auto-layout.
- Rules and codes. Each message names the step or edge (`from → to`):
  - `workflow_duplicate_step`;
  - `workflow_unknown_step` (an edge endpoint that doesn't exist);
  - `workflow_start` (needs exactly one step with no incoming forward edge);
  - `workflow_unreachable`;
  - `workflow_dead_end` (no path to a step without outgoing edges);
  - `workflow_unbounded_loop` (a back edge without `when` or `max_rounds`);
  - `workflow_round_limit` (`max_rounds` outside 1..10);
  - `workflow_unjoined_branch` (two or more parallel agent branches that don't meet at one step whose `input` is set);
  - `workflow_input` (`input` not produced upstream);
  - `workflow_independence` (`independent_of` is not an upstream agent step);
  - `workflow_agent_choice`, mapped from `checkAgentChoice`;
  - `workflow_profile_missing` (a warning; skip it when `agentProfiles` is null).
- Back-edge detection: a DFS from the start, where an edge to a step on the current DFS stack is a back edge.

- [ ] **Step 1: Write the failing tests.** Each test builds the smallest workflow that triggers exactly one code:
  - `lint accepts the Plan → Implement → Review template` returns `[]`;
  - `lint rejects an unbounded back edge` gives code `workflow_unbounded_loop`, and its message contains `review → implement`;
  - `lint rejects a round limit of 11`;
  - `lint finds an unreachable step`;
  - `lint finds a branch that never joins`;
  - `lint rejects an input nobody produces`;
  - `lint rejects review independent of a later step`;
  - `lint rejects Gemini 3.1 Pro at medium effort`;
  - `lint warns about a missing Agent Profile` gives a warning, not an error;
  - `workflowOrder ignores the review loop` deep-equals `["plan","approve-plan","implement","checks","review"]`.
- [ ] **Step 2: Run** `node --test packages/core/test/workflow-graph.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement** `workflow-graph.ts` and wire it into `lintStandards`.
- [ ] **Step 4: Run** `pnpm --filter @std/core test`. Expect PASS.
- [ ] **Step 5: Commit** with the message `Validate workflow graphs`.

### Task 4: Offline layout and export

**Files:**
- Modify: `packages/core/src/layout.ts` (`identity()` maps `workflows/<id>.yaml` to `workflow:<id>`)
- Modify: `packages/core/src/export-standards.ts` (write `workflows/<id>.yaml`)
- Modify: `docs/architecture.md` (add `workflows/<id>.yaml` to the standards directory tree)
- Test: `packages/core/test/layout.test.mjs`

**Interfaces:**
- Consumes: the Task 2 schema.
- Produces: `loadStandards` returns workflow items, and `renderStandards` round-trips them.

- [ ] **Step 1: Write the failing test** `a workflow file round-trips through load and export`: load `workflows/team/feature-delivery.yaml`, render it, and expect identical text. Also add `a workflow file whose id disagrees with its path is rejected`.
- [ ] **Step 2: Run** `node --test packages/core/test/layout.test.mjs`. Expect FAIL.
- [ ] **Step 3: Implement** the identity mapping and export path. Snapshot compile ignores workflows: `compileStandards` keeps its item union as rule, kit, agent.
- [ ] **Step 4: Run** `pnpm test && pnpm build`. Expect PASS. Commit the updated `plugin/dist/std.mjs` if it changed.
- [ ] **Step 5: Commit** with the message `Load and export workflow files`.

### Task 5: D1 migration (worker)

**Files:**
- Create: `packages/worker/migrations/0003_workflow_kind.sql`
- Test: `packages/worker/test/authoring.test.mjs`

**Interfaces:**
- Produces: the worker `item.kind` CHECK allows `'workflow'`.

SQLite can't change a CHECK in place. Rebuild `item`:
- `PRAGMA defer_foreign_keys = ON`;
- `CREATE TABLE item_next` with the new CHECK and the same columns, foreign keys and the `key = kind || ':' || id` check;
- `INSERT INTO item_next SELECT * FROM item`, `DROP TABLE item`, `ALTER TABLE item_next RENAME TO item`;
- recreate every index and trigger `0001_authoring.sql` and `0002` defined on `item` (copy them verbatim).

- [ ] **Step 1: Write the failing tests:**
  - `migration keeps existing items and accepts workflow`: seed a Rule with an approved version and an open Change through the existing harness. Apply migrations, save a `workflow:team/delivery` draft, and expect HTTP 200. Then submit and approve the Workflow, and expect the Rule's approved pointer and the Change to be unchanged.
  - `a workflow draft with an invalid graph is rejected`: expect 422 with diagnostic code `workflow_unbounded_loop`.
- [ ] **Step 2: Run** `pnpm --dir packages/worker test`. Expect FAIL (CHECK constraint failed).
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** `pnpm --dir packages/worker test && pnpm --dir packages/worker db:migrate` against a copy of a seeded local D1. Expect PASS, with the item count unchanged.
- [ ] **Step 5: Commit** with the message `Allow workflow items in the D1 backend`.

### Task 6: Postgres migration and MCP (server)

**Files:**
- Create: `packages/server/src/migrations/workflow-kind.ts` (class `WorkflowKind1797200000000`, registered wherever `LiveReviewIndex1797087060000` is listed)
- Test: `packages/server/test/mcp.test.mjs`; the shared suite `packages/worker/test/authoring.test.mjs` under `STD_AUTHORING_BACKEND=postgres`

**Interfaces:**
- Produces:
  - Postgres `item.kind` allows `workflow`: `ALTER TABLE item DROP CONSTRAINT item_kind_check, ADD CONSTRAINT item_kind_check CHECK (kind IN (...,'workflow'))`. Verify the generated constraint name first with `\d item` in a test database.
  - MCP `list_standards` accepts `kind: "workflow"` (through `itemKinds`). `get_standard` returns approved workflows.

- [ ] **Step 1: Write the failing test** `MCP lists and reads an approved workflow` in `mcp.test.mjs`: approve a workflow, call `list_standards({ kind: "workflow" })`, and expect its key; `get_standard` returns `steps`.
- [ ] **Step 2: Run** `pnpm build:server && pnpm test:postgres` (needs `STD_AUTHORING_TEST_DATABASE_URL`). Expect FAIL.
- [ ] **Step 3: Write the migration.** `down()` restores the old constraint only when no workflow rows exist, and otherwise throws with a clear message.
- [ ] **Step 4: Run** `pnpm test:postgres`. Expect PASS, including the Task 5 cases under Postgres.
- [ ] **Step 5: Commit** with the message `Allow and serve workflow items in the Nest backend`.
