import { classificationFacets, isClassifiable, type AuthoredItem } from "@std/core";
import { activeActor, actorStatement, type Actor } from "./auth.ts";
import { checkLint, itemCursor, itemKey, itemKinds, keyFor, parseItem, versionContent } from "./authored.ts";
import { ApiError, readJson } from "./http.ts";

const pageSize = 50;
type Summary = {
  key: string;
  kind: AuthoredItem["kind"];
  id: string;
  draftVersion: number | null;
  approvedVersion: number | null;
  etag: string | null;
};
type History = { version: number; digest: string; author: string; createdAt: string };
type VersionRow = History & { etag: string; body: string };
type ItemHistoryRow = Omit<VersionRow, "body"> & Omit<Summary, "etag"> & { body: string | null };

function history({ version, digest, author, createdAt }: History) {
  return { version, digest, author, createdAt };
}

function presentVersion(row: VersionRow) {
  return { ...history(row), item: JSON.parse(row.body) as AuthoredItem };
}

export async function listItems(db: D1Database, query: URLSearchParams) {
  if (classificationFacets.some((facet) => query.has(facet))) {
    throw new ApiError(422, "classification_unavailable", "Classification is available in the Nest preview.");
  }
  const kind = query.get("kind") || null;
  const q = query.get("q")?.trim() || null;
  const after = itemCursor.safeParse(query.get("after") || null);
  if ((kind && !itemKinds.safeParse(kind).success) || (q && q.length > 1024) || !after.success) {
    throw new ApiError(422, "invalid_query");
  }
  const { results } = await db.prepare(`
    SELECT i.key, i.kind, i.id, i.draft_version AS draftVersion, i.approved_version AS approvedVersion, v.etag
    FROM item i LEFT JOIN item_version v ON v.item_key = i.key AND v.version = i.draft_version
    WHERE (?1 IS NULL OR i.kind = ?1) AND (?2 IS NULL OR instr(lower(i.id), lower(?2)) > 0)
      AND (?3 IS NULL OR i.key > ?3)
    ORDER BY i.key LIMIT ?4
  `).bind(kind, q, after.data, pageSize + 1).all<Summary>();
  const items = results.slice(0, pageSize);
  return { items, next: results.length > pageSize ? items.at(-1)!.key : null };
}

export async function getItem(db: D1Database, key: string) {
  const { results } = await db.prepare(`
    SELECT i.key, i.kind, i.id, i.draft_version AS draftVersion, i.approved_version AS approvedVersion,
      v.version, v.digest, v.author, v.created_at AS createdAt, v.etag,
      CASE WHEN v.version IN (i.draft_version, i.approved_version) THEN v.body END AS body
    FROM item i JOIN item_version v ON i.key = v.item_key
    WHERE i.key = ? ORDER BY v.version DESC
  `).bind(key).all<ItemHistoryRow>();
  const first = results[0];
  if (!first) throw new ApiError(404, "not_found");
  const draft = results.find((row) => row.version === first.draftVersion);
  const approved = results.find((row) => row.version === first.approvedVersion);
  return {
    key, kind: first.kind, id: first.id,
    draft: draft?.body ? { ...presentVersion({ ...draft, body: draft.body }), etag: draft.etag } : null,
    approved: approved?.body ? presentVersion({ ...approved, body: approved.body }) : null,
    versions: results.map(history),
  };
}

export async function getItemVersion(db: D1Database, key: string, version: string) {
  if (!/^[1-9]\d*$/u.test(version) || !Number.isSafeInteger(Number(version))) throw new ApiError(404, "not_found");
  const row = await db.prepare(`
    SELECT version, etag, body, digest, author, created_at AS createdAt FROM item_version
    WHERE item_key = ? AND version = ?
  `).bind(key, Number(version)).first<VersionRow>();
  if (!row) throw new ApiError(404, "not_found");
  return presentVersion(row);
}

export async function saveDraft(request: Request, db: D1Database, actor: Actor, key: string) {
  const match = request.headers.get("If-Match");
  if (!match) throw new ApiError(412, "draft_conflict", "Send the current draft ETag, or * to create an item.");
  const item = parseItem(await readJson(request, 768 * 1024));
  if (isClassifiable(item) && item.classification) {
    throw new ApiError(422, "classification_unavailable", "Classification is available in the Nest preview.");
  }
  if (key !== keyFor(item) || !itemKey.safeParse(key).success) {
    throw new ApiError(422, "item_key_mismatch", "The route key must match the item's kind and ID.");
  }
  const warnings = await checkLint(db, [item]);
  const { etag, body, digest } = await versionContent(item);
  const row = await actorStatement(db, actor, `
    INSERT INTO item_version (item_key, version, etag, body, digest, author, created_at)
    SELECT ?4, COALESCE(i.draft_version, 0) + 1, ?6, ?7, ?8, ?2, ?9
    FROM (SELECT ?4 AS key) selected LEFT JOIN item i ON i.key = selected.key
    LEFT JOIN item_version v ON v.item_key = i.key AND v.version = i.draft_version
    WHERE ((?5 = '*' AND i.key IS NULL) OR v.etag = ?5) AND ${activeActor}
    RETURNING version, etag, body, digest, author, created_at AS createdAt
  `, key, match, etag, body, digest, new Date().toISOString()).first<VersionRow>();
  if (!row) throw new ApiError(412, "draft_conflict", "The draft has changed. Reload the item before saving.");
  return { key, draft: { ...presentVersion(row), etag: row.etag }, warnings };
}
