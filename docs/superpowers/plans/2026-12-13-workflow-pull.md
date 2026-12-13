# Pull an Approved Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A developer's coding agent runs `std workflow pull` to fetch an approved workflow and the approved standards from Muster's MCP endpoint, gets a bundle with one Brief per agent step, and the runner points it at the right Brief at every step.

**Architecture:** Two read-only MCP tools on the Nest server (`export_standards`, `list_workflows`). The runtime gains per-step Briefs in format 2 bundles (runbook revision 2, revision 1 still accepted), then a `pull` command that reads the server with the MCP client SDK, compiles the approved items into a snapshot kept inside the bundle, and stages the bundle through the same code as `prepare --config`. A Claude Code plugin skill drives pull → start → step loop → validate.

**Tech Stack:** Node ≥ 22.18 ESM, TypeScript 7 strict (`.ts` imports, `import type`), zod 4, NestJS + TypeORM (server), `@modelcontextprotocol/server` 2.4.0 / `@modelcontextprotocol/client` 2.4.0, esbuild bundle `plugin/dist/std.mjs`, node:test `.mjs` tests.

**Spec:** `docs/superpowers/specs/2026-12-13-workflow-pull-design.md`

## Global Constraints

- `MUSTER_MCP_TOKEN` is read from the environment only; it never appears in any file the CLI writes, in stdout, or in stderr.
- MCP stays read-only and returns approved versions only; never drafts or open Changes.
- Standards are pinned at pull time; one pull never mixes versions from two catalog states.
- The developer's active local snapshot (`STD_HOME`) is never modified by `pull`.
- Format 1 runs and runbook revision 3 are untouched. Format 2 bundles and runs at runbook revision 1 keep validating.
- `plugin/dist/std.mjs` must match `pnpm build` in every commit that changes runtime or core code.
- `packages/core/src/canonical.ts` and item digests are not changed.
- http is allowed only for loopback origins (`127.0.0.1`, `::1`, `localhost`); any other host needs https.
- Briefs stay advisory; no copy calls them enforcement.
- Commit subjects: imperative sentence case describing the user-visible effect; every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before claiming done: `pnpm build:app && pnpm typecheck && pnpm test && pnpm build` with `plugin/dist` clean.

## Review Focus

1. Approvals land between export pages → pull restarts and never writes a bundle mixing versions (Task 4 test `pull restarts when the catalog changes mid-export`).
2. The token never leaks: not in bundle files, stdout or stderr, including on 401 (Task 4 test `pull never writes or prints the token`).
3. An existing revision 1 format 2 bundle and a run already started from it still validate after this change (Task 3 test `a revision 1 bundle still starts and validates`).
4. An agent step without a profile gets a Brief for the assignment Role, and a gate or check step gets none (Task 3 test `agent steps without a profile use the assignment role`).
5. The repository is not enrolled in any project of the pulled catalog → clear error and no `--dest` directory created (Task 4 test `pull refuses an unenrolled repository without writing`).

---

### Task 1: Read-only MCP tools for workflows and the approved export

**Files:**
- Modify: `packages/server/src/catalog/approved-standards.service.ts`
- Modify: `packages/server/src/mcp/standards-tools.ts`
- Create: `packages/server/test-support/mcp-stub.mjs`
- Create: `packages/server/test/mcp-tools.test.mjs` (no database)
- Modify: `packages/server/test/mcp.test.mjs` (Postgres suite)

**Interfaces:**
- Produces (service, same class `ApprovedStandardsService`):
  - `listWorkflows(after?: string): Promise<{ items: { key: string; name: string; version: number; digest: string; steps: number }[]; next: string | null }>`, page size 50, ordered by key, approved `workflow` items only.
  - `exportApproved(after?: string): Promise<{ items: { key: string; version: number; digest: string; item: AuthoredItem }[]; next: string | null; catalog: string }>`, page size 50, ordered by key, every approved item. `catalog` = lowercase hex sha256 of the UTF-8 text formed by joining `${key}@${version}:${digest}` for every approved item, sorted by key, with `"\n"`. Computed on every call.
