import { detectStacks, matchProject, ungatedReason, type Snapshot } from "../../core/src/index.ts";
import { manifestReader } from "./manifest.ts";
import { findRepository, readRemotes, toPosix } from "./repository.ts";

/** The project the snapshot enrolls for a repository, by its root and remotes, as Briefs and bundles resolve it. */
export async function enrolledProject(snapshot: Snapshot, repository: Parameters<typeof readRemotes>[0]) {
  return matchProject(snapshot.projects, toPosix(repository.root), await readRemotes(repository));
}

/** Resolve local project, path, and stack context for both Brief delivery modes. */
export async function readBriefAssignment(snapshot: Snapshot, role: string, task: string, paths: readonly string[]) {
  const target = paths[0];
  const repository = target === undefined
    ? await findRepository(process.cwd(), { directory: true }) : await findRepository(target);
  const match = repository && await enrolledProject(snapshot, repository);
  if (!repository || !match) return undefined;

  const { project } = match;
  const targets = [];
  const readManifest = manifestReader(repository.root);
  const overrides = project.stack_overrides;
  if (target === undefined) {
    const detection = await detectStacks(snapshot.stacks, { directory: repository.path, overrides }, readManifest);
    targets.push({ stacks: detection.stacks, versions: detection.versions });
  }
  for (const [index, path] of paths.entries()) {
    const found = index === 0 ? repository : await findRepository(path);
    if (found?.root !== repository.root) throw new Error("Brief target paths must be in the same enrolled repository.");
    const detection = ungatedReason(project, found.path) ? undefined : await detectStacks(
      snapshot.stacks, { path: found.path, overrides }, readManifest,
    );
    targets.push({ path: found.path, stacks: detection?.stacks ?? [], versions: detection?.versions });
  }
  return { project, role: role.normalize("NFC"), task, targets, repositoryRoot: repository.root };
}
