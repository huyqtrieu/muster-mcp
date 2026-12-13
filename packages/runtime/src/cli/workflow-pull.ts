import { lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { compileStandards, workflowOrder, type Snapshot, type WorkflowItem } from "../../../core/src/index.ts";
import { toWorkflowConfiguration } from "../../../core/src/workflow.ts";
import reviewedInventory from "../../../../docs/portable-workflow-assets.json" with { type: "json" };
import { openCatalog, type ApprovedEntry } from "../mcp-catalog.ts";
import { findRepository } from "../repository.ts";
import { localPath, readLocalFile, toJson } from "../workflow-files.ts";
import { inventoryPath } from "../workflow-records.ts";
import { stageBundle } from "../workflow-stage.ts";
import { reportDiagnostics } from "./build.ts";

const usage = "Usage: std workflow pull <workflow-key> --server <origin> --dest <new-directory> (--task <text> | --task-file <file>) " +
  "[--role <role>] [--inventory <file>] [paths...]";
const loopback = (host: string) => host === "localhost" || host === "[::1]" || /^127(?:\.\d{1,3}){3}$/u.test(host);

/** The server's origin; http only to this machine. */
function serverOrigin(value: string): URL {
  const invalid = new Error("Pass --server as the Muster server's origin, such as https://muster.example.com.");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || url.pathname !== "/" ||
      url.search || url.hash) throw invalid;
  if (url.protocol === "http:" && !loopback(url.hostname)) throw new Error("Use https for a Muster server that is not on this machine.");
  return url;
}

async function readTask(file: string): Promise<string> {
  const bytes = await readLocalFile(localPath(file), "task file");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("task file: expected UTF-8 text.");
  }
}

type ApprovedWorkflow = Omit<ApprovedEntry, "item"> & { item: WorkflowItem };

/** The workflow with this key from the export, so it is pinned to the same catalog as the standards. */
function exportedWorkflow(items: ApprovedEntry[], key: string): ApprovedWorkflow {
  const found = items.find((entry) => entry.key === key);
  if (found?.item.kind !== "workflow") throw new Error(`No approved workflow ${key}.`);
  return { ...found, item: found.item };
}

/** --role, else the workflow's default Role, else the Agent Profile of its first step that names one. */
function defaultRole({ key, item }: ApprovedWorkflow, role: string | undefined): string {
  const named = role ?? item.assignment_defaults?.role ?? workflowOrder(item)
    .map((id) => item.steps.find((step) => step.id === id)?.agent?.profile).find((profile) => profile !== undefined);
  if (named === undefined) throw new Error(`Pass --role: workflow ${key} names no default role.`);
  return named;
}

/**
 * Pulls an approved workflow and the approved standards from a Muster server's MCP endpoint, compiles the standards into
 * a snapshot kept inside the bundle, and stages a format 2 bundle. Target paths are optional: without them, patch steps may
 * change any file in the repository. The local snapshot is not used.
 */
export async function pull(args: string[]): Promise<number> {
  const { values, positionals, tokens } = parseArgs({
    args, options: { server: { type: "string" }, dest: { type: "string" }, task: { type: "string" }, "task-file": { type: "string" },
      role: { type: "string" }, inventory: { type: "string" } },
    allowPositionals: true, tokens: true,
  });
  const options = tokens.flatMap((token) => token.kind === "option" ? [token.name] : []);
  const [key, ...paths] = positionals;
  if (!key?.trim() || values.server === undefined || !values.dest?.trim() || new Set(options).size !== options.length ||
      (values.task === undefined) === (values["task-file"] === undefined) || values.role?.trim() === "" ||
      paths.some((path) => !path.trim())) {
    throw new Error(usage);
  }
  const token = process.env.MUSTER_MCP_TOKEN?.trim();
  if (!token) throw new Error("Set MUSTER_MCP_TOKEN to a token from Connect MCP in the console.");
  const server = serverOrigin(values.server);
  // Refuse before connecting; staging checks again when it creates the directory.
  const dest = resolve(values.dest);
  if (await lstat(dest).then(() => true, (error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return false;
    throw error;
  })) throw new Error(`Export destination already exists: ${dest}`);
  const task = values.task ?? await readTask(values["task-file"]!);
  if (!task.trim()) throw new Error("The task is blank; pass the ticket text with --task or --task-file.");
  const inventoryBytes = values.inventory === undefined
    ? Buffer.from(toJson(reviewedInventory))
    : await readLocalFile(localPath(values.inventory), "reviewed inventory");

  const repo = await findRepository(process.cwd(), { directory: true });
  if (!repo) throw new Error("Run workflow pull from an enrolled Git repository.");
  const relative = [];
  for (const path of paths) {
    const found = await findRepository(path);
    if (found?.root !== repo.root) throw new Error("Target paths must be in the current repository.");
    relative.push(found.path);
  }

  const catalog = await openCatalog(server, token);
  let exported: Awaited<ReturnType<typeof catalog.exportAll>>;
  try {
    exported = await catalog.exportAll();
  } finally {
    await catalog.close();
  }
  const workflow = exportedWorkflow(exported.items, key);
  const role = defaultRole(workflow, values.role);
  // Other workflows never reach a snapshot, so an unrelated broken one must not block this pull.
  const items = exported.items.flatMap((entry) => entry.item.kind !== "workflow" || entry.key === key ? [entry.item] : []);
  const version = Number.parseInt(exported.catalog.slice(0, 7), 16) + 1;
  const compiled = await compileStandards(items, { version, org: "muster" });
  reportDiagnostics(compiled);
  if (compiled.diagnostics.some(({ code }) => code === "missing_settings")) {
    console.error(`The approved standards on ${server.origin} have no Settings item; approve one in the console and pull again.`);
  }
  if (!compiled.snapshot) return 1;
  const snapshotBytes = Buffer.from(JSON.stringify(compiled.snapshot));
  // Compose from the bytes the bundle carries, as a later reader of snapshot.json sees them.
  const snapshot = JSON.parse(snapshotBytes.toString("utf8")) as Snapshot;

  const { item, ...ref } = workflow;
  await stageBundle({
    snapshot, snapshotBytes, config: toWorkflowConfiguration(item, ref, { role, task, paths: relative }), role, task,
    targets: relative.map((path) => join(repo.root, path)), repositoryRoot: repo.root, inventoryBytes, dest: values.dest,
    source: { kind: "pull", server: server.origin, catalog: exported.catalog }, includeSnapshot: true,
  });
  console.log(`Pulled ${key} v${workflow.version} into ${values.dest} (standards ${exported.catalog.slice(0, 12)}).`);
  console.log(`Next: std workflow start --bundle ${values.dest} --run <dir> --inventory ${join(values.dest, inventoryPath)}`);
  return 0;
}