- Produces (MCP tools, both with the existing `annotations`, `readTool`-style error handling and zod output schemas):
  - `list_workflows` input `{ after?: itemKey }`, output `{ items, next }` as above. Description: "List approved workflows. Use next as after for the next page."
  - `export_standards` input `{ after?: itemKey }`, output `{ items, next, catalog }`. Description: "Read every approved Standard with its full content, a page at a time, to build an offline snapshot. catalog identifies the approved state; if it changes between pages, start again."
  - `createStandardsServer(approved: Pick<ApprovedStandardsService, "list" | "get" | "listWorkflows" | "exportApproved">, logger)` (widen the parameter type so a stub can be passed).
- Produces (test support): `startStubMcp({ items, token, onExport? }): Promise<{ url: string; close(): Promise<void> }>` in `packages/server/test-support/mcp-stub.mjs`. It serves `createStandardsServer` over `createMcpHandler` on `http://127.0.0.1:<random port>/mcp`, requires `Authorization: Bearer <token>` (401 otherwise), and implements the four service methods in memory from `items: { key, version, digest, item }[]` with the same paging, ordering and `catalog` formula. `onExport(pageIndex)` lets a test mutate `items` between pages. Runtime tests import it by relative path.

- [ ] **Step 1: Write failing tool-contract tests** in `mcp-tools.test.mjs` using `startStubMcp` and `@modelcontextprotocol/client` (`Client`, `StreamableHTTPClientTransport`, as `mcp.test.mjs` does):
  - `lists four read-only tools`: tool names sorted equal `["export_standards", "get_standard", "list_standards", "list_workflows"]`; every tool has `annotations.readOnlyHint === true`.
  - `export pages through every approved item with a stable catalog`: with 60 items, page 1 has 50 items and `next` equal to the 50th key, page 2 has 10 and `next === null`, both pages carry the same `catalog`, and `catalog` equals the formula above computed in the test.
  - `list_workflows returns only workflows with their step count`.
- [ ] **Step 2: Run** `node --test packages/server/test/mcp-tools.test.mjs` → FAIL (stub missing / tools missing).
- [ ] **Step 3: Implement** the service methods (TypeORM query builder like `list`/`get`; `exportApproved` joins `Versions` for body and digest and computes `catalog` with a second select of all approved `key, version, digest`), the two tools, and the stub.
- [ ] **Step 4: Run** the test again → PASS. Add to `mcp.test.mjs` (Postgres, skipped without `STD_AUTHORING_BACKEND=postgres`): update the tool-name assertion at line 163 to the four names, and a case `export_standards never returns drafts` (save a draft of an approved rule; the export still carries the approved version and digest).
- [ ] **Step 5: Verify** `pnpm typecheck && pnpm test` pass. If a Postgres is available, `pnpm build:server && STD_AUTHORING_BACKEND=postgres STD_AUTHORING_TEST_DATABASE_URL=<dedicated db> pnpm test:postgres` passes (a throwaway `docker run --rm -e POSTGRES_PASSWORD=… -p 127.0.0.1:<port>:5432 postgres:17` is fine; never point it at a preview database).
- [ ] **Step 6: Commit** "Let MCP clients list approved workflows and export the approved standards".

### Task 2: Compile a snapshot under a chosen org

**Files:**
- Modify: `packages/core/src/compile.ts:77-100`
- Test: `packages/core/test/compile.test.mjs`

**Interfaces:**
- Produces: `compileStandards(items, { version, today?, org? }: { version: number; today?: string; org?: string })`; `org` defaults to `"local"` (current behaviour) and sets `snapshot.org`.

- [ ] **Step 1: Failing test** `compileStandards records the requested org`: compiling the golden corpus items with `{ version: 7, org: "muster" }` gives `snapshot.org === "muster"`; without `org` it is `"local"`.
- [ ] **Step 2: Run** `node --test packages/core/test/compile.test.mjs` → FAIL.
- [ ] **Step 3: Implement** the option.
- [ ] **Step 4: Run** → PASS; `pnpm build` and commit the regenerated `plugin/dist/std.mjs` if it changed.
- [ ] **Step 5: Commit** "Let a compiled snapshot name the catalog it came from".

