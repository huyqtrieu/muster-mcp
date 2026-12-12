import { detectStacks, matchProject, ungatedReason, type Snapshot } from "../../core/src/index.ts";
import { manifestReader } from "./manifest.ts";
import { findRepository, readRemotes, toPosix } from "./repository.ts";

/** The same offline project, path, and stack context for why and scoped export. */
export async function readRuleContext(snapshot: Snapshot, target: string) {
  const repository = await findRepository(target);
  const match = repository && matchProject(snapshot.projects, toPosix(repository.root), await readRemotes(repository));
  if (!repository || !match) return undefined;

  const { path } = repository;
  const ungated = ungatedReason(match.project, path);
  const detection = ungated ? undefined : await detectStacks(
    snapshot.stacks, { path, overrides: match.project.stack_overrides }, manifestReader(repository.root),
  );
  return { ...match, path, ungated, detection, stacks: detection?.stacks ?? [] };
}
