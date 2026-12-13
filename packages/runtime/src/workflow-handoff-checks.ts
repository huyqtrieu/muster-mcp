import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { z } from "zod";
import { isKitPayloadPath } from "../../core/src/path.ts";
import { workflowConfigurationPath } from "../../core/src/workflow.ts";
import { checkBase } from "./workflow-git.ts";
import { fromJson, pathInRoot, readArtifact, readLocalFile, sha256, toJson, type Artifact } from "./workflow-files.ts";
import { inventory, plan, type Handoff, type Inventory, type Session, type Verification } from "./workflow-records.ts";
import type { HandoffV2 } from "./workflow-records-v2.ts";

/**
 * Checks shared by the format 1 and format 2 handoff commands: the prepared bundle, the run directory and its state
 * file, the pinned assets, plans and verification evidence.
 */

export const stateFile = "handoff.json";
export const pathKey = (path: string) => path.normalize("NFC").toUpperCase().normalize("NFC");

/** A reason the run stops at a step until a corrected submission for it is accepted. */
export class Pause extends Error {}

type Manifest = { runbook: Artifact & { revision: number }; brief: Artifact; inventory: Artifact; artifacts: Artifact[];
  assignment: Handoff["assignment"]; snapshot: Handoff["snapshot"] };

/** Reads bundle.json, checks it is the registered bundle when one is expected, and parses it. */
export async function readBundle<T>(root: string, schema: z.ZodType<T>, expected?: string) {
  const bytes = await readLocalFile(join(root, "bundle.json"), "bundle.json");
  const digest = sha256(bytes);
  if (expected !== undefined && digest !== expected) {
    throw new Error("bundle.json: digest differs from the registered bundle; restore it or start a new run.");
  }
  return { data: fromJson(bytes, schema, "bundle.json"), digest };
}

/**
 * Checks the bundle lists one REFERENCES.md, only known artifacts and no path twice (case- and Unicode-folded), and reads
 * every ref by digest, handing each artifact's bytes to onArtifact as it goes. known names the paths the bundle's format
 * allows beyond REFERENCES.md, the workflow configuration and Kit files.
 */
export async function checkBundleArtifacts(root: string, data: Pick<Manifest, "runbook" | "brief" | "inventory" | "artifacts">,
                                           onArtifact: (ref: Artifact, bytes: Buffer) => void, known: ReadonlySet<string> = new Set()) {
  if (data.artifacts.filter(({ path }) => path === "REFERENCES.md").length !== 1) {
    throw new Error("bundle.json: expected one REFERENCES.md artifact.");
  }
  for (const { path } of data.artifacts) {
    if (path !== "REFERENCES.md" && path !== workflowConfigurationPath && !isKitPayloadPath(path) && !known.has(path)) {
      throw new Error(`bundle.json: unexpected artifact ${JSON.stringify(path)}.`);
    }
  }
  const paths = new Set<string>();
  for (const ref of [data.runbook, data.brief, data.inventory, ...data.artifacts]) {
    const key = pathKey(ref.path);
    if (paths.has(key)) throw new Error(`bundle.json: duplicate artifact ${JSON.stringify(ref.path)}.`);
    paths.add(key);
    onArtifact(ref, await readArtifact(root, ref));
  }
}

/** Throws unless a workflow configuration's assignment is the bundle's, without the project. */
export function assertAssignment(path: string, configured: unknown, assignment: Manifest["assignment"]) {
  const { role, task, paths } = assignment;
  if (!isDeepStrictEqual(configured, { role, task, paths })) {
    throw new Error(`${path}: assignment differs from bundle.json.`);
  }
}

/** Whether a run's state names the bundle's assignment, snapshot, Brief, inventory and runbook revision. */
export function matchesBundle(state: Pick<Handoff, "runbookRevision" | "briefSha256" | "inventorySha256" | "assignment" | "snapshot">,
                              data: Pick<Manifest, "runbook" | "brief" | "inventory" | "assignment" | "snapshot">) {
  return state.runbookRevision === data.runbook.revision && state.briefSha256 === data.brief.sha256 &&
    state.inventorySha256 === data.inventory.sha256 &&
    isDeepStrictEqual(state.assignment, data.assignment) && isDeepStrictEqual(state.snapshot, data.snapshot);
}

