# Workflow Rework, Plan 2: Console Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single browser-local workflow screen with a team workflow manager and a drag-and-drop graph editor whose agent steps pick provider → model → effort from the registry.

**Architecture:** Workflows are `workflow` items (Plan 1), so the console reuses the item API (`/api/items`, `/draft`, `/changes`) and the review flow. A new `features/workflows/` module has three parts: the list (management), the editor (canvas, palette and inspector over a pure graph model with undo/redo), and templates and import. The graph model is plain TypeScript, so editing logic is testable without React Flow.

**Tech Stack:** React 19, `@xyflow/react` (already installed), Base UI primitives in `shared/ui/primitives.tsx`, CSS tokens in `style.css`, Playwright browser cases in `packages/web/browser/`.

**Spec:** `docs/superpowers/specs/2026-12-13-workflow-rework-design.md`. **Depends on:** Plan 1 (`@std/core/providers`, `WorkflowItem`, `lintWorkflow`, `workflowOrder`, `toWorkflowConfiguration`).

## Global Constraints

- Follow DESIGN.md:
  - one accent color (Review Ink);
  - two radii (12px panels, 8px controls);
  - no side stripes and no eyebrows above headings;
  - sentence case;
  - tokens only;
  - motion only in response to user actions, and none under `prefers-reduced-motion`.
- The console never launches agents. Keep the boundary copy: "This screen doesn’t start agent sessions."
- Every control is keyboard reachable with a visible focus ring. Layouts work at 320px with no horizontal page scroll.
- Use glossary terms: Role, Agent Profile. Provider labels come from `providers[id].label`.
- Add no new dependencies. Auto-layout uses `workflowOrder` and a layered layout written here.

## Review Focus

1. **Deleting a step that has edges.** Remove its edges too. Undo restores both. Owner: Task 2, test `deleting a step removes its edges and undo restores them`.
2. **Switching provider when the current model isn't offered by the new provider.** Reset to the provider's `defaultModel` and its default effort, and announce the reset in a polite live region. Owner: Task 4, browser case `changing provider resets an unavailable model`.
3. **Two people editing the same workflow.** Saving a stale draft gets a 412 response. Keep the canvas and offer "Load latest" as the Rule editor does. Owner: Task 5, browser case `a stale workflow save keeps the canvas`.
4. **A keyboard-only author building a graph.** They must add a step, connect two steps and delete a step without a pointer. Owner: Task 3, browser case `a step can be added, connected and removed by keyboard`.
5. **An old local configuration in localStorage.** Offer it once as an import. After import or dismiss, never offer it again. Owner: Task 6, browser case `the old browser configuration imports once`.

---

### Task 1: Routes and management list

**Files:**
- Modify: `packages/web/src/app/routes.ts`. Add `links.workflows` (exists), `links.workflow(key: string)` → `#/workflows/items/<encoded key>` and `links.newWorkflow` → `#/workflows/new`. Add Route variants `{ view: "workflow"; key: string }` and `{ view: "new-workflow" }`.
- Modify: `packages/web/src/app/App.tsx`, `packages/web/src/app/WorkspaceShell.tsx`. Move the Workflows nav out of "This browser" into "Team", since workflows are now shared. `locationLabel` returns "Workflows".
- Modify: `packages/web/src/shared/api/authoring.ts`. Add `workflow: "Workflow"` to `kindNames`.
- Create: `packages/web/src/features/workflows/WorkflowList.tsx`
- Delete: `packages/web/src/features/workflows/Workflows.tsx` (its behavior moves into Tasks 3–6)
- Test: `packages/web/browser/workflows.cases.mjs` (rewrite)

**Interfaces:**
- Produces: `WorkflowList({ identity }: { identity: Identity })`. It loads `/items?kind=workflow` page by page, then `/items/<key>` for the visible rows' details. Load details lazily, up to 50 rows.
- Table columns:
  - Name, with the ID beneath in mono;
  - Steps (count);
  - Providers (chips with `providers[id].label`);
  - Status: `Draft vN`, `In review` or `Approved vN`, using the existing Badge variants;
  - Updated (`displayDate` of the latest version);
  - a row actions menu: Open, Duplicate, Download configuration.
