import { z } from "zod";
import { digest } from "./digest.ts";
import { sha256Hex } from "./hash.ts";
import { lintStandards, type LintDiagnostic } from "./lint.ts";
import { authoredItemSchema, type AuthoredItem } from "./schema.ts";

type ProblemStatus = 400 | 401 | 403 | 404 | 409 | 412 | 413 | 415 | 422;

export class ApiError extends Error {
  readonly status: ProblemStatus;
  readonly code: string;
  readonly detail: string | undefined;
  readonly diagnostics: LintDiagnostic[] | undefined;

  constructor(status: ProblemStatus, code: string, detail?: string, diagnostics?: LintDiagnostic[]) {
    super(code);
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.diagnostics = diagnostics;
  }
}

export const itemKinds = z.enum(["rule", "stack", "kit", "agent", "project", "settings", "fixture", "workflow", "skill", "template"]);
export const keyFor = ({ kind, id }: Pick<AuthoredItem, "kind" | "id">) => `${kind}:${id}`;
export const itemKeyShape = z.string().max(1024)
  .regex(new RegExp(`^(?:${itemKinds.options.join("|")}):[^:\\u0000]+$`, "u"));
export const itemKey = itemKeyShape.transform((value) => value.normalize("NFC"));
export const itemCursor = itemKey.nullable();

export function parseCatalogQuery(query: URLSearchParams) {
  const kind = query.get("kind") || null;
  const q = query.get("q")?.trim() || null;
  const after = itemCursor.safeParse(query.get("after") || null);
  if ((kind && !itemKinds.safeParse(kind).success) || (q && (q.length > 1024 || q.includes("\0"))) || !after.success) {
    throw new ApiError(422, "invalid_query");
  }
  return { kind, q, after: after.data };
}

export const changeStatuses = ["open", "approved", "rejected"] as const;
export type ChangeCounts = { all: number; open: number; approved: number; rejected: number };

/**
 * The optional paging of `GET /api/changes`: `limit` (1-100), `offset` (>= 0) and a `status` filter. Without any of them the
 * list is every Change, and the response has no totals.
 */
export function parseChangeQuery(query: URLSearchParams) {
  const integer = (name: string, min: number, max: number) => {
    const raw = query.get(name);
    if (raw === null) return undefined;
    const value = /^\d{1,9}$/u.test(raw) ? Number(raw) : NaN;
    if (!(value >= min && value <= max)) throw new ApiError(422, "invalid_query");
    return value;
  };
  const limit = integer("limit", 1, 100);
  const offset = integer("offset", 0, 1_000_000_000);
  const raw = query.get("status");
  const status = raw === null || raw === "" ? undefined : changeStatuses.find((known) => known === raw);
  if (raw && !status) throw new ApiError(422, "invalid_query");
  if (offset !== undefined && limit === undefined) throw new ApiError(422, "invalid_query");
  // `author=me` limits the list, and its counts, to the caller's own Changes; no other author is accepted.
  const author = query.get("author");
  if (author !== null && author !== "" && author !== "me") throw new ApiError(422, "invalid_query");
  return { limit, offset: offset ?? 0, status, mine: author === "me", paged: limit !== undefined || status !== undefined };
}

export function countChanges(rows: readonly { status: string; n: number | string }[]): ChangeCounts {
  const counts: ChangeCounts = { all: 0, open: 0, approved: 0, rejected: 0 };
  for (const { status, n } of rows) {
    if (status === "open" || status === "approved" || status === "rejected") counts[status] = Number(n);
  }
  counts.all = counts.open + counts.approved + counts.rejected;
  return counts;
}

export function parseItem(raw: unknown) {
  const parsed = authoredItemSchema.safeParse(raw);
  if (parsed.success) {
    const item = parsed.data;
    return item.kind === "settings" ? item : { ...item, id: item.id.normalize("NFC") };
  }
  const identity = z.object({ kind: itemKinds, id: z.string().max(1024) }).safeParse(raw);
  const diagnostics = identity.success ? parsed.error.issues.slice(0, 50).map(({ path }): LintDiagnostic => ({
    severity: "error", code: "invalid_schema", ...identity.data,
    field: path.map(String).join("."), message: "Does not match the authored item schema.",
  })) : undefined;
  throw new ApiError(422, "invalid_item", "Expected an authored item matching the shared schema.", diagnostics);
}

export function needsVocabulary(items: AuthoredItem[]) {
  return items.some((item) => (item.kind === "rule" && item.tasks?.length)
    || (item.kind === "agent" && item.default_task !== undefined)) && !items.some(({ kind }) => kind === "settings");
}

export function lintAuthoredItems(items: AuthoredItem[], approved?: AuthoredItem) {
  const diagnostics = approved
    ? lintStandards([...items, approved]).filter(({ kind }) => kind !== "settings")
    : lintStandards(items);
  const errors = diagnostics.filter(({ severity }) => severity === "error");
  if (errors.length) throw new ApiError(422, "invalid_item", "Resolve the lint errors before saving.", errors.slice(0, 50));
  return diagnostics.slice(0, 50);
}

export async function versionContent(item: AuthoredItem) {
  if (item.kind === "kit") {
    const seen = new Set<string>();
    for (const [index, file] of item.files.entries()) {
      const path = file.path.normalize("NFC");
      const invalid = (code: string, field: string, message: string): never => {
        throw new ApiError(422, "invalid_item", "Kit file metadata must describe the exact saved content.", [{
          severity: "error", code, kind: item.kind, id: item.id, field: `files.${index}.${field}`, message,
        }]);
      };
      if (seen.has(path)) invalid("kit_path_duplicate", "path", "Use each Kit file path only once.");
      seen.add(path);
      if (/[\uD800-\uDFFF]/u.test(file.body)) invalid("kit_utf8", "body", "Use well-formed Unicode text.");
      const bytes = new TextEncoder().encode(file.body);
      if (bytes.length !== file.bytes) invalid("kit_bytes", "bytes", "The UTF-8 byte count does not match.");
      if (await sha256Hex(bytes) !== file.sha256) invalid("kit_sha256", "sha256", "The UTF-8 SHA-256 does not match.");
    }
  }
  return { etag: `"${crypto.randomUUID()}"`, body: JSON.stringify(item), digest: await digest(item) };
}
