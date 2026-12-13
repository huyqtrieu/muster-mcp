import { randomUUID } from "node:crypto";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { workflowConfiguration, workflowConfigurationPath } from "../../../core/src/workflow.ts";
import { writeExport } from "../export-files.ts";
import { checkPatch } from "../workflow-git.ts";
import { runbook, runbookRevision, workflowRequirements } from "../workflow-runbook.ts";
import { directory, fromJson, localPath, readLocalFile, sha256, toJson, type Artifact } from "../workflow-files.ts";
import {
  assertAssignment, assertIdentity, checkAssets, checkBundleArtifacts, checkEvidence, inputPath, inventoryAt, matchesBundle,
  pathKey, Pause, readBundle, readPlan, runArtifact, save, stateFile,
} from "../workflow-handoff-checks.ts";
import { handoff, manifest, planInput, submission, implementationInput, verification, reviewInput,
  type Handoff, type PlanInput, type ImplementationInput, type ReviewInput } from "../workflow-records.ts";
import { startV2, validateV2 } from "./workflow-handoff-v2.ts";

const commonOptions = { bundle: { type: "string" }, run: { type: "string" }, inventory: { type: "string" } } as const;
const commonUsage = "--bundle <dir> --run <dir> --inventory <file>";

function separate(left: string, right: string, label: string) {
  const within = (a: string, b: string) => {
    const path = relative(pathKey(a), pathKey(b));
    return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
  };
  if (within(left, right) || within(right, left)) throw new Error(`Run and ${label} paths must be separate.`);
}

async function bundleAt(root: string, expected?: string) {
  const { data, digest } = await readBundle(root, manifest, expected);
  if (data.runbook.revision !== runbookRevision || data.runbook.sha256 !== sha256(runbook)) {
    throw new Error("bundle.json: wrong runbook revision or digest; prepare a new bundle with this std version.");
  }
  await checkBundleArtifacts(root, data, (ref, bytes) => {
    if (ref.path === workflowConfigurationPath) {
      assertAssignment(ref.path, fromJson(bytes, workflowConfiguration, ref.path).assignment, data.assignment);
    }
  });
  return { data, digest };
}

/** The bundle's format, or undefined when bundle.json can't be read as JSON; format 1 checks report why. */
async function bundleFormat(root: string): Promise<unknown> {
  try {
    const value: unknown = JSON.parse((await readLocalFile(join(root, "bundle.json"), "bundle.json")).toString("utf8"));
    return typeof value === "object" && value !== null && "format" in value ? value.format : undefined;
  } catch {
    return undefined;
  }
}

export async function start(args: string[]): Promise<void> {
  const { values, tokens } = parseArgs({ args, options: commonOptions, tokens: true });
  if (tokens.length !== 3 || !values.bundle || !values.run || !values.inventory) {
    throw new Error(`Usage: std workflow start ${commonUsage} (run directory must not exist)`);
  }
  const bundle = localPath(values.bundle);
  const run = localPath(values.run);
  const registered = localPath(values.inventory);
  separate(run, bundle, "bundle");
  separate(run, registered, "inventory");
  await directory(dirname(run), "run parent");
  if (await bundleFormat(bundle) === 2) return startV2(bundle, run, registered);
  const { data, digest } = await bundleAt(bundle);
  const pins = await inventoryAt(registered, data.inventory.sha256);
  const state = handoff.parse({
    format: 1, runId: randomUUID(), bundleSha256: digest, runbookRevision, round: 1,
    inventorySha256: pins.digest, assignment: data.assignment, snapshot: data.snapshot,
    briefSha256: data.brief.sha256, nextStep: "plan", implementerSessionIds: [], reviewerSessionIds: [], accepted: {},
  });
  await writeExport(run, [{ path: stateFile, text: toJson(state) }]);
  console.log("Next step: plan");
}

type AcceptedImplementation = NonNullable<Handoff["accepted"]["implement"]>;

async function checkPlan(run: string, state: Handoff, record: Artifact, input: PlanInput) {
  assertIdentity(state, input, record.path, 1);
  if (input.approval.planSha256 !== input.plan.sha256) {
    throw new Error(`${record.path}: task-owner approval must name the exact plan digest.`);
  }
  const approved = await readPlan(run, input.plan);
  return { checks: approved.requiredChecks, accepted: { record, plan: input.plan, baseRevision: approved.baseRevision } };
}

