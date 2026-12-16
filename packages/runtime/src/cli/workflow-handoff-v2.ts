import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { lintWorkflow, producedKind, workflowOrder } from "../../../core/src/index.ts";
import { workflowConfigurationPath, workflowConfigurationV2, type WorkflowConfigurationV2 } from "../../../core/src/workflow.ts";
import { enrolledProject } from "../brief-assignment.ts";
import { readPinnedSnapshot } from "../bundle-standards.ts";
import { writeExport } from "../export-files.ts";
import { findRepository } from "../repository.ts";
import { checkSubmissionV2, failedChecks, type CheckContext, type StepSubmission } from "../workflow-checks-v2.ts";
import { checkedOutBranch } from "../workflow-git.ts";
import { fromJson, readLocalFile, sha256, toJson, type Artifact } from "../workflow-files.ts";
import {
  acceptStep, downstream, initialRun, isComplete, readySteps, reopen, waitingFor, type RunState, type WorkflowGraph,
} from "../workflow-graph-run.ts";
import {
  assertAssignment, assertIdentity, checkBundleArtifacts, inputPath, inventoryAt, matchesBundle, readBundle, runArtifact, save,
  stateFile,
} from "../workflow-handoff-checks.ts";
import {
  bundleGitOf, handoffV2, manifestV2, snapshotPath, submissionV2, type HandoffV2, type ManifestV2,
} from "../workflow-records-v2.ts";
import { profileItems, renderGraphRunbook, type ProfileItems } from "../workflow-runbook-v2.ts";
import { profileLinks } from "../workflow-stage.ts";
import type { Snapshot } from "../../../core/src/index.ts";

/**
 * The artifacts a revision 2 bundle adds: each step Brief and its references, from revision 4 each step's staged Skills
 * and Templates, which bundle.json must also list as artifacts, and for a pulled bundle the snapshot, which must be the
 * snapshot bundle.json records. Only a pulled bundle may carry the snapshot.
 */
function addedArtifacts(data: ManifestV2): Set<string> {
  const refs = Object.values(data.steps ?? {}).flatMap(({ brief, references, skills = {}, templates = {} }) =>
    [brief, references, ...Object.values(skills), ...Object.values(templates)]);
  for (const ref of refs) {
    if (!data.artifacts.some((artifact) => isDeepStrictEqual(artifact, ref))) {
      throw new Error(`bundle.json: step file ${JSON.stringify(ref.path)} is not a listed artifact.`);
    }
  }
  const paths = refs.map(({ path }) => path);
  if (data.source?.kind !== "pull") return new Set(paths);
  const snapshot = data.artifacts.find(({ path }) => path === snapshotPath);
  if (!snapshot) throw new Error(`bundle.json: a pulled bundle must carry ${snapshotPath}.`);
  if (snapshot.sha256 !== data.snapshot.sha256) throw new Error(`bundle.json: ${snapshotPath} is not the recorded snapshot.`);
  return new Set([...paths, snapshotPath]);
}

/**
 * Checks a format 2 bundle as format 1 does (digest, artifacts, assignment) and returns the reviewed workflow it pins.
 * The runbook must be the one this std version renders from that workflow at the bundle's revision, and from revision 2
 * the bundle must hold a Brief for exactly the workflow's agent steps, each for the step's Agent Profile or the
 * assignment Role. From revision 4 it must hold exactly the Skills and Templates each agent step names, and from revision 6
 * also those its Agent Profile links; before revision 4 the workflow may name none and may not open a pull request. At start, from revision 5 its Git workflow must be the one the
 * pinned snapshot gives the assignment's project, and before it the project may have none. expected, the registered
 * bundle's digest, is given when validating a run and absent at start.
 */
