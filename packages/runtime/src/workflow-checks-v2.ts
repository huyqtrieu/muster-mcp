import { producedKind, resolveInput, workflowOrder, type ArtifactKind } from "../../core/src/index.ts";
import { assertIdentity, checkAssets, checkEvidence, readPlan, runArtifact } from "./workflow-handoff-checks.ts";
import { fromJson, type Artifact } from "./workflow-files.ts";
import { checkPatch, checkPullRequest } from "./workflow-git.ts";
import type { Accepted, Outcome, RunState, WorkflowGraph } from "./workflow-graph-run.ts";
import { plan, verification, type Inventory } from "./workflow-records.ts";
import { submissionV2, type BundleGit, type HandoffV2, type SubmissionV2 } from "./workflow-records-v2.ts";
import { assetSlot, kindCapabilities } from "./workflow-runbook-v2.ts";

/** What a format 2 submission is checked against besides the graph and the run state. */
export type CheckContext = {
  /** The run directory: submissions, the files they reference, and scratch space for Git checks. */
  run: string;
  /** The directory holding the reviewed local assets. */
  assets: string;
  pins: Inventory["assets"];
  handoff: Pick<HandoffV2, "runId" | "bundleSha256" | "runbookRevision" | "assignment" | "pausedSessions" | "baseBranch">;
  /** The Project's Git workflow the bundle pins, from runbook revision 5; a pull request may not push to its branches. */
  git?: BundleGit | undefined;
  /** The submission file in the run directory; it becomes the accepted record. */
  record: Artifact;
};
/** A submission for a step; a pause is recorded by the caller, not checked here. */
export type StepSubmission = Exclude<SubmissionV2, { kind: "pause" }>;
type Step = WorkflowGraph["steps"][number];
type Input = { name: string; step: string; kind: ArtifactKind | null; entry: Accepted };

const quote = (value: string) => JSON.stringify(value);

/** A step's inputs, each resolved to the accepted upstream step that produces it. */
function acceptedInputs(graph: WorkflowGraph, state: RunState, step: Step, label: string): Input[] {
  return (step.inputs ?? []).map((name) => {
    const source = resolveInput(graph, step.id, name);
    const entry = source && state.accepted[source.step];
    if (!source || !entry) throw new Error(`${label}: input ${quote(name)} of ${quote(step.id)} has no accepted artifact yet.`);
    return { name, step: source.step, kind: source.kind, entry };
  });
}

/** The input of a kind whose accepted artifact has the digest a submission names. */
function inputWithDigest(inputs: Input[], kind: ArtifactKind, digest: string, label: string, field: string): Input {
  const input = inputs.find((candidate) => candidate.kind === kind && candidate.entry.artifact?.sha256 === digest);
  if (!input) throw new Error(`${label}: ${field} must name the accepted ${kind} input.`);
  return input;
}

/** Session IDs a step has used, accepted now or in an earlier round, or in a submission that paused the run, in lowercase. */
function sessionsOf(ctx: CheckContext, state: RunState, step: string): string[] {
  return [state.accepted[step], ...state.history, ...ctx.handoff.pausedSessions ?? []]
    .flatMap((entry) => entry === undefined || ("step" in entry && entry.step !== step) ? [] : entry.sessions)
    .map((id) => id.toLowerCase());
}

/**
 * The step that produced a patch and, through the patch inputs of each producer in turn, every step that produced a
 * patch it was built from, in workflow order.
 */
function patchProducers(graph: WorkflowGraph, producer: string): string[] {
  const found = new Set<string>();
  const stack = [producer];
  while (stack.length) {
    const id = stack.pop()!;
    if (found.has(id)) continue;
    found.add(id);
    for (const name of graph.steps.find((step) => step.id === id)?.inputs ?? []) {
      const source = resolveInput(graph, id, name);
      if (source?.kind === "patch") stack.push(source.step);
    }
  }
  return workflowOrder(graph).filter((id) => found.has(id));
}

/** The required checks of the plan a patch step built on, found through the plan digest its accepted submission names. */
async function requiredChecksFor(ctx: CheckContext, graph: WorkflowGraph, state: RunState, patch: Input, label: string) {
  const step = graph.steps.find(({ id }) => id === patch.step)!;
  const { record } = patch.entry;
  const submitted = fromJson(await runArtifact(ctx.run, record), submissionV2, record.path);
  if (submitted.kind !== "patch") throw new Error(`${record.path}: expected the accepted patch submission.`);
  const source = inputWithDigest(acceptedInputs(graph, state, step, label), "plan", submitted.planSha256, record.path, "planSha256");
  return fromJson(await runArtifact(ctx.run, source.entry.artifact!), plan, source.entry.artifact!.path).requiredChecks;
}