export async function inventoryAt(path: string, expected: string) {
  const bytes = await readLocalFile(path, "reviewed inventory");
  const digest = sha256(bytes);
  if (digest !== expected) {
    throw new Error("Reviewed inventory digest mismatch; select the inventory pinned in bundle.json or prepare a new bundle.");
  }
  return { data: fromJson(bytes, inventory, "reviewed inventory"), digest };
}

export function inputPath(path: string) {
  if (!pathInRoot.safeParse(path).success || path.toLowerCase() === stateFile) {
    throw new Error(`Unsafe run artifact path: ${JSON.stringify(path)}.`);
  }
  return path;
}

/** Reads a ref from the run directory, which may not name handoff.json. */
export async function runArtifact(run: string, ref: Artifact) {
  inputPath(ref.path);
  return readArtifact(run, ref);
}

export async function save(run: string, state: Handoff | HandoffV2) {
  const pending = join(run, `.handoff-${randomUUID()}.json`);
  await writeFile(pending, toJson(state), { flag: "wx", mode: 0o600 });
  try {
    await rename(pending, join(run, stateFile));
  } finally {
    await rm(pending, { force: true });
  }
}

export function assertIdentity(state: Pick<Handoff, "runId" | "bundleSha256" | "runbookRevision">,
                               input: Pick<Handoff, "runId" | "bundleSha256" | "runbookRevision" | "round">, label: string, round: number) {
  for (const key of ["runId", "bundleSha256", "runbookRevision"] as const) {
    if (input[key] !== state[key]) throw new Error(`${label}: ${key} does not match the registered run.`);
  }
  if (input.round !== round) throw new Error(`${label}: expected round ${round}; regenerate the input for this round.`);
}

/** Reads each required pinned asset and, given a session, checks it attests the pins and the capabilities per slot. */
export async function checkAssets(root: string, pins: Inventory["assets"], required: Readonly<Record<string, readonly string[]>>,
                                  session?: Session) {
  for (const [slot, capabilities] of Object.entries(required)) {
    const asset = pins[slot as keyof typeof pins];
    try {
      for (const ref of [asset.entrypoint, ...asset.companions]) await readArtifact(root, ref);
    } catch (error) {
      throw new Pause(`Required ${slot} asset: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (session && session.assets[slot] !== asset.entrypoint.sha256) {
      throw new Pause(`Session did not attest the pinned ${slot} asset.`);
    }
    if (session) for (const capability of capabilities) {
      if (!session.capabilities.includes(capability)) throw new Pause(`Missing required capability: ${capability} (${slot}).`);
    }
  }
}

/** Reads a plan file and checks its required check IDs are unique and its base revision is a local commit. */
export async function readPlan(run: string, ref: Artifact) {
  const approved = fromJson(await runArtifact(run, ref), plan, ref.path);
  if (new Set(approved.requiredChecks.map(({ id }) => id)).size !== approved.requiredChecks.length) {
    throw new Error(`${ref.path}: required check IDs must be unique.`);
  }
  await checkBase(run, approved.baseRevision, ref.path);
  return approved;
}

/**
 * Checks verification evidence is bound to the run, round and patch and lists each required check once with its
 * command, reading every log. Returns why the checks don't pass, if they don't: one failed, was not run or is missing.
 */
export async function checkEvidence(run: string, path: string, evidence: Verification,
                                    checks: ReadonlyArray<{ id: string; command: string }>,
                                    bound: Pick<Verification, "runId" | "round" | "patchSha256">) {
  if (evidence.runId !== bound.runId || evidence.round !== bound.round || evidence.patchSha256 !== bound.patchSha256) {
    throw new Error(`${path}: evidence must name this run, round and exact patch digest.`);
  }
  const expected = new Map(checks.map(({ id, command }) => [id, command]));
  let blocked: string | undefined;
  for (const { id, command, result, log } of evidence.checks) {
    if (expected.get(id) !== command) throw new Error(`${path}: unexpected, duplicate or changed check ${JSON.stringify(id)}.`);
    expected.delete(id);
    if (!log && result !== "not-run") throw new Error(`${path}: missing log for required check ${JSON.stringify(id)}.`);
    if (log) await runArtifact(run, log);
    if (result !== "passed") blocked ??= `required check ${JSON.stringify(id)} ${result === "failed" ? "failed" : "was not run"}.`;
  }
  if (expected.size) blocked ??= `required check ${JSON.stringify(expected.keys().next().value)} is missing.`;
  return blocked;
}
