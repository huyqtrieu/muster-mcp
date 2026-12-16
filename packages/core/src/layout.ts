import { parseDocument } from "yaml";
import type { z } from "zod";
import { sha256Hex } from "./hash.ts";
import { isKitPayloadPath, isRelativePath } from "./path.ts";
import { authoredItemSchema, fixtureSchema, kitDescriptorSchema, type AuthoredItem } from "./schema.ts";

export interface StandardsFile {
  path: string;
  text: string;
}

function parseYaml(path: string, text: string): unknown {
  const doc = parseDocument(text, {
    schema: "core",
    resolveKnownTags: false,
    version: "1.2",
    strict: true,
    uniqueKeys: true,
    stringKeys: true,
    prettyErrors: false,
  });
  const problem = doc.errors[0] ?? doc.warnings[0];
  if (problem) throw new Error(`${path}: ${problem.message}`);
  try {
    return doc.toJS({ maxAliasCount: 0 });
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : "invalid YAML"}`);
  }
}

function mapping(value: unknown, source: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${source}: expected a YAML mapping`);
  }
  return value as Record<string, unknown>;
}

function issueDetails(issues: readonly z.core.$ZodIssue[], parent: readonly PropertyKey[] = []): string[] {
  return issues.flatMap((issue) => {
    const path = [...parent, ...issue.path];
    if (issue.code === "invalid_union" && issue.errors.length) {
      return issue.errors.flatMap((variant) => issueDetails(variant, path));
    }
    return `${path.length ? `${path.map(String).join(".")}: ` : ""}${issue.message}`;
  });
}

function validate<T>(schema: z.ZodType<T>, value: unknown, source: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`${source}: ${issueDetails(result.error.issues).join("; ")}`);
  return result.data;
}

type Identity = { kind: AuthoredItem["kind"]; id?: string };

function identity(path: string): Identity | undefined {
  if (path === "settings.yaml") return { kind: "settings", id: "settings" };
  const patterns = [
    ["rule", /^rules\/(.+)\.yaml$/u],
    ["workflow", /^workflows\/(.+)\.yaml$/u],
    ["stack", /^stacks\/([^/]+)\.yaml$/u],
    ["agent", /^agents\/([^/]+)\.yaml$/u],
    ["project", /^projects\/([^/]+)\.yaml$/u],
    ["kit", /^kits\/([^/]+)\/kit\.yaml$/u],
    ["skill", /^skills\/([^/]+)\/SKILL\.md$/u],
    ["template", /^templates\/([^/]+)\.md$/u],
    ["command", /^commands\/([^/]+)\.md$/u],
  ] as const;
  for (const [kind, pattern] of patterns) {
    const id = pattern.exec(path)?.[1];
    if (id) return { kind, id };
  }
}

/**
 * A Skill, Template or Command file: YAML front matter between "---" lines, a blank line, then the Markdown body. The blank line
 * and one final line break belong to the file, not the body, so export writes the same bytes back.
 */
function parseMarkdown(path: string, text: string): Record<string, unknown> {
  const match = /^---\r?\n((?:.*\r?\n)*?)---(?:\r?\n|$)/u.exec(text);
  if (!match) throw new Error(`${path}: expected YAML front matter between "---" lines, then the body`);
  const fields = mapping(parseYaml(path, match[1]!), path);
  if (Object.hasOwn(fields, "body")) throw new Error(`${path}: write the body after the front matter, not as a body field`);
  return { ...fields, body: text.slice(match[0].length).replace(/^\r?\n/u, "").replace(/\r?\n$/u, "") };
}

function withIdentity(value: unknown, expected: Identity, source: string): Record<string, unknown> {
  const fields = mapping(value, source);
  if (Object.hasOwn(fields, "kind") && fields.kind !== expected.kind) {
    throw new Error(`${source}: kind must be "${expected.kind}"`);
  }
  if (expected.id !== undefined && Object.hasOwn(fields, "id")
      && (typeof fields.id !== "string" || fields.id.normalize("NFC") !== expected.id)) {
    throw new Error(`${source}: id must match ${JSON.stringify(expected.id)} from the path`);
  }
  return { ...fields, ...expected };
}

