import { parseArgs } from "node:util";
import {
  renderClaudeMd, renderNativeLean, renderNativeRules, renderStandards, resolveRules, type Snapshot,
} from "../../../core/src/index.ts";
import { writeExport } from "../export-files.ts";
import { readLocalSnapshot, stdHome } from "../local-state.ts";
import { readRuleContext } from "../rule-context.ts";

const usage = `Usage: std export --dir <destination>
       std export --native-rules <destination> [--path <path> [--role <role>]]
       std export --native-lean <destination>
       std export --claude-md
       std export --claude-md-line`;

const help = `${usage}

Each directory export creates a fresh staging directory under an existing, non-symlink parent.
--dir writes the authored layout for std build.
--native-lean writes path rules, a team-standards skill, and Skill, thin Role and Command files without a plugin.
--native-rules writes native Markdown and prints JSON with the scope and ordered Rule IDs.
Without --path it exports the corpus; --path selects once in the same offline context as std why
(Role defaults to main; no task is supplied). Installed native rules use paths, not dynamic project,
stack, Role, task, or slot selection.
--claude-md and --claude-md-line print to stdout; neither installs instructions.`;

const formats = ["dir", "native-rules", "native-lean", "claude-md", "claude-md-line"] as const;

export async function exportStandards(args: string[]): Promise<void> {
  const { values, tokens } = parseArgs({ args, tokens: true, options: {
    dir: { type: "string" },
    "native-rules": { type: "string" },
    "native-lean": { type: "string" },
    "claude-md": { type: "boolean" },
    "claude-md-line": { type: "boolean" },
    path: { type: "string" },
    role: { type: "string" },
    help: { type: "boolean" },
  } });
  if (args.length === 1 && values.help) {
    console.log(help);
    return;
  }
  const selected = formats.filter((format) => values[format] !== undefined);
  const [format] = selected;
  const options = tokens.flatMap((token) => token.kind === "option" ? [token.name] : []);
  const destination = format && values[format];
  if (selected.length !== 1 || new Set(options).size !== options.length || values.help ||
      (typeof destination === "string" && !destination.trim()) ||
      (values.path !== undefined && (format !== "native-rules" || !values.path.trim())) ||
      (values.role !== undefined && (!values.path || !values.role.trim()))) throw new Error(usage);

  if (format === "claude-md-line") {
    console.log("Before editing, call the standards pull tool with the target file path and task.");
    return;
  }
  const snapshot = await readLocalSnapshot(stdHome());
  switch (format) {
    case "claude-md":
      process.stdout.write(renderClaudeMd(snapshot));
      break;
    case "dir":
      await writeExport(values.dir!, renderStandards(snapshot));
      break;
    case "native-lean":
      await writeExport(values["native-lean"]!, renderNativeLean(snapshot));
      break;
    case "native-rules":
      await exportNativeRules(snapshot, values["native-rules"]!, values.path, (values.role ?? "main").normalize("NFC"));
      break;
  }
}

async function exportNativeRules(snapshot: Snapshot, destination: string, target: string | undefined, role: string) {
  const context = target === undefined ? undefined : await readRuleContext(snapshot, target);
  const rules = context ? resolveRules(snapshot, { ...context, role }).selected
    : target === undefined ? snapshot.items.filter((item) => item.kind === "rule") : [];
  const emptyReason = context ? context.ungated : "no enrolled project";
  await writeExport(destination, renderNativeRules(rules));
  console.log(JSON.stringify({
    scope: target === undefined ? null : {
      project: context?.project.id ?? null, path: context?.path ?? target, role, stacks: context?.stacks ?? [], emptyReason,
    },
    rules: rules.map(({ id }) => id),
  }));
}