### Task 3: One Brief per agent step in format 2 bundles

**Files:**
- Modify: `packages/runtime/src/workflow-records-v2.ts` (manifest)
- Modify: `packages/runtime/src/workflow-runbook-v2.ts` (revision 2 text, revision 1 frozen)
- Create: `packages/runtime/src/workflow-stage.ts` (bundle staging shared by prepare and pull)
- Modify: `packages/runtime/src/cli/workflow-prepare.ts`
- Modify: `packages/runtime/src/cli/workflow-handoff-v2.ts`
- Test: `packages/runtime/test/workflow-v2-prepare.test.mjs`, `workflow-v2-handoff.test.mjs`, `workflow-v2-integrity.test.mjs`

**Interfaces:**
- Produces (manifest): `manifestV2` accepts `runbook.revision` `1 | 2`. Revision 2 manifests also carry
  - `steps: Record<stepId, { role: string; brief: artifact (path "steps/<id>/BRIEF.md"); references: artifact (path "steps/<id>/REFERENCES.md") }>` with one entry per `type: "agent"` step and none for gates or checks;
  - `source: { kind: "local" } | { kind: "pull"; server: string; catalog: digest }`.
  A revision 1 manifest must not have `steps` or `source`; a revision 2 manifest must have both (zod refinement).
- Produces (runbook): `renderGraphRunbook(config, revision: 1 | 2 = 2)` and `graphRunbookRevision = 2`. Revision 1 output is byte-identical to today's. Revision 2 changes the opening paragraph to: at the start of every step, read `steps/<step-id>/BRIEF.md` and its `REFERENCES.md`; the top-level `BRIEF.md` is background for the whole assignment; "pull" inside a Brief means the staged `REFERENCES.md` and `kits/` files, never running `std workflow pull` again. Each agent step section names its Brief path and role.
- Produces (staging): `stageBundle(input: { snapshot: Snapshot; snapshotBytes: Buffer; config?: WorkflowConfiguration | WorkflowConfigurationV2; role: string; task: string; targets: string[]; repositoryRoot?: string; inventoryBytes: Buffer; dest: string; source: { kind: "local" } | { kind: "pull"; server: string; catalog: string }; includeSnapshot: boolean }): Promise<void>` in `workflow-stage.ts`. It holds everything `prepare` does after reading the snapshot (assignment resolution via `readBriefAssignment`, path checks, `checkGraph`, top-level Brief and references, runbook, records, `writeExport` with `bundle.json` last). For format 2 it also composes each agent step's Brief with `composeBriefWithReferences(snapshot, { ...assignment, role: step.agent?.profile ?? role })`, writes `steps/<id>/BRIEF.md` and `steps/<id>/REFERENCES.md`, stages kit files once under the bundle-root `kits/<id>/files/…` (dedupe by path), adds every new file to `artifacts`, and when `includeSnapshot` writes `snapshot.json` (serialized exactly as `writeJson` in `local-state.ts` writes snapshots) whose sha256 equals `manifest.snapshot.sha256`. `prepare` keeps its CLI and messages and calls `stageBundle` with `source: { kind: "local" }`, `includeSnapshot: false`.
- Produces (runner): for revision 2 bundles, `report` prints each ready agent step with its Brief, e.g. `Next step: implement (brief: steps/implement/BRIEF.md)` and `Next steps: a (brief: steps/a/BRIEF.md), approve` (gates and checks print bare). Revision 1 bundles print exactly as today. `bundleAt` checks the runbook digest against `renderGraphRunbook(config, data.runbook.revision)`.