async function bundleAt(root: string, expected?: string) {
  const { data, digest } = await readBundle(root, manifestV2, expected);
  if (data.artifacts.filter(({ path }) => path === workflowConfigurationPath).length !== 1) {
    throw new Error(`bundle.json: expected one ${workflowConfigurationPath} artifact.`);
  }
  const found: { config?: WorkflowConfigurationV2 } = {};
  await checkBundleArtifacts(root, data, (ref, bytes) => {
    if (ref.path !== workflowConfigurationPath) return;
    found.config = fromJson(bytes, workflowConfigurationV2, ref.path);
    assertAssignment(ref.path, found.config.assignment, data.assignment);
  }, addedArtifacts(data));
  const config = found.config!;
  if (data.steps) {
    const roles = Object.fromEntries(config.steps.flatMap((step) =>
      step.type === "agent" ? [[step.id, step.agent?.profile ?? data.assignment.role]] : []));
    if (!isDeepStrictEqual(Object.fromEntries(Object.entries(data.steps).map(([id, { role }]) => [id, role])), roles)) {
      throw new Error("bundle.json: step Briefs differ from the workflow's agent steps; prepare a new bundle.");
    }
  }
  // From revision 6, what bundle.json records for a step beyond what it names came from its Agent Profile.
  const profile = data.runbook.revision >= 6 ? profileItems(config, data.steps) : {};
  if (data.runbook.revision >= 4) {
    const staged = (recorded: Record<string, unknown> = {}) => Object.keys(recorded).sort();
    const named = (ids: readonly string[]) => [...ids].sort();
    const differs = config.steps.some((step) => step.type === "agent" && (["skills", "templates"] as const).some((field) => {
      // A step without an Agent Profile stages only what it names.
      const brought = step.agent?.profile === undefined ? [] : profile[step.id]?.[field] ?? [];
      return !isDeepStrictEqual(staged(data.steps?.[step.id]?.[field]), named([...step.agent?.[field] ?? [], ...brought]));
    }));
    if (differs) throw new Error("bundle.json: step Skills or Templates differ from the workflow's agent steps; prepare a new bundle.");
  } else if (config.steps.some((step) => step.agent?.skills?.length || step.agent?.templates?.length || producedKind(step) === "pull-request")) {
    throw new Error("bundle.json: this workflow uses Skills, Templates or a pull-request step, which need runbook revision 4; prepare a new bundle.");
  }
  if (!isDeepStrictEqual(config.workflow, data.workflow)) throw new Error(`${workflowConfigurationPath}: workflow differs from bundle.json.`);
  const graph: WorkflowGraph = { steps: config.steps, edges: config.edges };
  // Agent Profiles were checked against the snapshot at prepare; the graph itself must still lint clean.
  const errors = lintWorkflow({ kind: "workflow", id: data.workflow.key, name: config.name, ...graph }, { agentProfiles: null })
    .filter(({ severity }) => severity === "error");
  if (errors.length) {
    throw new Error(`${workflowConfigurationPath}: workflow has errors (${errors.map(({ code }) => code).join(", ")}); prepare a new bundle.`);
  }
  const starting = expected === undefined;
  const snapshot = starting ? await readPinnedSnapshot(root, data) : undefined;
  await checkGit(data, opensPullRequest(graph), starting, snapshot);
  if (snapshot && data.runbook.revision >= 6) checkProfiles(config, profile, snapshot);
  if (data.runbook.sha256 !== sha256(renderGraphRunbook(config, data.runbook.revision, data.git, profile))) {
    throw new Error("bundle.json: wrong runbook revision or digest; prepare a new bundle with this std version.");
  }
  return { data, digest, graph };
}

/**
 * At start, refuses a bundle whose Git workflow is not the one the pinned snapshot gives the assignment's project: from
 * revision 5 bundle.json records it exactly when the project declares one, and an earlier revision, which can't record
 * it, is refused for a project that declares one. A bundle that records a Git workflow and opens a pull request must also
 * start in a checkout the pinned snapshot enrolls as the assignment's project, so a bundle.json that drifted to another
 * project is caught, and it does not start when the pinned snapshot is not available here. Other bundles never use the
 * Git workflow and are checked only while their snapshot is available. After start the bundle digest pins bundle.json, so
 * validate does not read the snapshot again. These checks run over files the agent's machine can edit: they catch
 * mistakes and drift against the pinned snapshot and the enrolled checkout, not a bundle edited on purpose before start.
 * Branch protection on the Git host is what enforces the protected branches.
 */
