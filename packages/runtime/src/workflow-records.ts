import { z } from "zod";
import { artifact, digest, pathInRoot, text } from "./workflow-files.ts";

export const inventoryPath = "asset-inventory.json";

export const manifest = z.strictObject({
  format: z.literal(1),
  assignment: z.strictObject({ project: text, role: text, task: z.string(), paths: z.array(pathInRoot) }),
  snapshot: z.strictObject({ org: text, version: z.int().positive(), format: z.literal([2, 3, 4, 5, 6, 7]), sha256: digest }),
  runbook: artifact.extend({ path: z.literal("RUNBOOK.md"), revision: z.int().positive() }),
  brief: artifact.extend({ path: z.literal("BRIEF.md") }),
  inventory: artifact.extend({ path: z.literal(inventoryPath) }),
  artifacts: z.array(artifact),
});

const asset = z.strictObject({
  source: text, revision: text.optional(), mode: z.literal("manual"),
  entrypoint: artifact, companions: z.array(artifact),
});
export const inventory = z.strictObject({
  format: z.literal(1),
  assets: z.strictObject({ planning: asset, tdd: asset, verification: asset, reviewer: asset }),
});

export const identity = {
  format: z.literal(1), runId: z.uuid(), bundleSha256: digest, runbookRevision: z.int().positive(),
  round: z.int().positive(),
};

const baseRevision = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u);
const check = z.strictObject({ id: text, command: text });
export const plan = z.strictObject({ baseRevision, body: text, requiredChecks: z.array(check) });
export const session = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,199}$/u),
  provenance: z.enum(["client", "operator"]),
  capabilities: z.array(text),
  assets: z.record(z.string(), digest),
});
export const planInput = z.strictObject({
  ...identity, step: z.literal("plan"), session, plan: artifact,
  approval: z.strictObject({ by: text, planSha256: digest }),
});
export const implementationInput = z.strictObject({
  ...identity, step: z.literal("implement"), session, baseRevision, planSha256: digest,
  patch: artifact, verification: artifact,
});
export const reviewInput = z.strictObject({
  ...identity, step: z.literal("review"), session, mode: z.literal("manual"),
  patchSha256: digest, implementationSha256: digest,
  verdict: z.enum(["approved", "changes-requested"]), findings: artifact,
});
const activeStep = z.enum(["plan", "implement", "review"]);
const pauseInput = z.strictObject({
  ...identity, step: z.literal("pause"), at: activeStep,
  reason: text.refine((reason) => !/[\u0000-\u001f\u007f-\u009f]/u.test(reason)),
});
/** A pause reason the operator writes: one line of plain text. */
export const pauseReason = pauseInput.shape.reason;
export const submission = z.discriminatedUnion("step", [planInput, implementationInput, reviewInput, pauseInput]);
export const verification = z.strictObject({
  format: z.literal(1), runId: identity.runId, round: identity.round, patchSha256: digest,
  checks: z.array(check.extend({ result: z.enum(["passed", "failed", "not-run"]), log: artifact.optional() })),
});
export const handoff = z.strictObject({
  ...identity,
  inventorySha256: digest,
  assignment: manifest.shape.assignment, snapshot: manifest.shape.snapshot, briefSha256: digest,
  nextStep: z.enum(["plan", "implement", "review", "complete"]),
  implementerSessionIds: z.array(session.shape.id),
  reviewerSessionIds: z.array(session.shape.id),
  accepted: z.strictObject({
    plan: z.strictObject({ record: artifact, plan: artifact, baseRevision }).optional(),
    implement: z.strictObject({ record: artifact, patch: artifact }).optional(),
    review: z.strictObject({ record: artifact, verdict: z.literal("approved") }).optional(),
  }),
  lastChangesRequested: z.strictObject({
    round: identity.round, implementation: artifact, patch: artifact, review: artifact,
  }).optional(),
  pause: z.strictObject({ at: activeStep, reason: text, input: artifact.optional() }).optional(),
});
export type Handoff = z.infer<typeof handoff>;
export type Inventory = z.infer<typeof inventory>;
export type Session = z.infer<typeof session>;
export type Verification = z.infer<typeof verification>;
export type PlanInput = z.infer<typeof planInput>;
export type ImplementationInput = z.infer<typeof implementationInput>;
export type ReviewInput = z.infer<typeof reviewInput>;
