import { z } from "zod";
import { branchName, branchPattern, workspaceId, type Snapshot } from "../../core/src/index.ts";
import { artifact, digest, text } from "./workflow-files.ts";
import type { Outcome } from "./workflow-graph-run.ts";
import { identity, manifest, pauseReason, plan, session } from "./workflow-records.ts";

/** A workflow step ID, as the workflow kind allows it. */
const stepId = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/u);

/** Where an agent step's Brief and references are staged in a bundle. */
export const stepBriefPath = (step: string) => `steps/${step}/BRIEF.md`;
export const stepReferencesPath = (step: string) => `steps/${step}/REFERENCES.md`;
/** Where a Skill or Template an agent step names is staged, from runbook revision 4, and from revision 6 one its Agent Profile links. */
export const stepSkillPath = (step: string, id: string) => `steps/${step}/skills/${id}/SKILL.md`;
export const stepTemplatePath = (step: string, id: string) => `steps/${step}/templates/${id}.md`;
/** Where a bundle that carries its own snapshot stages it. */
export const snapshotPath = "snapshot.json";

/**
 * A Project's Git workflow as a bundle pins it from the snapshot: the branch pull requests target and the branches, or
 * patterns, a pull request may never push to.
 */
export const bundleGit = z.strictObject({ baseBranch: branchName, protectedBranches: z.array(branchPattern).min(1).max(20) });
export type BundleGit = z.infer<typeof bundleGit>;

/** A snapshot project's Git workflow as bundle.json records it, or undefined when the project declares none. */
export const bundleGitOf = ({ git }: Snapshot["projects"][number]): BundleGit | undefined =>
  git && { baseBranch: git.base_branch, protectedBranches: git.protected_branches };

/**
 * A format 2 bundle: the format 1 manifest plus the reviewed workflow it was prepared from and a generated runbook.
 * From runbook revision 2 it also records each agent step's Brief, composed for the step's Agent Profile or else the
 * assignment Role, and where the standards came from: the local snapshot, or a pull from a Muster server's catalog.
 * Revision 3 records the same; only its runbook text differs. Revision 4 also records, for every agent step, the Skills
 * and Templates staged for it by ID, empty when it names none. Revision 5 also records the assignment project's Git
 * workflow, exactly when the project declares one. Revision 6 also stages, beside an agent step's own Skills and Templates
 * and recorded with them, the approved Skills and Templates its Agent Profile links that the step doesn't name.
 */
export const manifestV2 = manifest.extend({
  format: z.literal(2),
  workflow: z.strictObject({ key: text, version: z.int().positive(), digest: text }),
  runbook: artifact.extend({ path: z.literal("RUNBOOK.md"), revision: z.literal([1, 2, 3, 4, 5, 6]) }),
  steps: z.record(stepId, z.strictObject({
    role: text, brief: artifact, references: artifact,
    skills: z.record(workspaceId, artifact).optional(), templates: z.record(workspaceId, artifact).optional(),
  })).optional(),
  source: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("local") }),
    z.strictObject({ kind: z.literal("pull"), server: text, catalog: digest }),
  ]).optional(),
  git: bundleGit.optional(),
}).superRefine(({ runbook, steps, source, git }, ctx) => {
  const listed = runbook.revision !== 1;
  if ((steps !== undefined) !== listed) ctx.addIssue({ code: "custom", path: ["steps"], message: "steps are recorded from runbook revision 2" });
  if ((source !== undefined) !== listed) ctx.addIssue({ code: "custom", path: ["source"], message: "source is recorded from runbook revision 2" });
  if (git !== undefined && runbook.revision < 5) ctx.addIssue({ code: "custom", path: ["git"], message: "git is recorded from runbook revision 5" });
  const staged = runbook.revision >= 4;
  for (const [step, { brief, references, skills, templates }] of Object.entries(steps ?? {})) {
    if (brief.path !== stepBriefPath(step) || references.path !== stepReferencesPath(step)) {
      ctx.addIssue({ code: "custom", path: ["steps", step], message: "step Brief paths must name the step" });
    }
    if ((skills !== undefined) !== staged || (templates !== undefined) !== staged) {
      ctx.addIssue({ code: "custom", path: ["steps", step], message: "step Skills and Templates are recorded from runbook revision 4" });
    }
    const misplaced = Object.entries(skills ?? {}).some(([id, { path }]) => path !== stepSkillPath(step, id)) ||
      Object.entries(templates ?? {}).some(([id, { path }]) => path !== stepTemplatePath(step, id));
    if (misplaced) ctx.addIssue({ code: "custom", path: ["steps", step], message: "staged Skill and Template paths must name the step and ID" });
  }
});
export type ManifestV2 = z.infer<typeof manifestV2>;