async function checkGit(data: ManifestV2, pullRequest: boolean, starting: boolean, snapshot: Snapshot | undefined) {
  if (!starting) return;
  const guarded = pullRequest && data.git !== undefined;
  if (!snapshot) {
    if (guarded) {
      throw new Error("bundle.json: the snapshot this bundle pinned is not available to check the Project's Git workflow; " +
        "pull or prepare the bundle again.");
    }
    return;
  }
  const { project } = data.assignment;
  const enrolled = snapshot.projects.find(({ id }) => id === project);
  if (!enrolled) throw new Error(`bundle.json: the pinned snapshot has no project ${JSON.stringify(project)}; prepare a new bundle.`);
  if (guarded) {
    const repository = await findRepository(process.cwd(), { directory: true });
    const checkout = repository && (await enrolledProject(snapshot, repository))?.project.id;
    if (checkout !== project) {
      throw new Error(`bundle.json: the run's checkout is not project ${JSON.stringify(project)} in the pinned snapshot` +
        `${checkout === undefined ? "" : ` but ${JSON.stringify(checkout)}`}; run from the project's checkout or prepare a new bundle.`);
    }
  }
  const pinned = bundleGitOf(enrolled);
  if (data.runbook.revision < 5) {
    if (pinned) {
      throw new Error(`bundle.json: project ${JSON.stringify(project)} has a Git workflow in the pinned snapshot, which needs runbook ` +
        "revision 5; prepare a new bundle.");
    }
  } else if (!isDeepStrictEqual(data.git, pinned)) {
    throw new Error(`bundle.json: git differs from the Git workflow of project ${JSON.stringify(project)} in the pinned snapshot; ` +
      "prepare a new bundle.");
  }
}

/**
 * At start, from revision 6 and while the pinned snapshot is available, refuses a bundle whose steps stage other Skills or
 * Templates for their Agent Profile than the ones the profile links in that snapshot. Like checkGit, it catches drift, not
 * a bundle edited on purpose before start.
 */
function checkProfiles(config: WorkflowConfigurationV2, profile: ProfileItems, snapshot: Snapshot) {
  for (const step of config.steps) {
    if (step.type !== "agent") continue;
    const expected = profileLinks(snapshot, step);
    const recorded = profile[step.id] ?? { skills: [], templates: [] };
    if (!isDeepStrictEqual([...recorded.skills], expected.skills) || !isDeepStrictEqual([...recorded.templates], expected.templates)) {
      throw new Error(`bundle.json: step ${JSON.stringify(step.id)} stages other Skills or Templates than its Agent Profile links in ` +
        "the pinned snapshot; prepare a new bundle.");
    }
  }
}

/** Whether the workflow has a pull-request step, which bundleAt allows only from runbook revision 4. */
const opensPullRequest = (graph: WorkflowGraph) => graph.steps.some((step) => producedKind(step) === "pull-request");

const runState = ({ round, accepted, rounds, history }: HandoffV2): RunState => ({ round, accepted, rounds, history });

/**
 * Prints the steps that are ready, each agent step with its Brief when the bundle has step Briefs, or throws the recorded
 * pause; a pause comes first because completion ignores it.
 */
function report(graph: WorkflowGraph, state: HandoffV2, steps: ManifestV2["steps"]) {
  if (state.pause) throw new Error(`Paused at ${state.pause.at}: ${state.pause.reason}`);
  const named = state.ready.map((id) => steps?.[id] ? `${id} (brief: ${steps[id].brief.path})` : id);
  if (state.ready.length) console.log(`Next ${state.ready.length === 1 ? "step" : "steps"}: ${named.join(", ")}`);
  else if (isComplete(graph, runState(state))) console.log("Next step: complete");
  else throw new Error(`${stateFile}: no step is ready and the run is not complete; hand it to a human.`);
}

