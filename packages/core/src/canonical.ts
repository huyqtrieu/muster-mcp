import { normalizeKeyword, normalizeText } from "./normalize.ts";
import { linkFields, type AuthoredItem } from "./schema.ts";

type Kind = AuthoredItem["kind"];
type AuthoredFields = { [K in Kind]: readonly (keyof Extract<AuthoredItem, { kind: K }>)[] };

const fields = {
  rule: ["when", "slot", "level", "tasks", "keywords", "summary", "body"],
  stack: ["detect", "facts", "kits"],
  kit: ["name", "description", "summary", "when", "files"],
  agent: ["instructions", "done", "default_task", "rules", "kits", "brief_cap", "skip", "native", "skills", "templates"],
  project: ["match", "mode", "config", "ungated", "stack_overrides", "log_paths", "git"],
  settings: ["brief_chars", "read_chars", "pull_chars", "compact_chars", "inject_on_read", "tasks"],
  workflow: ["name", "description", "assignment_defaults", "steps", "edges"],
  fixture: ["project", "role", "path", "stacks", "task", "expect", "absent"],
  skill: ["name", "description", "body", "rules", "templates"],
  template: ["name", "description", "body"],
  command: ["name", "description", "argument_hint", "body", "rules", "templates"],
} as const satisfies AuthoredFields;

// steps[].agent.assets stays ordered on purpose: asset order is intentional.
const sets = new Set([
  "when.paths", "when.stacks", "when.projects", "kits", "rules", "tasks", "keywords",
  "match.remotes", "match.roots", "ungated", "native.tools", "native.disallowedTools",
  "config.do_not_touch", "stacks", "expect", "absent", "git.protected_branches",
]);

function encode(value: unknown, kind: Kind, path: readonly string[] = []): string {
  if (typeof value === "string") return JSON.stringify(normalizeText(value));
  if (typeof value === "boolean" || Number.isSafeInteger(value)) return JSON.stringify(value);
  if (Array.isArray(value)) {
    const field = path.join(".");
    const keywords = field === "keywords" || (kind === "settings" && path.length === 2 && path[0] === "tasks");
    // A Skill's or Command's linked Rules are delivered in authored order, unlike an Agent Profile's rule globs.
    const ordered = field === "rules" && (kind === "skill" || kind === "command");
    if (keywords || (sets.has(field) && !ordered)) {
      const normalize = keywords ? normalizeKeyword : normalizeText;
      return JSON.stringify([...new Set((value as string[]).map(normalize))].sort());
    }
    return `[${value.map((member) => encode(member, kind, [...path, "[]"])).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).filter(([, entry]) => entry !== undefined)
      .map(([key, entry]) => [normalizeText(key), entry] as const)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    for (let i = 1; i < entries.length; i++) {
      if (entries[i - 1]![0] === entries[i]![0]) {
        throw new TypeError(`Found a duplicate key after normalization at ${path.join(".")}`);
      }
    }
    // Serialize sorted entries directly: JSON.stringify on an object reorders integer-like keys.
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${encode(entry, kind, [...path, key])}`).join(",")}}`;
  }
  throw new TypeError(`Expected an authored JSON value at ${path.join(".")}`);
}

/** Canonical JSON of the authored fields described in docs/architecture.md. */
export function canonicalize(item: AuthoredItem): string {
  const authored: Record<string, unknown> = { kind: item.kind, id: item.id };
  const links: readonly string[] = Object.hasOwn(linkFields, item.kind) ? linkFields[item.kind as keyof typeof linkFields] : [];
  for (const field of fields[item.kind]) {
    const value = (item as Record<string, unknown>)[field];
    // Empty link lists mean no links, so items without links keep their digests.
    if (links.includes(field) && Array.isArray(value) && value.length === 0) continue;
    authored[field] = value;
  }
  if (item.kind === "kit") authored.files = item.files.map(({ path, sha256 }) => ({ path, sha256 }));
  return encode(authored, item.kind);
}
