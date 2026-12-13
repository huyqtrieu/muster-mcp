import { parseArgs } from "node:util";
import { composeBrief } from "../../../core/src/index.ts";
import { readBriefAssignment } from "../brief-assignment.ts";
import { readLocalSnapshot, stdHome } from "../local-state.ts";

export async function brief(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args, options: { role: { type: "string" }, task: { type: "string" } }, allowPositionals: true,
  });
  if (!values.role?.trim() || values.task === undefined) {
    throw new Error("Usage: std brief --role <role> --task <sentence> [paths...]");
  }
  const snapshot = await readLocalSnapshot(stdHome());
  const assignment = await readBriefAssignment(snapshot, values.role, values.task, positionals);
  if (!assignment) {
    console.log(`std | EMPTY | ${JSON.stringify(positionals[0] ?? ".")} | no enrolled project`);
    return;
  }
  process.stdout.write(composeBrief(snapshot, assignment).text);
}
