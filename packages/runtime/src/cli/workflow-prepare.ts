import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  anyWorkflowConfiguration, type WorkflowConfiguration, type WorkflowConfigurationV2,
} from "../../../core/src/workflow.ts";
import reviewedInventory from "../../../../docs/portable-workflow-assets.json" with { type: "json" };
import { readLocalSnapshotFile, stdHome } from "../local-state.ts";
import { findRepository } from "../repository.ts";
import { fromJson, localPath, readLocalFile, toJson } from "../workflow-files.ts";
import { stageBundle } from "../workflow-stage.ts";

const usage = "Usage: std workflow prepare --dest <new-directory> [--inventory <file>] (--config <file> | --role <role> --task <text> [paths...])";

export async function prepare(args: string[]): Promise<void> {
  const { values, positionals, tokens } = parseArgs({
    args, options: { dest: { type: "string" }, role: { type: "string" }, task: { type: "string" },
      inventory: { type: "string" }, config: { type: "string" } },
    allowPositionals: true, tokens: true,
  });
  const options = tokens.flatMap((token) => token.kind === "option" ? [token.name] : []);
  if (!values.dest?.trim() || new Set(options).size !== options.length || positionals.some((path) => !path.trim())) {
    throw new Error(usage);
  }
  let roleArg = values.role;
  let taskArg = values.task;
  let targetsArg = positionals;
  let configured: { config: WorkflowConfiguration | WorkflowConfigurationV2; root: string } | undefined;
  if (values.config !== undefined) {
    if (roleArg !== undefined || taskArg !== undefined || positionals.length) {
      throw new Error("--config supplies the assignment; omit --role, --task and target paths.");
    }
    const config = fromJson(await readLocalFile(localPath(values.config), "workflow configuration"),
      anyWorkflowConfiguration, "workflow configuration");
    const repo = await findRepository(process.cwd(), { directory: true });
    if (!repo) throw new Error("Run workflow prepare --config from an enrolled Git repository.");
    configured = { config, root: repo.root };
    roleArg = config.assignment.role;
    taskArg = config.assignment.task;
    targetsArg = config.assignment.paths.map((path) => join(repo.root, path));
  }
  if (!roleArg?.trim() || taskArg === undefined) throw new Error(usage);

  const { snapshot, bytes } = await readLocalSnapshotFile(stdHome());
  const inventoryBytes = values.inventory === undefined
    ? Buffer.from(toJson(reviewedInventory))
    : await readLocalFile(localPath(values.inventory), "reviewed inventory");
  await stageBundle({
    snapshot, snapshotBytes: bytes, config: configured?.config, role: roleArg, task: taskArg, targets: targetsArg,
    repositoryRoot: configured?.root, inventoryBytes, dest: values.dest, source: { kind: "local" }, includeSnapshot: false,
  });
}