async function checkImplementation(run: string, state: Handoff, record: Artifact,
                                   input: ImplementationInput, approved: Awaited<ReturnType<typeof checkPlan>>, round: number) {
  assertIdentity(state, input, record.path, round);
  if (input.baseRevision !== approved.accepted.baseRevision || input.planSha256 !== approved.accepted.plan.sha256) {
    throw new Error(`${record.path}: base revision or plan digest differs from the accepted plan.`);
  }
  const patch = await runArtifact(run, input.patch);
  const { path } = input.verification;
  const evidence = fromJson(await runArtifact(run, input.verification), verification, path);
  const blocked = await checkEvidence(run, path, evidence, approved.checks,
    { runId: state.runId, round, patchSha256: input.patch.sha256 });
  await checkPatch(run, input.baseRevision, input.patch.path, patch, state.assignment.paths);
  return { accepted: { record, patch: input.patch }, blocked };
}

async function checkReview(run: string, state: Handoff, record: Artifact, input: ReviewInput,
                           implementation: AcceptedImplementation, round: number) {
  assertIdentity(state, input, record.path, round);
  if (input.patchSha256 !== implementation.patch.sha256) {
    throw new Error(`${record.path}: review must name the accepted patch digest.`);
  }
  if (input.implementationSha256 !== implementation.record.sha256) {
    throw new Error(`${record.path}: review must name the accepted implementation digest.`);
  }
  if (state.implementerSessionIds.includes(input.session.id.toLowerCase())) {
    throw new Error(`${record.path}: review requires a distinct reviewer session, independent of all accepted implementers.`);
  }
  await runArtifact(run, input.findings);
}

async function recheckImplementation(run: string, state: Handoff, implementation: AcceptedImplementation,
                                     approved: Awaited<ReturnType<typeof checkPlan>>, round: number) {
  const { record } = implementation;
  const input = fromJson(await runArtifact(run, record), implementationInput, record.path);
  const prior = await checkImplementation(run, state, record, input, approved, round);
  if (prior.blocked || !isDeepStrictEqual(prior.accepted, implementation) ||
      !state.implementerSessionIds.includes(input.session.id.toLowerCase())) {
    throw new Error(`${stateFile}: inconsistent implementation at round ${round}.`);
  }
}

async function recheckReview(run: string, state: Handoff, record: Artifact, implementation: AcceptedImplementation,
                             round: number, verdict: ReviewInput["verdict"]) {
  const input = fromJson(await runArtifact(run, record), reviewInput, record.path);
  await checkReview(run, state, record, input, implementation, round);
  if (input.verdict !== verdict || !state.reviewerSessionIds.includes(input.session.id.toLowerCase())) {
    throw new Error(`${stateFile}: inconsistent review at round ${round}.`);
  }
}

