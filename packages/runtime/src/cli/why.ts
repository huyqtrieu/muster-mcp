import { parseArgs } from "node:util";
import { resolveRules } from "../../../core/src/index.ts";
import { readLocalSnapshot, stdHome } from "../local-state.ts";
import { readRuleContext } from "../rule-context.ts";

export async function why(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args, options: { role: { type: "string", default: "main" } }, allowPositionals: true,
  });
  if (positionals.length !== 1 || !values.role) throw new Error("Usage: std why <path> [--role <role>]");
  const target = positionals[0]!;
  const snapshot = await readLocalSnapshot(stdHome());
  const context = await readRuleContext(snapshot, target);
  if (!context) {
    console.log(`std | EMPTY | ${JSON.stringify(target)} | no enrolled project`);
    return;
  }
  const { path, project, by, ungated, detection, stacks } = context;
  const role = values.role.normalize("NFC");
  console.log(`std | ${project.id} | ${path} | Role ${role} | stacks ${stacks.join(", ") || "none"} | snapshot ${snapshot.version} (local) | project match ${by}`);
  if (!detection) {
    console.log(`EMPTY | ${ungated}`);
    return;
  }
  const { evidence, override } = detection;
  if (override) console.log(`stack override ${override}: ${stacks.join(", ") || "none"}`);
  for (const { stack, detectorFile, manifest, status } of evidence) {
    console.log(`stack ${stack}: ${manifest ?? detectorFile} — ${status}`);
  }
  const result = resolveRules(snapshot, { project, path, role, stacks });
  for (const { message } of result.problems) console.log(message);
  const entriesById = new Map(result.entries.map((entry) => [entry.rule.id, entry]));
  for (const rule of result.selected) {
    console.log(`selected ${rule.level} ${rule.id} — ${entriesById.get(rule.id)?.reason}`);
  }
  for (const { rule, status, reason } of result.entries) {
    if (status !== "selected") console.log(`${status} ${rule.level} ${rule.id} — ${reason}`);
  }
}
