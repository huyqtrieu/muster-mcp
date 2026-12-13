import { z } from "zod";
import { isRelativePath } from "./path.ts";
import { workflowEdgeSchema, workflowStepSchema, type WorkflowItem } from "./schema.ts";

export const workflowClients = {
  "claude-code": "Claude Code",
  "copilot-cli": "GitHub Copilot CLI",
  codex: "OpenAI Codex",
  antigravity: "Google Antigravity",
} as const;

export type WorkflowClient = keyof typeof workflowClients;
const client = z.custom<WorkflowClient>((value) => typeof value === "string" && Object.hasOwn(workflowClients, value));

const nonblank = z.string().trim().min(1);
export const workflowTargetPath = (path: string) => isRelativePath(path) && !/[\uD800-\uDFFF]/u.test(path);

export const workflowConfiguration = z.strictObject({
  format: z.literal(1),
  name: nonblank.max(120),
  assignment: z.strictObject({
    role: nonblank,
    task: nonblank,
    paths: z.array(z.string().refine(workflowTargetPath)).min(1),
  }),
  clients: z.strictObject({ plan: client, implement: client, review: client }),
});

export type WorkflowConfiguration = z.infer<typeof workflowConfiguration>;
export type WorkflowStep = keyof WorkflowConfiguration["clients"];
export const workflowConfigurationPath = "workflow-config.json";

export const workflowConfigurationV2 = z.strictObject({
  format: z.literal(2),
  workflow: z.strictObject({ key: z.string(), version: z.int().positive(), digest: z.string() }),
  name: nonblank.max(120),
  // No paths leaves the run open to any file in the repository.
  assignment: z.strictObject({
    role: nonblank,
    task: nonblank,
    paths: z.array(z.string().refine(workflowTargetPath)),
  }),
  steps: z.array(workflowStepSchema),
  edges: z.array(workflowEdgeSchema),
});

export type WorkflowConfigurationV2 = z.infer<typeof workflowConfigurationV2>;

export const anyWorkflowConfiguration = z.discriminatedUnion("format", [workflowConfiguration, workflowConfigurationV2]);

/** Layout and classification are authoring-only and never reach the runtime configuration. */
export function toWorkflowConfiguration(
  item: WorkflowItem,
  ref: { key: string; version: number; digest: string },
  assignment: { role: string; task: string; paths: string[] },
): WorkflowConfigurationV2 {
  return { format: 2, workflow: ref, name: item.name, assignment, steps: structuredClone(item.steps), edges: structuredClone(item.edges) };
}
