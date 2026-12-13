import type { ArtifactKind, WorkflowItem } from "@std/core";
import { workflowClients, type WorkflowClient } from "@std/core/workflow";

type Step = WorkflowItem["steps"][number];

/** A starting workflow offered under New workflow. */
export type WorkflowExample = {
  id: "blank" | "plan-implement-review" | "parallel-compare" | "research-build-review";
  label: string;
  description: string;
  /** A fresh item each call, so edits to one never leak into the next. */
  build(owner: string): WorkflowItem;
};

/**
 * An agent step; `output` names what it hands to later steps, which list it in their `inputs`, and `produces` says
 * whether that is a plan, a patch, a review or notes.
 */
const agent = (id: string, label: string, provider: WorkflowClient, model?: string,
  hands: { output?: string; produces: ArtifactKind } | Record<string, never> = {}, extra: Partial<Step> = {}): Step =>
  ({ id, label, type: "agent", agent: { provider, ...(model ? { model } : {}), ...hands }, ...extra });

const planImplementReview = (): WorkflowItem => ({
  kind: "workflow", id: "plan-implement-review", name: "Plan, implement, review",
  steps: [
    agent("plan", "Plan", "copilot-cli", "claude-sonnet-5.5", { output: "plan", produces: "plan" }),
    { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
    agent("implement", "Implement", "claude-code", "sonnet", { output: "patch", produces: "patch" }, { inputs: ["plan"] }),
    { id: "checks", label: "Run checks", type: "check", inputs: ["patch"] },
    agent("review", "Review", "codex", "gpt-6.2-sol", { output: "review", produces: "review" }, { inputs: ["patch"], independent_of: "implement" }),
  ],
  edges: [
    { from: "plan", to: "approve-plan" },
    { from: "approve-plan", to: "implement", when: "approved" },
    { from: "implement", to: "checks" },
    { from: "checks", to: "review", when: "passed" },
    { from: "review", to: "implement", when: "changes_requested", max_rounds: 3 },
  ],
});

export const workflowExamples: readonly WorkflowExample[] = [
  {
    id: "blank", label: "Blank",
    description: "One agent step. Add the rest from the step palette.",
    build: () => ({
      kind: "workflow", id: "untitled-workflow", name: "Untitled workflow",
      steps: [agent("agent", "Agent step", "claude-code", undefined, { produces: "notes" })],
      edges: [],
    }),
  },
  {
    id: "plan-implement-review", label: "Plan, implement, review",
    description: "A plan you approve, an implementation that must pass checks, and an independent review that can send it back up to 3 times.",
    build: planImplementReview,
  },
  {
    id: "parallel-compare", label: "Parallel compare",
    description: "Two providers implement the plan you approve side by side. A compare step picks one patch, checks run on it, then a person reviews it.",
    build: () => ({
      kind: "workflow", id: "parallel-compare", name: "Parallel compare",
      steps: [
        agent("plan", "Plan", "copilot-cli", "claude-sonnet-5.5", { output: "plan", produces: "plan" }),
        { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
        agent("implement-claude", "Implement with Claude Code", "claude-code", "sonnet", { output: "patch-claude", produces: "patch" }, { inputs: ["plan"] }),
        agent("implement-codex", "Implement with Codex", "codex", "gpt-6.2-sol", { output: "patch-codex", produces: "patch" }, { inputs: ["plan"] }),
        // Compare judges both patches against the plan and hands on the one it picks.
        agent("compare", "Compare", "claude-code", "sonnet", { output: "patch", produces: "patch" },
          { inputs: ["plan", "patch-claude", "patch-codex"] }),
        { id: "checks", label: "Run checks", type: "check", inputs: ["patch"] },
        { id: "review", label: "Review", type: "gate", inputs: ["patch"] },
      ],
      edges: [
        { from: "plan", to: "approve-plan" },
        { from: "approve-plan", to: "implement-claude", when: "approved" },
        { from: "approve-plan", to: "implement-codex", when: "approved" },
        { from: "implement-claude", to: "compare" },
        { from: "implement-codex", to: "compare" },
        { from: "compare", to: "checks" },
        { from: "checks", to: "review", when: "passed" },
      ],
    }),
  },
  {
    id: "research-build-review", label: "Research, build, review",
    description: "Research the problem first, plan from the findings and approve the plan, build it, run checks, then review independently.",
    build: () => ({
      kind: "workflow", id: "research-build-review", name: "Research, build, review",
      steps: [
        agent("research", "Research", "antigravity", "Gemini 4 Neon", { output: "research", produces: "notes" }),
        agent("plan", "Plan", "copilot-cli", "claude-sonnet-5.5", { output: "plan", produces: "plan" }, { inputs: ["research"] }),
        { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
        agent("build", "Build", "claude-code", "sonnet", { output: "patch", produces: "patch" }, { inputs: ["plan"] }),
        { id: "checks", label: "Run checks", type: "check", inputs: ["patch"] },
        agent("review", "Review", "codex", "gpt-6.2-sol", { output: "review", produces: "review" }, { inputs: ["patch"], independent_of: "build" }),
      ],
      edges: [
        { from: "research", to: "plan" },
        { from: "plan", to: "approve-plan" },
        { from: "approve-plan", to: "build", when: "approved" },
        { from: "build", to: "checks" },
        { from: "checks", to: "review", when: "passed" },
        { from: "review", to: "build", when: "changes_requested", max_rounds: 3 },
      ],
    }),
  },
];

/** Where the earlier Workflows screen kept its format 1 configuration in this browser. */
export const browserDraftKey = (email: string) => `muster.workflow-draft.v1:${email}`;

const isClient = (value: unknown): value is WorkflowClient => typeof value === "string" && Object.hasOwn(workflowClients, value);
const nonblank = (value: unknown) => typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

/**
 * Turns the format 1 browser configuration into the plan, implement, review example with its name, Role and clients.
 * Task and paths belong to one assignment, so they are asked for at download instead. Anything unreadable keeps the
 * example's value, so an import always opens.
 */
export const importBrowserDraft = (raw: string): WorkflowItem => {
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    saved = null;
  }
  const draft = typeof saved === "object" && saved !== null ? saved as Record<string, unknown> : {};
  const clients = typeof draft.clients === "object" && draft.clients !== null ? draft.clients as Record<string, unknown> : {};
  const item = planImplementReview();
  const name = nonblank(draft.name)?.slice(0, 120);
  const role = nonblank(draft.role);
  return {
    ...item,
    ...(name ? { name } : {}),
    ...(role ? { assignment_defaults: { role } } : {}),
    steps: item.steps.map((step) => {
      const client = clients[step.id];
      // A different client keeps no model or effort, since those belong to the example's own provider; the output stays.
      if (!step.agent || !isClient(client) || client === step.agent.provider) return step;
      const { model: _model, effort: _effort, ...kept } = step.agent;
      return { ...step, agent: { ...kept, provider: client } };
    }),
  };
};
