import { parseArgs } from "node:util";
import { composeBrief, detectStacks, matchProject, ungatedReason } from "../../../core/src/index.ts";
import { readLocalSnapshot, stdHome } from "../local-state.ts";
import { manifestReader } from "../manifest.ts";
import { findRepository, readRemotes, toPosix } from "../repository.ts";

export async function brief(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args, options: { role: { type: "string" }, task: { type: "string" } }, allowPositionals: true,
  });
  if (!values.role?.trim() || values.task === undefined) {
    throw new Error("Usage: std brief --role <role> --task <sentence> [paths...]");
  }
  const snapshot = await readLocalSnapshot(stdHome());
  const target = positionals[0];
  const repository = target === undefined
    ? await findRepository(process.cwd(), { directory: true }) : await findRepository(target);
  const match = repository && matchProject(snapshot.projects, toPosix(repository.root), await readRemotes(repository));
  if (!repository || !match) {
    console.log(`std | EMPTY | ${JSON.stringify(target ?? ".")} | no enrolled project`);
    return;
  }
  const { project } = match;
  const targets = [];
  const readManifest = manifestReader(repository.root);
  const overrides = project.stack_overrides;
  if (target === undefined) {
    const detection = await detectStacks(snapshot.stacks, { directory: repository.path, overrides }, readManifest);
    targets.push({ stacks: detection.stacks, versions: detection.versions });
  }
  for (const [index, target] of positionals.entries()) {
    const found = index === 0 ? repository : await findRepository(target);
    if (found?.root !== repository.root) throw new Error("Brief target paths must be in the same enrolled repository.");
    const { path } = found;
    const detection = ungatedReason(project, path) ? undefined : await detectStacks(
      snapshot.stacks, { path, overrides }, readManifest,
    );
    targets.push({ path, stacks: detection?.stacks ?? [], versions: detection?.versions });
  }
  const { text } = composeBrief(snapshot, {
    project, role: values.role.normalize("NFC"), task: values.task, targets,
  });
  process.stdout.write(text);
}