/**
 * Checks one submission against its step and the accepted run so far and returns the entry to accept. It throws a plain
 * error naming the submission file when the kind, provider, session independence, assets, capabilities or artifacts
 * don't match what the step and its inputs require. It doesn't check that the step is ready; acceptStep does.
 */
export async function checkSubmissionV2(ctx: CheckContext, graph: WorkflowGraph, state: RunState,
                                        input: StepSubmission): Promise<Accepted> {
  const label = ctx.record.path;
  assertIdentity(ctx.handoff, input, label, state.round);
  const step = graph.steps.find(({ id }) => id === input.step);
  if (!step) throw new Error(`${label}: ${quote(input.step)} is not a step of this workflow.`);
  const kind = producedKind(step) ?? (step.type as "gate" | "check");
  if (input.kind !== kind) throw new Error(`${label}: step ${quote(step.id)} takes a ${kind} submission, not ${input.kind}.`);
  const inputs = acceptedInputs(graph, state, step, label);
  const sessions = "session" in input ? [await checkSession(ctx, graph, state, step, kind as ArtifactKind, inputs, input)] : [];

  let outcome: Outcome = "done";
  let artifact: Artifact | undefined;
  switch (input.kind) {
    case "plan":
      await readPlan(ctx.run, input.plan);
      artifact = input.plan;
      break;
    case "patch": {
      const source = inputWithDigest(inputs, "plan", input.planSha256, label, "planSha256");
      const approved = fromJson(await runArtifact(ctx.run, source.entry.artifact!), plan, source.entry.artifact!.path);
      if (input.baseRevision !== approved.baseRevision) {
        throw new Error(`${label}: baseRevision differs from the accepted plan ${quote(source.name)}.`);
      }
      // Format 1 refuses the patch a review sent back; here, any patch a back edge sent back in an earlier round.
      const returned = state.history.find((entry) => entry.step === step.id && entry.reopenedBy !== undefined &&
        entry.artifact?.sha256 === input.patch.sha256);
      if (returned) {
        throw new Error(`${label}: this patch was sent back in round ${returned.round}; submit a revised patch with fresh verification.`);
      }
      const bytes = await runArtifact(ctx.run, input.patch);
      // An assignment without paths leaves the whole repository in scope.
      const { paths } = ctx.handoff.assignment;
      await checkPatch(ctx.run, input.baseRevision, input.patch.path, bytes, paths.length ? paths : "repository");
      artifact = input.patch;
      break;
    }
    case "review":
      await runArtifact(ctx.run, input.findings);
      outcome = input.verdict;
      artifact = input.findings;
      break;
    case "notes":
      await runArtifact(ctx.run, input.notes);
      artifact = input.notes;
      break;
    case "pull-request": {
      const patch = inputWithDigest(inputs, "patch", input.patchSha256, label, "patchSha256");
      const { record } = patch.entry;
      const submitted = fromJson(await runArtifact(ctx.run, record), submissionV2, record.path);
      if (submitted.kind !== "patch") throw new Error(`${record.path}: expected the accepted patch submission.`);
      // The accepted patch's base was checked against its plan's approved base when it was accepted.
      if (input.baseRevision !== submitted.baseRevision) {
        throw new Error(`${label}: baseRevision differs from the base of the accepted patch ${quote(patch.name)}.`);
      }
      const { baseBranch } = ctx.handoff;
      if (baseBranch === undefined) throw new Error(`${label}: the run recorded no base branch; start a new run with this std version.`);
      const { patchSha256, branch, headRevision, url } = input;
      const description = await runArtifact(ctx.run, input.description);
      const bytes = await runArtifact(ctx.run, patch.entry.artifact!);
      await checkPullRequest(ctx.run, { patchSha256, branch, headRevision, url, description },
        { sha256: patch.entry.artifact!.sha256, bytes }, input.baseRevision, baseBranch, ctx.git, label);
      artifact = input.description;
      break;
    }
    case "gate": {
      const approved = input.approval.inputs;
      for (const { name, entry } of inputs) {
        // A gate approves what its inputs hand on; an input with no artifact (another gate) is approved by its record.
        if (approved[name] !== (entry.artifact ?? entry.record).sha256) {
          throw new Error(`${label}: approval must name the accepted digest of ${quote(name)}.`);
        }
      }
      const extra = Object.keys(approved).find((name) => !inputs.some((entry) => entry.name === name));
      if (extra !== undefined) throw new Error(`${label}: approval names ${quote(extra)}, which is not an input of ${quote(step.id)}.`);
      outcome = input.approval.decision;
      break;
    }
    case "check": {
      const { path } = input.verification;
      const evidence = fromJson(await runArtifact(ctx.run, input.verification), verification, path);
      const patch = inputWithDigest(inputs, "patch", evidence.patchSha256, path, "patchSha256");
      const checks = await requiredChecksFor(ctx, graph, state, patch, label);
      // Binding the evidence to its own patchSha256 is sound: inputWithDigest just matched it to the accepted patch input.
      const blocked = await checkEvidence(ctx.run, path, evidence, checks,
        { runId: ctx.handoff.runId, round: state.round, patchSha256: evidence.patchSha256 });
      outcome = blocked === undefined ? "passed" : "failed";
      artifact = input.verification;
      break;
    }
  }
  return { record: ctx.record, outcome, ...(artifact ? { artifact } : {}), round: state.round, sessions };
}