const identityV2 = { ...identity, format: z.literal(2) };
const sessionId = session.shape.id;
const outcomes = ["done", "approved", "changes-requested", "passed", "failed"] as const satisfies readonly Outcome[];
const verdict = z.enum(["approved", "changes-requested"]);

/** An agent session: format 1's session plus the provider it ran on, and the model and effort the operator attests. */
export const sessionV2 = session.extend({ provider: text, model: text.optional(), effort: text.optional() });

const forStep = { ...identityV2, step: stepId };
/** One submission for a step, by the kind of artifact the step hands on, or a pause at a step. */
export const submissionV2 = z.discriminatedUnion("kind", [
  z.strictObject({ ...forStep, kind: z.literal("plan"), session: sessionV2, plan: artifact }),
  z.strictObject({
    ...forStep, kind: z.literal("patch"), session: sessionV2, baseRevision: plan.shape.baseRevision, planSha256: digest,
    patch: artifact,
  }),
  z.strictObject({
    ...forStep, kind: z.literal("review"), session: sessionV2, mode: z.literal("manual"), patchSha256: digest,
    findings: artifact, verdict,
  }),
  z.strictObject({ ...forStep, kind: z.literal("notes"), session: sessionV2, notes: artifact }),
  z.strictObject({
    ...forStep, kind: z.literal("pull-request"), session: sessionV2, baseRevision: plan.shape.baseRevision, patchSha256: digest,
    branch: text, headRevision: plan.shape.baseRevision, url: text, description: artifact,
  }),
  z.strictObject({
    ...forStep, kind: z.literal("gate"),
    approval: z.strictObject({ by: text, decision: verdict, inputs: z.record(z.string(), digest) }),
  }),
  z.strictObject({ ...forStep, kind: z.literal("check"), verification: artifact }),
  z.strictObject({ ...identityV2, kind: z.literal("pause"), at: stepId, reason: pauseReason }),
]);
export type SubmissionV2 = z.infer<typeof submissionV2>;

const sessions = z.array(sessionId);
/** A format 2 run: the bundle it was started from, the steps ready next, and the run state the graph moves through. */
export const handoffV2 = z.strictObject({
  ...identityV2,
  inventorySha256: digest,
  assignment: manifest.shape.assignment,
  snapshot: manifest.shape.snapshot,
  briefSha256: digest,
  workflow: manifestV2.shape.workflow,
  ready: z.array(stepId),
  accepted: z.record(stepId, z.strictObject({
    record: artifact, outcome: z.enum(outcomes), artifact: artifact.optional(), round: identity.round, sessions,
  })),
  /** Traversals per back edge, keyed by edge ID. */
  rounds: z.record(z.string(), z.int().positive()),
  /** Reopened acceptances; reopenedBy is the ID of the back edge that reopened one, and is absent for a replacement. */
  history: z.array(z.strictObject({
    step: stepId, round: identity.round, record: artifact, artifact: artifact.optional(), sessions, reopenedBy: z.string().optional(),
  })),
  pause: z.strictObject({ at: stepId, reason: text, input: artifact.optional() }).optional(),
  /**
   * Agent submissions that were checked but paused the run instead of being accepted, oldest first. Their sessions count
   * as used at their step, so a paused reviewer can't review for the step again. Absent until the first one.
   */
  pausedSessions: z.array(z.strictObject({ step: stepId, round: identity.round, record: artifact, sessions })).optional(),
  /**
   * From runbook revision 4, when the workflow has a pull-request step: the short name of the branch HEAD pointed to in
   * the run's repository at start, or null when HEAD was detached. A pull request may not push to it. Validation checks
   * it is present exactly when the bundle's workflow opens a pull request.
   */
  baseBranch: text.nullable().optional(),
}).superRefine(({ runbookRevision, baseBranch }, ctx) => {
  if (baseBranch !== undefined && runbookRevision < 4) {
    ctx.addIssue({ code: "custom", path: ["baseBranch"], message: "baseBranch is recorded only from runbook revision 4" });
  }
});
export type HandoffV2 = z.infer<typeof handoffV2>;