export async function startV2(bundle: string, run: string, registered: string): Promise<void> {
  const { data, digest, graph } = await bundleAt(bundle);
  const pins = await inventoryAt(registered, data.inventory.sha256);
  const initial = initialRun();
  const state = handoffV2.parse({
    format: 2, runId: randomUUID(), bundleSha256: digest, runbookRevision: data.runbook.revision, inventorySha256: pins.digest,
    assignment: data.assignment, snapshot: data.snapshot, briefSha256: data.brief.sha256, workflow: data.workflow,
    ready: readySteps(graph, initial), ...initial,
    // A pull request may not push to the branch the run started from; a run that opens none needs no Git checkout here.
    ...(opensPullRequest(graph) ? { baseBranch: await checkedOutBranch(stateFile) } : {}),
  });
  await writeExport(run, [{ path: stateFile, text: toJson(state) }]);
  report(graph, state, data.steps);
}

/** Throws unless the step is ready: a step of the workflow, not accepted, and every edge into it taken. */
function assertReady(graph: WorkflowGraph, state: RunState, step: string) {
  if (!graph.steps.some(({ id }) => id === step)) throw new Error(`${step} is not a step of this workflow.`);
  if (state.accepted[step] !== undefined) throw new Error(`${step} is not ready; it is already accepted.`);
  const waiting = waitingFor(graph, state, step);
  if (waiting.length) throw new Error(`${step} is not ready; waiting for: ${waiting.join(", ")}`);
}

/**
 * The context an accepted submission was checked in: only sessions paused by its round. A later paused replacement can
 * leave a step downstream of it accepted, and that step was not checked against the replacement's session.
 */
const atRound = (ctx: CheckContext, paused: NonNullable<HandoffV2["pausedSessions"]>, round: number): CheckContext =>
  ({ ...ctx, handoff: { ...ctx.handoff, pausedSessions: paused.filter((entry) => entry.round <= round) } });

/**
 * Re-checks every accepted submission against the run it was accepted into: the same round, and every other accepted
 * step, which holds its inputs. Any upstream step that was redone since would have reopened it. Earlier rounds'
 * records must still match their digests.
 */
async function recheck(run: string, ctx: (record: Artifact) => CheckContext, graph: WorkflowGraph, state: HandoffV2) {
  const steps = new Set(graph.steps.map(({ id }) => id));
  const paused = state.pausedSessions ?? [];
  const known = [...Object.keys(state.accepted), ...[...state.history, ...paused].map(({ step }) => step), ...(state.pause ? [state.pause.at] : [])];
  if (known.some((step) => !steps.has(step)) || !isDeepStrictEqual(state.ready, readySteps(graph, runState(state))) ||
      Object.values(state.accepted).some(({ round }) => round > state.round)) {
    throw new Error(`${stateFile}: inconsistent accepted steps.`);
  }
  for (const step of workflowOrder(graph)) {
    const entry = state.accepted[step];
    if (entry === undefined) continue;
    const { record } = entry;
    const input = fromJson(await runArtifact(run, record), submissionV2, record.path);
    const { [step]: _, ...others } = state.accepted;
    const again = input.kind === "pause" || input.step !== step ? undefined
      : await checkSubmissionV2(atRound(ctx(record), paused, entry.round), graph, { ...runState(state), round: entry.round, accepted: others }, input);
    if (!isDeepStrictEqual(again, entry)) throw new Error(`${stateFile}: inconsistent ${step} at round ${entry.round}.`);
  }
  for (const { record } of state.history) await runArtifact(run, record);
  // A paused submission was checked against a state that is gone, so only its link to the recorded session is checked again.
  // A paused replacement names the next round, which the run reaches only when a replacement is accepted.
  const pausedReplacement = state.pause !== undefined && state.accepted[state.pause.at] !== undefined;
  for (const { step, round, record, sessions } of paused) {
    const input = fromJson(await runArtifact(run, record), submissionV2, record.path);
    if (round > state.round + (pausedReplacement ? 1 : 0) || input.kind === "pause" || input.step !== step || input.round !== round || !("session" in input) ||
        !isDeepStrictEqual(sessions, [input.session.id.toLowerCase()])) {
      throw new Error(`${stateFile}: inconsistent paused session at ${step}.`);
    }
  }
}