/**
 * Names each required check a check submission's verification file doesn't pass: failed, not run or missing. Call it with
 * the run state the submission was checked against, before accepting it moves the patch it checked to history.
 */
export async function failedChecks(ctx: CheckContext, graph: WorkflowGraph, state: RunState,
                                   input: Extract<StepSubmission, { kind: "check" }>): Promise<string[]> {
  const label = ctx.record.path;
  const step = graph.steps.find(({ id }) => id === input.step)!;
  const { path } = input.verification;
  const evidence = fromJson(await runArtifact(ctx.run, input.verification), verification, path);
  const patch = inputWithDigest(acceptedInputs(graph, state, step, label), "patch", evidence.patchSha256, path, "patchSha256");
  const results = new Map(evidence.checks.map(({ id, result }) => [id, result]));
  return (await requiredChecksFor(ctx, graph, state, patch, label)).flatMap(({ id }) => {
    const result = results.get(id);
    if (result === "passed") return [];
    return [`${quote(id)} ${result === "failed" ? "failed" : result === "not-run" ? "was not run" : "is missing"}`];
  });
}

/**
 * Checks an agent session against its step: the provider, independence from the steps it must be independent of in any
 * round, the pinned assets and the capabilities its kind needs. A review must also be independent of every step that
 * produced the reviewed patch or a patch it was built from, and its session must not have reviewed for the step before.
 * Returns the session ID in lowercase, as runs record it.
 */
async function checkSession(ctx: CheckContext, graph: WorkflowGraph, state: RunState, step: Step, kind: ArtifactKind, inputs: Input[],
                            input: Extract<StepSubmission, { session: unknown }>): Promise<string> {
  const label = ctx.record.path;
  const { session } = input;
  const agent = step.agent!;
  if (session.provider !== agent.provider) {
    throw new Error(`${label}: session provider ${quote(session.provider)} differs from the step's provider ${quote(agent.provider)}.`);
  }
  const independentOf = new Set(step.independent_of === undefined ? [] : [step.independent_of]);
  if (input.kind === "review") {
    const producer = inputWithDigest(inputs, "patch", input.patchSha256, label, "patchSha256").step;
    for (const id of patchProducers(graph, producer)) independentOf.add(id);
  }
  const id = session.id.toLowerCase();
  const used = [...independentOf].filter((other) => sessionsOf(ctx, state, other).includes(id));
  if (used.length) {
    throw new Error(`${label}: step ${quote(step.id)} needs a session independent of ${used.map(quote).join(" and ")}; ${quote(id)} was used there.`);
  }
  // As in format 1, every review comes from a fresh session, including after changes were requested or the run paused.
  if (input.kind === "review" && sessionsOf(ctx, state, step.id).includes(id)) {
    throw new Error(`${label}: review step ${quote(step.id)} needs a fresh session; ${quote(id)} already reviewed there.`);
  }
  const slots = (agent.assets ?? []).map(assetSlot);
  const unpinned = slots.find((slot) => !Object.hasOwn(ctx.pins, slot));
  if (unpinned !== undefined) throw new Error(`${label}: asset ${quote(unpinned)} is not in the reviewed inventory.`);
  try {
    await checkAssets(ctx.assets, ctx.pins, Object.fromEntries(slots.map((slot) => [slot, []])), session);
  } catch (error) {
    throw new Error(`${label}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const missing = kindCapabilities[kind].find((capability) => !session.capabilities.includes(capability));
  if (missing !== undefined) throw new Error(`${label}: missing required capability: ${missing}.`);
  return id;
}