export async function validate(args: string[]): Promise<void> {
  const { values, tokens } = parseArgs({
    args, tokens: true, options: { ...commonOptions, assets: { type: "string" }, input: { type: "string" } },
  });
  if (tokens.length !== (values.input === undefined ? 4 : 5) || !values.bundle || !values.run || !values.inventory || !values.assets) {
    throw new Error(`Usage: std workflow validate ${commonUsage} --assets <dir> [--input <run-relative-json>]`);
  }
  const run = localPath(values.run);
  const bundle = localPath(values.bundle);
  const assets = localPath(values.assets);
  const registered = localPath(values.inventory);
  separate(run, bundle, "bundle");
  separate(run, assets, "assets");
  separate(run, registered, "inventory");
  if (await bundleFormat(bundle) === 2) return validateV2(bundle, run, assets, registered, values.input);
  const state = fromJson(await readLocalFile(join(run, stateFile), stateFile), handoff, stateFile);
  const { data } = await bundleAt(bundle, state.bundleSha256);
  if (!matchesBundle(state, data)) {
    throw new Error(`${stateFile}: assignment, snapshot, Brief, inventory or runbook differs from the registered bundle.`);
  }
  const pins = (await inventoryAt(registered, data.inventory.sha256)).data.assets;
  const { nextStep, accepted } = state;
  const replacementBlocked = nextStep === "implement" && accepted.implement !== undefined && state.pause?.at === "implement";
  const acceptedStep = accepted.review ? "complete" : accepted.implement ? "review" : accepted.plan ? "implement" : "plan";
  if ((!replacementBlocked && nextStep !== acceptedStep) ||
      (accepted.review && !accepted.implement) || (accepted.implement && !accepted.plan) ||
      (nextStep === "plan" && state.round !== 1) ||
      (state.lastChangesRequested && state.lastChangesRequested.round >= state.round) ||
      (nextStep === "implement" && !accepted.implement && state.round > 1 &&
        state.lastChangesRequested?.round !== state.round - 1)) {
    throw new Error(`${stateFile}: inconsistent accepted steps.`);
  }
  const path = values.input === undefined ? undefined : inputPath(values.input);
  const bytes = path === undefined ? undefined : await readLocalFile(join(run, path), path);
  const input = path !== undefined && bytes !== undefined ? fromJson(bytes, submission, path) : undefined;
  const record = path !== undefined && bytes !== undefined ? { path, sha256: sha256(bytes) } : undefined;
  const replacement = input?.step === "implement" && accepted.implement !== undefined;

  let approved;
  if (accepted.plan) {
    const { record } = accepted.plan;
    approved = await checkPlan(run, state, record, fromJson(await runArtifact(run, record), planInput, record.path));
    if (!isDeepStrictEqual(approved.accepted, accepted.plan)) throw new Error(`${stateFile}: inconsistent accepted plan.`);
  }
  // A replacement supersedes the previous patch, not the approved plan.
  if (!replacement && !replacementBlocked && accepted.implement && approved) {
    await recheckImplementation(run, state, accepted.implement, approved, state.round);
    if (accepted.review) {
      await recheckReview(run, state, accepted.review.record, accepted.implement, state.round, "approved");
    }
  }
  if (nextStep === "implement" && !accepted.implement && approved && state.lastChangesRequested) {
    const { round, implementation, patch, review } = state.lastChangesRequested;
    const predecessor = { record: implementation, patch };
    await recheckImplementation(run, state, predecessor, approved, round);
    await recheckReview(run, state, review, predecessor, round, "changes-requested");
  }

  if (!input && replacementBlocked) throw new Error(`Paused at implement: ${state.pause!.reason}`);
  const attempted = replacement ? "implement" : nextStep;
  try {
    if (!input || !record) {
      if (nextStep !== "complete") await checkAssets(assets, pins, workflowRequirements[nextStep]);
    } else {
      if (input.step === "pause" && input.at === nextStep) {
        assertIdentity(state, input, record.path, state.round);
        throw new Pause(input.reason);
      } else if (input.step === "plan" && nextStep === "plan") {
        const result = await checkPlan(run, state, record, input);
        await checkAssets(assets, pins, workflowRequirements.plan, input.session);
        state.accepted.plan = result.accepted;
        state.nextStep = "implement";
      } else if (input.step === "implement" && (nextStep === "implement" || replacement) && approved) {
        const round = replacement ? state.round + 1 : state.round;
        const result = await checkImplementation(run, state, record, input, approved, round);
        if (input.patch.sha256 === accepted.implement?.patch.sha256) {
          throw new Error(`${record.path}: replacement must have a different patch digest.`);
        }
        if (input.patch.sha256 === state.lastChangesRequested?.patch.sha256) {
          throw new Error(`${record.path}: changes requested; submit a revised patch with fresh verification.`);
        }
        if (result.blocked) throw new Pause(result.blocked);
        await checkAssets(assets, pins, workflowRequirements.implement, input.session);
        state.round = round;
        state.accepted.implement = result.accepted;
        const id = input.session.id.toLowerCase();
        if (!state.implementerSessionIds.includes(id)) state.implementerSessionIds.push(id);
        delete state.accepted.review;
        state.nextStep = "review";
      } else if (input.step === "review" && nextStep === "review" && accepted.implement) {
        await checkReview(run, state, record, input, accepted.implement, state.round);
        const id = input.session.id.toLowerCase();
        if (state.reviewerSessionIds.includes(id)) throw new Error(`${record.path}: review requires a fresh reviewer session.`);
        await checkAssets(assets, pins, workflowRequirements.review, input.session);
        state.reviewerSessionIds.push(id);
        if (input.verdict === "changes-requested") {
          state.lastChangesRequested = {
            round: state.round, implementation: accepted.implement.record, patch: accepted.implement.patch, review: record,
          };
          delete state.accepted.implement;
          state.round++;
          state.nextStep = "implement";
        } else {
          state.accepted.review = { record, verdict: input.verdict };
          state.nextStep = "complete";
        }
      } else {
        throw new Error(`${record.path}: unexpected ${input.step} submission; next step is ${nextStep}.`);
      }
      delete state.pause;
      await save(run, state);
    }
  } catch (error) {
    if (!(error instanceof Pause) || attempted === "complete") throw error;
    if (replacement) state.nextStep = "implement";
    state.pause = { at: attempted, reason: error.message, ...(record ? { input: record } : {}) };
    await save(run, state);
    throw new Error(`Paused at ${attempted}: ${error.message}`);
  }
  console.log(`Next step: ${state.nextStep}`);
  if (state.pause) console.log(`Recorded pause at ${state.pause.at}: ${JSON.stringify(state.pause.reason)}`);
}