- [ ] **Step 1: Failing tests** (spawned CLI, as the existing files do):
  - `prepare writes a Brief for each agent step`: with the fixture config (plan without profile, implement with profile `coder`, gate, check), `bundle.json` has `runbook.revision === 2`, `steps` keys exactly the agent step IDs, each file exists with the recorded sha256, and `steps.implement.role === "coder"`.
  - `agent steps without a profile use the assignment role`: `steps.plan.role` equals the assignment role; gate and check steps have no entry and no `steps/<id>` directory.
  - `start names the Brief of each ready step`: stdout matches `/^Next step: plan \(brief: steps\/plan\/BRIEF\.md\)$/m`.
  - `a changed step Brief blocks validation`: editing `steps/implement/BRIEF.md` after start makes `validate` fail with the existing artifact-digest message.
  - `a revision 1 bundle still starts and validates`: a revision 1 bundle built in the test from today's layout (manifest without `steps`/`source`, runbook rendered with revision 1) starts, prints `Next step: plan` with no brief suffix, and validates a plan submission.
- [ ] **Step 2: Run** `STD_TEST_SOURCE=1 node --test packages/runtime/test/workflow-v2-*.test.mjs` → new cases FAIL.
- [ ] **Step 3: Implement** manifest, runbook revision 2, `stageBundle`, the slimmer `prepare`, runner output. Update existing assertions that expect revision 1 for newly prepared bundles.
- [ ] **Step 4: Run** the same command → PASS; then `pnpm build` and run the tests again without `STD_TEST_SOURCE` (against `plugin/dist/std.mjs`) → PASS.
- [ ] **Step 5: Commit** "Give every agent step of a workflow its own standards Brief" (include the regenerated `plugin/dist/std.mjs`).

### Task 4: `std workflow pull`

**Files:**
- Create: `packages/runtime/src/cli/workflow-pull.ts`
- Create: `packages/runtime/src/mcp-catalog.ts` (MCP reads and the export restart loop)
- Modify: `packages/runtime/src/cli.ts` (dispatch and usage string)
- Modify: `packages/runtime/package.json` via `pnpm --filter @std/runtime add @modelcontextprotocol/client@2.4.0` (never hand-edit the lockfile)
- Test: `packages/runtime/test/workflow-pull.test.mjs`

**Interfaces:**
- Consumes: `startStubMcp` (Task 1), `compileStandards({ org })` (Task 2), `stageBundle` (Task 3), `toWorkflowConfiguration` and `workflowOrder` from core.
- Produces (`mcp-catalog.ts`):
  - `openCatalog(server: URL, token: string): Promise<{ workflow(key: string): Promise<{ key; version; digest; item: WorkflowItem }>; exportAll(): Promise<{ items: AuthoredItem[]; catalog: string }>; close(): Promise<void> }>`.
  - `exportAll` pages `export_standards` until `next === null`; if any page's `catalog` differs from the first page's, it starts over, at most 3 attempts in total, then throws "Approvals kept changing while pulling; try again." Every tool response is parsed with a zod schema.