function indexFiles(files: readonly StandardsFile[]): Map<string, string> {
  const sources = new Map<string, string>();
  for (const file of files) {
    const path = file.path.normalize("NFC");
    if (!isRelativePath(path)) throw new Error(`${JSON.stringify(file.path)}: unsafe relative path`);
    if (sources.has(path)) throw new Error(`${path}: duplicate input path`);
    sources.set(path, file.text);
  }
  for (const path of sources.keys()) {
    for (let slash = path.indexOf("/"); slash !== -1; slash = path.indexOf("/", slash + 1)) {
      const directory = path.slice(0, slash);
      if (sources.has(directory)) throw new Error(`${directory}: cannot be both a file and a directory`);
    }
  }
  return sources;
}

/**
 * Load the standards layout in docs/architecture.md using slash-separated paths.
 * `settings.yaml` is required; `fixtures.yaml` may be omitted.
 * YAML uses Core tags only. Aliases are intentionally unsupported in authored fixtures and imports.
 */
export async function loadStandards(files: readonly StandardsFile[]): Promise<AuthoredItem[]> {
  const sources = indexFiles(files);
  const ordered = [...sources.keys()].sort();
  const unclaimed = new Set(ordered.filter(isKitPayloadPath));
  const items: AuthoredItem[] = [];
  const fixtureIds = new Set<string>();
  for (const path of ordered) {
    if (isKitPayloadPath(path)) continue;
    if (path === "fixtures.yaml") {
      const list = parseYaml(path, sources.get(path)!);
      if (!Array.isArray(list)) throw new Error(`${path}: expected a YAML sequence`);
      for (const [i, entry] of list.entries()) {
        const source = `${path}[${i}]`;
        const fixture = validate(fixtureSchema, withIdentity(entry, { kind: "fixture" }, source), source);
        const id = fixture.id.normalize("NFC");
        if (fixtureIds.has(id)) throw new Error(`${source}: duplicate Fixture id ${JSON.stringify(id)}`);
        fixtureIds.add(id);
        items.push({ ...fixture, id });
      }
      continue;
    }
    const item = identity(path);
    if (!item) throw new Error(`${path}: unknown standards file`);
    const text = sources.get(path)!;
    const markdown = item.kind === "skill" || item.kind === "template" || item.kind === "command";
    const value = withIdentity(markdown ? parseMarkdown(path, text) : parseYaml(path, text), item, path);
    if (item.kind !== "kit") {
      items.push(validate(authoredItemSchema, value, path));
      continue;
    }
    const kit = validate(kitDescriptorSchema, value, path);
    const kitFiles = [];
    const declared = new Set<string>();
    for (const [i, file] of kit.files.entries()) {
      const relative = file.path.normalize("NFC");
      const field = `${path}: files.${i}.path`;
      if (!isRelativePath(relative)) throw new Error(`${field}: unsafe relative path ${JSON.stringify(file.path)}`);
      if (declared.has(relative)) throw new Error(`${field}: duplicate Kit file path ${JSON.stringify(relative)}`);
      declared.add(relative);
      const source = `kits/${kit.id}/files/${relative}`;
      const body = sources.get(source);
      if (body === undefined) throw new Error(`${path}: missing Kit file ${source}`);
      const bytes = new TextEncoder().encode(body);
      kitFiles.push({ path: relative, bytes: bytes.length, sha256: await sha256Hex(bytes), body });
      unclaimed.delete(source);
    }
    items.push({ ...kit, files: kitFiles });
  }
  const extra = unclaimed.values().next().value;
  if (extra !== undefined) {
    const descriptor = `kits/${extra.split("/")[1]}/kit.yaml`;
    throw new Error(sources.has(descriptor)
      ? `${extra}: not listed in ${descriptor}`
      : `${extra}: missing Kit descriptor ${descriptor}`);
  }
  if (!sources.has("settings.yaml")) throw new Error("settings.yaml: required Settings item is missing");
  return items;
}