export async function validateV2(bundle: string, run: string, assets: string, registered: string,
                                 inputArg: string | undefined): Promise<void> {
  const state = fromJson(await readLocalFile(join(run, stateFile), stateFile), handoffV2, stateFile);
  const { data, graph } = await bundleAt(bundle, state.bundleSha256);
  if (!matchesBundle(state, data) || !isDeepStrictEqual(state.workflow, data.workflow)) {
    throw new Error(`${stateFile}: assignment, snapshot, Brief, inventory, workflow or runbook differs from the registered bundle.`);
  }
  if ((state.baseBranch !== undefined) !== opensPullRequest(graph)) {
    throw new Error(`${stateFile}: invalid baseBranch: it is recorded exactly when the workflow has a pull-request step.`);
  }
  const pins = (await inventoryAt(registered, data.inventory.sha256)).data.assets;
  const ctx = (record: Artifact): CheckContext => ({ run, assets, pins, handoff: state, record, git: data.git });
  await recheck(run, ctx, graph, state);
  if (inputArg === undefined) return report(graph, state, data.steps);

  const path = inputPath(inputArg);
  const bytes = await readLocalFile(join(run, path), path);
  const input = fromJson(bytes, submissionV2, path);
  const record = { path, sha256: sha256(bytes) };
  const step = input.kind === "pause" ? input.at : input.step;
  const before = runState(state);
  // Resubmitting an accepted agent step replaces its artifact in a new round, reopening it and everything after it.
  const replacing = input.kind !== "pause" && before.accepted[step] !== undefined &&
    graph.steps.find(({ id }) => id === step)?.type === "agent";
  const { pause } = state;
  if (pause && pause.at !== step && !(replacing && downstream(graph, step).has(pause.at))) {
    throw new Error(`${path}: the run is paused at ${pause.at}; only a submission for ${pause.at}, or a replacement that reopens it, continues it.`);
  }
  if (replacing && submittedArtifact(input)?.sha256 === before.accepted[step]!.artifact?.sha256) {
    throw new Error(`${path}: replacement must have a different ${input.kind} digest.`);
  }
  const base = replacing ? reopen(graph, before, step) : before;
  assertReady(graph, base, step);
  if (input.kind === "pause") {
    assertIdentity(state, input, path, state.round);
    state.pause = { at: step, reason: input.reason, input: record };
  } else {
    const entry = await checkSubmissionV2(ctx(record), graph, base, input);
    // A failed check names what failed, read back from its verification file while the patch it checked is accepted.
    const failed = entry.outcome === "failed" && input.kind === "check"
      ? await failedChecks(ctx(record), graph, base, input).then((names) => `required check${names.length === 1 ? "" : "s"} ${names.join(", ")}`)
      : undefined;
    const result = acceptStep(graph, base, step, entry);
    if (result.pause !== undefined) {
      // The run keeps its state from before this submission, so a corrected submission for the step can clear the pause.
      state.pause = { at: step, reason: failed ? `${result.pause}; ${failed}` : result.pause, input: record };
      // Its session was checked for the step, so it counts as used there through later pauses and rounds.
      if (entry.sessions.length) {
        const used = { step, round: entry.round, record, sessions: entry.sessions };
        state.pausedSessions = [...(state.pausedSessions ?? []).filter((other) => !isDeepStrictEqual(other, used)), used];
      }
    } else {
      Object.assign(state, result.state);
      delete state.pause;
      if (failed) console.error(`${step} ended failed: ${failed}.`);
    }
  }
  state.ready = readySteps(graph, runState(state));
  await save(run, handoffV2.parse(state));
  report(graph, state, data.steps);
}

/** The artifact an agent submission hands on; gates and checks hand on none. */
function submittedArtifact(input: StepSubmission): Artifact | undefined {
  switch (input.kind) {
    case "plan": return input.plan;
    case "patch": return input.patch;
    case "review": return input.findings;
    case "notes": return input.notes;
    case "pull-request": return input.description;
    default: return undefined;
  }
}