- Produces (CLI): `std workflow pull <workflow-key> --server <origin> --dest <new-directory> (--task <text> | --task-file <file>) [--role <role>] [--inventory <file>] [paths...]`.
  1. Missing `MUSTER_MCP_TOKEN` → "Set MUSTER_MCP_TOKEN to a token from Connect MCP in the console." Non-https non-loopback origin → "Use https for a Muster server that is not on this machine." 401 → "The Muster server refused MUSTER_MCP_TOKEN; issue a new token in Connect MCP." Connection or 404 on `/mcp` → "<origin> has no Muster MCP endpoint; pull needs the Nest server (the Worker preview has no MCP)."
  2. Key not approved or not `workflow:` → "No approved workflow <key>."
  3. Items compiled = every exported item except `workflow` items whose key is not the pulled key; `version = Number.parseInt(catalog.slice(0, 7), 16) + 1`; `org: "muster"`. Compile errors → print each diagnostic as `std build` does and exit 1, nothing written.
  4. Role: `--role`, else `item.assignment_defaults?.role`, else the `profile` of the first step in `workflowOrder(item)` that has one, else "Pass --role: workflow <key> names no default role."
  5. Paths: the positionals; with none, the assignment has open scope (see `2026-12-13-workflow-pull-on-demand.md`, Task 1). The assignment and repository checks are those of `prepare --config` (via `stageBundle`); an unenrolled repository fails before `--dest` is created.
  6. `stageBundle` with `config = toWorkflowConfiguration(item, ref, assignment)`, `source: { kind: "pull", server: origin, catalog }`, `includeSnapshot: true`.
  7. On success print `Pulled <key> v<version> into <dest> (standards <catalog first 12 hex>).` then the next command to run: `std workflow start --bundle <dest> --run <dir> --inventory <dest>/asset-inventory.json` (the bundle's pinned inventory; changed after the branch review).

- [ ] **Step 1: Failing tests** (spawned CLI with `STD_TEST_SOURCE` toggle like the v2 tests; the stub holds `fixtures/corpus-acme` items loaded with core `loadStandards` plus a format 2 workflow item):
  - `pull writes a bundle with step Briefs from the server`: exit 0; `bundle.json` has `source.kind === "pull"`, `source.catalog` equal to the stub's catalog, `snapshot.json` whose sha256 equals `manifest.snapshot.sha256`, and `std workflow start` on it prints `Next step: plan (brief: steps/plan/BRIEF.md)`.
  - `pull leaves the local snapshot alone`: the files under `STD_HOME` are byte-identical before and after.
  - `two pulls of the same catalog are identical`: every file in two bundles pulled from the same stub state is byte-identical.
  - `pull restarts when the catalog changes mid-export`: `onExport` bumps one rule's version after page 1 on the first attempt only; the bundle is written and records the new catalog. When it changes on every attempt, exit 1 with the "kept changing" message and no `--dest`.
  - `pull never writes or prints the token`: on success and on a wrong-token 401, the token string appears in no bundle file, stdout or stderr.
  - `pull refuses an unenrolled repository without writing`: run from a git repo no project matches → exit 1, `--dest` absent.
  - `pull refuses plain http to another host` and `pull needs a role when the workflow names none`.
- [ ] **Step 2: Run** `STD_TEST_SOURCE=1 node --test packages/runtime/test/workflow-pull.test.mjs` → FAIL.
- [ ] **Step 3: Implement** `mcp-catalog.ts`, `workflow-pull.ts`, CLI dispatch and usage line.
- [ ] **Step 4: Run** → PASS; `pnpm build`; run again against `plugin/dist/std.mjs` → PASS; `pnpm typecheck && pnpm test` → PASS.
- [ ] **Step 5: Commit** "Pull an approved workflow and its standards into a ready bundle" (with `plugin/dist/std.mjs`).

### Task 5: Plugin skill and documentation

**Files:**
- Create: `plugin/skills/run-workflow/SKILL.md`
- Modify: `docs/portable-agent-workflow.md` (new "Pull a workflow" section before "Prepare an assignment"; revision 2 runbook and step Briefs in the format 2 section)
- Modify: `docs/architecture.md` (replace "This workflow does not download the MCP catalog." with how pull reads approved standards over MCP and pins them)
- Modify: `AGENTS.md` (Commands: `std workflow pull`)
- Test: `packages/runtime/test/plugin-skill.test.mjs`

**Interfaces:**
- Produces: `SKILL.md` with frontmatter `name: run-workflow` and a `description` that triggers on "do this ticket with the <name> workflow" style requests. Body, in order: ask which workflow if not named (offer `list_workflows` through the Muster MCP server when connected); write the ticket text to a file; pick the paths you expect to change from the ticket and repository; run `std workflow pull … --task-file`; `std workflow start`; loop: for each ready step read its Brief and `REFERENCES.md`, do the step's work per `RUNBOOK.md`, write the submission, run `std workflow validate --input`; stop and report to the user on any pause or gate needing a human; never put `MUSTER_MCP_TOKEN` in a file or command line argument.

- [ ] **Step 1: Failing test** `the plugin skill names only real std commands`: parse `SKILL.md` frontmatter (`name === "run-workflow"`, non-empty `description`), and every `std workflow <sub>` it mentions is one of `pull | prepare | start | validate`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** write the skill and docs. **Step 4:** run → PASS; full verification `pnpm build:app && pnpm typecheck && pnpm test && pnpm build`, `git status --porcelain plugin` empty.
- [ ] **Step 5: Commit** "Teach coding agents to run a pulled workflow step by step".
