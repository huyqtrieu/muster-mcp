import { classificationFacets, isClassifiable, type AuthoredItem } from "@std/core";
import { usedByFrom, usedByQuery, type LinkingVersionRow } from "@std/core/authoring";
import { decodeCatalogSummary, readCatalogPage } from "@std/core/catalog";
import { activeActor, actorStatement, type Actor } from "./auth.ts";
import { checkLint, itemKey, keyFor, parseCatalogQuery, parseItem, versionContent } from "./authored.ts";
import { basisIsCurrent } from "./changes.ts";
import { ApiError, readJson } from "./http.ts";

type Summary = {
  key: string;
  kind: AuthoredItem["kind"];
  id: string;
  draftVersion: number | null;
  approvedVersion: number | null;
  etag: string | null;
  draftAuthor: string | null;
  inReview: number | boolean;
};
type CatalogRow = Summary & { summaryJson: string | null };
type History = { version: number; digest: string; author: string; createdAt: string };
type VersionRow = History & { etag: string; body: string };
type ItemHistoryRow = Omit<VersionRow, "body"> & Omit<Summary, "etag"> & { body: string | null; changeId: string | null };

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
  const { kind, q, after } = parseCatalogQuery(query);
  return readCatalogPage({ q, after }, async (cursor, limit) => {
    const conditions = [
      ...(kind === null ? [] : ["i.kind = ?"]),
      ...(cursor === null ? [] : ["i.key > ?"]),
    ];
    const { results } = await db.prepare(`
      SELECT i.key, i.kind, i.id, i.draft_version AS draftVersion, i.approved_version AS approvedVersion, v.etag, v.author AS draftAuthor,
        EXISTS (
          SELECT 1 FROM change_item ci JOIN change_record c ON c.id = ci.change_id
          WHERE ci.item_key = i.key AND ci.to_version = i.draft_version AND c.status = 'open' AND ${basisIsCurrent}
        ) AS inReview,
        CASE WHEN i.kind = 'rule' THEN v.body -> '$.summary' END AS summaryJson
      FROM item i LEFT JOIN item_version v ON v.item_key = i.key AND v.version = i.draft_version
      ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""}
      ORDER BY i.key LIMIT ?
    `).bind(...[kind, cursor].filter((value) => value !== null), limit).all<CatalogRow>();
    return results.map(({ summaryJson, inReview, ...row }) => ({
      ...row, inReview: Boolean(inReview), summary: decodeCatalogSummary({ kind: row.kind, summaryJson }),
    }));
  });
}

export async function getItem(db: D1Database, key: string) {
  const { results } = await db.prepare(`
    SELECT i.key, i.kind, i.id, i.draft_version AS draftVersion, i.approved_version AS approvedVersion,
      v.version, v.digest, v.author, v.created_at AS createdAt, v.etag,
      CASE WHEN v.version IN (i.draft_version, i.approved_version) THEN v.body END AS body,
      CASE WHEN v.version = i.draft_version THEN (
        SELECT c.id FROM change_item ci JOIN change_record c ON c.id = ci.change_id
        WHERE ci.item_key = i.key AND ci.to_version = i.draft_version AND c.status = 'open' AND ${basisIsCurrent}
        ORDER BY c.created_at, c.id LIMIT 1
      ) END AS changeId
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
    review: draft?.changeId ? { changeId: draft.changeId, version: draft.version } : null,
    versions: results.map(history),
  };
}

/** The Skills, Commands and Agent Profiles whose approved version or pending draft links the item. */
export async function getUsedBy(db: D1Database, key: string) {
  if (!await db.prepare("SELECT 1 FROM item WHERE key = ?").bind(key).first()) throw new ApiError(404, "not_found");
  const query = usedByQuery(key);
  if (!query) return { key, usedBy: [] };
  // Only current versions that contain the ID's JSON text are read; usedByFrom keeps the ones that link it.
  const { results } = await db.prepare(`
    SELECT i.key, i.kind, i.id, i.draft_version AS draftVersion, i.approved_version AS approvedVersion, v.version, v.body
    FROM item i JOIN item_version v ON v.item_key = i.key AND v.version IN (i.draft_version, i.approved_version)
    WHERE i.kind IN (SELECT value FROM json_each(?)) AND instr(v.body, ?) > 0
  `).bind(JSON.stringify(query.kinds), query.needle).all<LinkingVersionRow>();
  return { key, usedBy: usedByFrom(key, results) };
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
