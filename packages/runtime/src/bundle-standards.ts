import { join } from "node:path";
import { snapshotSchema, type Snapshot } from "../../core/src/index.ts";
import { readLocalSnapshotFile, stdHome } from "./local-state.ts";
import { fromJson, readLocalFile, sha256 } from "./workflow-files.ts";
import { readBundle } from "./workflow-handoff-checks.ts";
import { manifestV2, snapshotPath, type ManifestV2 } from "./workflow-records-v2.ts";

const unavailable = "This bundle's standards are not available here; pull or prepare the bundle again.";

/** The snapshot bytes a bundle's standards come from: its own snapshot.json when pulled, else the active local snapshot. */
async function pinnedBytes(bundle: string, manifest: ManifestV2): Promise<Buffer | undefined> {
  try {
    return manifest.source?.kind === "pull"
      ? await readLocalFile(join(bundle, snapshotPath), snapshotPath) : (await readLocalSnapshotFile(stdHome())).bytes;
  } catch {
    return undefined;
  }
}

/**
 * The snapshot a format 2 bundle pinned: the one whose sha256 bundle.json records. A pulled bundle carries it as
 * snapshot.json; a bundle prepared locally, including one at runbook revision 1, uses the active local snapshot only while
 * it is still that snapshot. Undefined when it is not available here.
 */
export async function readPinnedSnapshot(bundle: string, manifest: ManifestV2): Promise<Snapshot | undefined> {
  const bytes = await pinnedBytes(bundle, manifest);
  if (!bytes || sha256(bytes) !== manifest.snapshot.sha256) return undefined;
  return fromJson(bytes, snapshotSchema, snapshotPath);
}

/**
 * The format 2 bundle's manifest and the standards it pinned. Refuses a bundle whose pinned snapshot is not available
 * here rather than answer from other standards.
 */
export async function readBundleStandards(bundle: string): Promise<{ manifest: ManifestV2; snapshot: Snapshot }> {
  const { data: manifest } = await readBundle(bundle, manifestV2);
  const snapshot = await readPinnedSnapshot(bundle, manifest);
  if (!snapshot) throw new Error(unavailable);
  return { manifest, snapshot };
}