- Toolbar:
  - search (server `q`);
  - provider filter (multi-select chips, client-side over loaded rows);
  - status filter: All, Draft, In review, Approved;
  - sort: Updated, newest first (default), or Name.
- Empty state: "No workflows yet. Start from a template." plus a primary "New workflow" button.

- [ ] **Step 1: Write the failing browser cases:**
  - `the workflow list shows status and providers`: a fixture returns two workflow items (one approved, one draft). Rows show "Approved v1" and "Draft v2", and the provider chips "Claude Code" and "GitHub Copilot CLI".
  - `filters narrow the list without leaving the page`: filtering by "GitHub Copilot CLI" leaves one row, and the URL stays `#/workflows`.
- [ ] **Step 2: Run** `pnpm --dir packages/web test`. Expect the new cases to FAIL.
- [ ] **Step 3: Implement** the routes, nav and `WorkflowList`.
- [ ] **Step 4: Run** `pnpm --dir packages/web typecheck && pnpm --dir packages/web test`. Expect PASS.
- [ ] **Step 5: Commit** with the message `List team workflows`.

### Task 2: Graph model with undo/redo

**Files:**
- Create: `packages/web/src/features/workflows/graph.ts`
- Test: `packages/web/browser/workflow-graph.test.mjs` (plain node:test, imported through Vite like the other cases, or run with `node --test` using the repo's TS loader as `packages/core/test-support/resolve.mjs` does)

**Interfaces:**
- Produces:
  - `type GraphState = { item: WorkflowItem; selected: { step?: string; edge?: string } }`. An edge ID is `${from}->${to}:${when ?? "always"}`. Core treats edges as duplicates only when from, to and when all match.
  - `type GraphAction =`
    - `{ type: "add-step"; step: WorkflowStep; at: { x: number; y: number } }`
    - `{ type: "move-step"; id: string; to: { x; y } }`
    - `{ type: "remove"; ids: { steps: string[]; edges: string[] } }`
    - `{ type: "connect"; from: string; to: string }`
    - `{ type: "update-step"; id: string; patch: Partial<WorkflowStep> }`
    - `{ type: "update-edge"; id: string; patch: Partial<WorkflowEdge> }`
    - `{ type: "auto-layout" }`
    - `{ type: "select"; ... }`
  - `reduceGraph(state: GraphState, action: GraphAction): GraphState`. It is pure. `connect` refuses duplicates and self-loops. `remove` drops connected edges.
  - `useGraphHistory(initial: WorkflowItem)` returns `{ state, dispatch, undo, redo, canUndo, canRedo, dirty }`. Drag moves coalesce into one entry on drag end. Keep 100 entries. `dirty` compares the canonical digest with the initial one, ignoring `layout`, plus a layout-changed flag.
  - `nextStepId(item, base: string): string` returns `implement`, `implement-2`, and so on.
  - `autoLayout(item): WorkflowItem["layout"]`: columns by `workflowOrder` depth, rows by branch index, a 240px column step and a 120px row step.

- [ ] **Step 1: Write the failing tests:**
  - `deleting a step removes its edges and undo restores them`;
  - `connect ignores a duplicate edge and a self-loop`;
  - `moves during one drag are a single undo step`;
  - `auto-layout puts parallel branches in the same column`;
  - `layout-only edits keep the content digest`.
- [ ] **Step 2: Run the tests.** Expect FAIL.
- [ ] **Step 3: Implement** `graph.ts`.
- [ ] **Step 4: Run the tests.** Expect PASS.
- [ ] **Step 5: Commit** with the message `Model workflow graph editing with undo`.

### Task 3: Canvas editor with palette and keyboard

**Files:**
- Create: `packages/web/src/features/workflows/WorkflowEditor.tsx` (page shell and save), `Canvas.tsx`, `Palette.tsx`, `StepNode.tsx`
- Modify: `packages/web/src/features/workflows/workflows.css`
- Test: `packages/web/browser/workflows.cases.mjs`

**Interfaces:**
- Consumes: Task 2 (`useGraphHistory`, `reduceGraph` actions) and `lintWorkflow`.
- Produces: `WorkflowEditor({ itemKey, identity }: { itemKey: string | null; identity: Identity })`. A null key means a new workflow from a template (Task 6).
- Layout at 75rem and wider:
  - a 12rem palette on the left;
  - the canvas in the center (height `calc(100dvh - topbar - header)`, at least 28rem);
  - a 22rem inspector on the right.
  - Below 75rem, the inspector becomes a bottom sheet and the palette becomes a "+ Add step" menu.
- Canvas:
  - `nodesDraggable`, `nodesConnectable`, `snapToGrid` with `[20,20]`, `fitView` on load, panning on drag over the background, and zoom with the controls (`Controls` from `@xyflow/react`, styled with tokens);
  - edges are `smoothstep`, back edges dashed and labeled "changes requested · max N";
  - palette items drag on with HTML5 drag-and-drop and `screenToFlowPosition`.
- Keyboard:
  - Tab focuses nodes (`nodesFocusable`), arrow keys move the selected node 20px, and Delete/Backspace removes the selection;
  - ⌘Z and ⇧⌘Z undo and redo;
  - "Connect from…": a node menu item lists the target steps, so a connection never needs a pointer.
- Node card: label, type icon, provider label and model in mono, an effort chip, and a validation dot (error or warning) with an accessible name.
- Header actions: Save draft (primary when dirty), Submit for review (reuse `SubmitDraft`), Download configuration, Auto-layout, Undo, Redo, Fit view.

- [ ] **Step 1: Write the failing browser cases:**
  - `a step dragged from the palette lands where it is dropped`;
  - `a step can be added, connected and removed by keyboard`;
  - `undo restores a deleted step`;
  - `the editor fits a 360px viewport` (inspector in a sheet, no page overflow).
- [ ] **Step 2: Run.** Expect FAIL.
- [ ] **Step 3: Implement** the editor, canvas, palette and node card.
- [ ] **Step 4: Run** typecheck and the web tests. Expect PASS. Take screenshots at 1440 and 390, and look at them.
- [ ] **Step 5: Commit** with the message `Edit workflows on a drag-and-drop canvas`.

### Task 4: Inspector with provider → model → effort

**Files:**
- Create: `packages/web/src/features/workflows/Inspector.tsx`, `AgentChoice.tsx`
- Modify: `packages/web/src/features/catalog/editor/AgentFields.tsx` (reuse `AgentChoice` for Claude Code model and effort)
- Test: `packages/web/browser/workflows.cases.mjs`, `editor.cases.mjs`

**Interfaces:**
- Consumes: `providers`, `effortsFor` and `checkAgentChoice` from `@std/core/providers`, plus Agent Profile IDs from `/items?kind=agent`.
- Produces: `AgentChoice({ value, onChange, providers?: WorkflowClient[] }: { value: { provider; model?; effort? }; onChange(next) })`.
- Behavior:
  - The provider select lists the four providers.
  - The model select groups "Latest (alias)" first (rows with `alias`), then "Pinned", "Legacy" and "Custom model…". Custom model shows a text input and a warning.
  - The effort select lists `effortsFor(...)` with provider labels (Antigravity `xhigh` → "Extra"). The model's default is marked "(default)". It is disabled with "This model has no effort setting" when the list is empty.
  - A footnote shows "Checked against {provider} docs on {verifiedAt}", plus "from a docs summary; verify" when `confidence === "summary"`, with a link to `source`.
- Step fields: label, type (agent, gate, check), Agent Profile (ChoiceSelect of IDs, plus None), assets (checkboxes over the reviewed inventory keys `planning`, `tdd`, `verification`, `review`), input (a select of upstream outputs), output (text), instructions (textarea, at most 2000 characters, with a counter), and independent of (upstream agent steps).
- Edge fields: condition (Always, Approved, Changes requested, Passed, Failed) and max rounds (1–10, required for back edges).

- [ ] **Step 1: Write the failing browser cases:**
  - `changing provider resets an unavailable model`: choose Antigravity, and expect the model "Gemini 4 Neon" and effort "Medium (default)".
  - `Gemini 3.1 Pro offers only Low and High`.
  - `a custom model shows a warning and every provider effort`.
  - `Agent Profile model and effort use the same picker` (`editor.cases.mjs`; keep the existing Agent Profile assertions).
- [ ] **Step 2: Run.** Expect FAIL.
- [ ] **Step 3: Implement** `AgentChoice` and `Inspector`.
- [ ] **Step 4: Run.** Expect PASS.
- [ ] **Step 5: Commit** with the message `Choose provider, model and effort per step`.

### Task 5: Validation panel, save, review and export

**Files:**
- Create: `packages/web/src/features/workflows/ValidationPanel.tsx`
- Modify: `WorkflowEditor.tsx`
- Test: `packages/web/browser/workflows.cases.mjs`

**Interfaces:**
- Consumes: `lintWorkflow`, `toWorkflowConfiguration`, and the existing `SubmitDraft` and `request`.
- Behavior:
  - The panel lists the diagnostics. Each row focuses and selects its node or edge, and counts show in the header ("2 errors, 1 warning").
  - Save is blocked on errors with "Fix the errors above to save."
  - A 412 response shows the same stale-draft notice as the Rule editor and keeps the canvas.
  - Download asks for task and paths in a small dialog (Role prefilled from `assignment_defaults.role`). It then downloads `muster-workflow.json` (format 2) with the item key, version and digest of the saved draft or approved version, labeled clearly.

- [ ] **Step 1: Write the failing browser cases:**
  - `a validation row selects the broken edge`;
  - `a stale workflow save keeps the canvas`;
  - `download writes format 2 with the saved version`. Assert JSON `format: 2`, `workflow.key` and the `steps` length.
- [ ] **Step 2: Run.** Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expect PASS.
- [ ] **Step 5: Commit** with the message `Validate, save, review and export workflows`.

### Task 6: Templates, duplicate and local import

**Files:**
- Create: `packages/web/src/features/workflows/templates.ts`, `NewWorkflow.tsx`
- Test: `packages/web/browser/workflows.cases.mjs`

**Interfaces:**
- Produces: `workflowTemplates: { id: "blank" | "plan-implement-review" | "parallel-compare" | "research-build-review"; label: string; description: string; build(owner: string): WorkflowItem }[]`.
- Every template passes `lintWorkflow` with no errors (test).
- "plan-implement-review" mirrors today's flow:
  - copilot-cli `claude-sonnet-5.5` plan;
  - an approve-plan gate;
  - claude-code `sonnet` implement;
  - a checks step;
  - codex `gpt-6.2-sol` review, `independent_of: implement`;
  - a back edge, changes requested, max 3.
- "parallel-compare" fans out to two implementers on different providers. They join at a "compare" agent step whose `input` is set, and the join is followed by review.
- `NewWorkflow` lets you pick a template, then asks for a name and ID (the ID is a path, suggested from the name), then opens the editor unsaved.
- Duplicate copies the item under a new ID (`<id>-copy`) as a new draft.
- Import: if `muster.workflow-draft.v1:<email>` exists, the list shows a one-time notice: "Import your browser configuration as a workflow". It converts the format 1 clients into the plan-implement-review template, then removes the key on import or dismiss.

- [ ] **Step 1: Write the failing tests:**
  - `every template is valid` (core lint);
  - `the old browser configuration imports once`;
  - `duplicate opens a copy as a new draft`.
- [ ] **Step 2: Run.** Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full web suite and typecheck, plus `pnpm build:app`. Expect PASS. Take screenshots and review them.
- [ ] **Step 5: Commit** with the message `Start workflows from templates and import the browser draft`.

## Plan 3 (not in this document)

The format 2 CLI runner (`std workflow prepare` and `handoff` over graphs, a generated `RUNBOOK.md`, bounded rounds and parallel branches), with new release evidence. Write it after Plans 1 and 2 land, because it depends on the final format 2 shape.
