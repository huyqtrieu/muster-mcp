import { isAbsolute, sep } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { composeBrief, renderDelivered, type Snapshot } from "../../../core/src/index.ts";
import { readBriefAssignment } from "../brief-assignment.ts";
import { readBundleStandards } from "../bundle-standards.ts";
import { findRepository } from "../repository.ts";
import { readBundle } from "../workflow-handoff-checks.ts";
import { localPath } from "../workflow-files.ts";
import { workspaceItemText } from "../workflow-stage.ts";

const usage = "Usage: std pull --bundle <dir> (--id <rule:id|kit:id|skill:id|template:id|command:id> | --role <role> (--path <file> | --task <text>))";

/**
 * The full text of one Rule, or a Kit with its files, as REFERENCES.md heads them, a Skill or Template as a bundle
 * stages it for a step, or a Command's prompt; a Skill or Command comes with the Rules and Templates it links.
 */
function itemText(snapshot: Snapshot, requested: string): string {
  const find = (key: string) => snapshot.items.find(({ kind, id }) => kind !== "agent" && `${kind}:${id}` === key);
  // A Brief and REFERENCES.md print keys with their digest, as rule:x@abc123; accept them as printed.
  const at = requested.lastIndexOf("@");
  const key = find(requested) || at < 0 ? requested : requested.slice(0, at);
  const item = find(key);
  if (item?.kind === "rule") return `### ${key}@${item.digest}\n\n${item.body}\n`;
  if (item?.kind === "skill" || item?.kind === "template") return workspaceItemText(item, snapshot.items);
  if (item?.kind === "command") return `${renderDelivered(item, snapshot.items)}\n`;
  if (item?.kind !== "kit") throw new Error(`No rule, kit, skill, template or command ${key} in this bundle's standards.`);
  const sections = [`### ${key}@${item.digest}`, `${item.name}\n${item.description}`,
    ...item.files.map(({ path, body }) => `#### ${path}\n\n${body}`)];
  return `${sections.join("\n\n")}\n`;
}

/**
 * Answers a Brief's pull requests from the standards a bundle pinned: the Brief for a Role and a file with the run's
 * task, the Brief for a Role and another task, or one Rule, Kit, Skill, Template or Command in full. Never contacts a server and
 * writes nothing.
 */
export async function pull(args: string[]): Promise<void> {
  let parsed;
  try {
    parsed = parseArgs({
      args, options: { bundle: { type: "string" }, id: { type: "string" }, role: { type: "string" }, path: { type: "string" },
        task: { type: "string" } },
      tokens: true,
    });
  } catch {
    throw new Error(usage);
  }
  const { values, tokens } = parsed;
  const options = tokens.flatMap((token) => token.kind === "option" ? [token.name] : []);
  const { bundle, id, role, path, task } = values;
  const byId = id?.trim() && role === undefined && path === undefined && task === undefined;
  const byRole = role?.trim() && id === undefined && (path === undefined) !== (task === undefined) && (path ?? task)!.trim();
  if (!bundle?.trim() || new Set(options).size !== options.length || !(byId || byRole)) throw new Error(usage);

  const { data: { format } } = await readBundle(localPath(bundle), z.looseObject({ format: z.unknown() }));
  if (format !== 2) throw new Error("std pull needs a format 2 bundle; prepare or pull it again.");
  const { manifest, snapshot } = await readBundleStandards(localPath(bundle));
  if (id !== undefined) {
    process.stdout.write(itemText(snapshot, id));
    return;
  }
  // A relative --path names a file from the root of the repository the agent works in, wherever in it std pull runs.
  const current = await findRepository(process.cwd(), { directory: true });
  const file = path === undefined || isAbsolute(path) || !current ? path : `${current.root}${sep}${path}`;
  const assignment = await readBriefAssignment(snapshot, role!, path === undefined ? task! : manifest.assignment.task,
    file === undefined ? [] : [file]);
  if (!assignment || assignment.repositoryRoot !== current?.root) {
    throw new Error(`std pull: ${path ?? "."} is not in a repository this bundle's standards enroll.`);
  }
  process.stdout.write(composeBrief(snapshot, assignment).text);
  const roles = new Set([manifest.assignment.role, ...Object.values(manifest.steps ?? {}).map((step) => step.role)]
    .map((known) => known.normalize("NFC")));
  if (!roles.has(assignment.role)) process.stderr.write(`note: role ${role} is not a Role this workflow's steps use.\n`);
}
