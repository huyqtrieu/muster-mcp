import type { AuthoredItem } from "@std/core";
import { z } from "zod";
import { activeActor, actorStatement, type Actor } from "./auth.ts";
import { itemKey } from "./authored.ts";
import { ApiError, readJson } from "./http.ts";

const changeTitle = z.string().trim().min(1).max(200);
const maxChangeItems = 50;
const submitBody = z.strictObject({
  title: changeTitle,
  items: z.array(z.strictObject({ key: itemKey, etag: z.string().min(1).max(128) })).min(1).max(maxChangeItems),
});
const reviewBody = z.strictObject({ decision: z.enum(["approve", "reject"]), note: z.string().max(2000).optional() });

type Summary = {
  id: string;
  title: string;
  status: "open" | "approved" | "rejected";
  author: string;
  reviewer: string | null;
  note: string | null;
  createdAt: string;
};
type ChangeRow = Summary & { key: string; version: number; before: string | null; after: string };
const summaryFields = "c.id, c.title, c.status, c.author, c.reviewer, c.note, c.created_at AS createdAt";

export async function listChanges(db: D1Database) {
  const { results } = await db.prepare(`
    SELECT ${summaryFields} FROM change_record c ORDER BY c.created_at DESC, c.id DESC
  `).all<Summary>();
  return { changes: results };
}

export async function getChange(db: D1Database, id: string) {
  const { results } = await db.prepare(`
    SELECT ${summaryFields}, ci.item_key AS key, ci.to_version AS version, bv.body AS before, av.body AS after
    FROM change_record c JOIN change_item ci ON ci.change_id = c.id
    JOIN item_version av ON av.item_key = ci.item_key AND av.version = ci.to_version
    LEFT JOIN item_version bv ON bv.item_key = ci.item_key AND bv.version = ci.before_version
    WHERE c.id = ? ORDER BY ci.position
  `).bind(id).all<ChangeRow>();
  const first = results[0];
  if (!first) throw new ApiError(404, "not_found");
  const { key: _key, version: _version, before: _before, after: _after, ...summary } = first;
  return {
    ...summary,
    items: results.map(({ key, version, before, after }) => ({
      key, version,
      before: before === null ? null : JSON.parse(before) as AuthoredItem,
      after: JSON.parse(after) as AuthoredItem,
    })),
  };
}

// Each use is inside the same D1 batch, against the same selection and item pointers.
const selectionJoin = `
  LEFT JOIN item i ON i.key = r.value ->> '$.key'
  LEFT JOIN item_version d ON d.item_key = i.key AND d.version = i.draft_version
`;
type SelectionStatus = { stale: number; foreignDraft: number; alreadyApproved: number };

export async function submitChange(request: Request, db: D1Database, actor: Actor) {
  const parsed = submitBody.safeParse(await readJson(request, 96 * 1024));
  if (!parsed.success) throw new ApiError(422, "invalid_change", "Provide a title and up to 50 draft selections.");
  const { title, items } = parsed.data;
  if (new Set(items.map(({ key }) => key)).size !== items.length) {
    throw new ApiError(422, "duplicate_item", "Select each item only once.");
  }
  const id = crypto.randomUUID();
  const selection = JSON.stringify(items);
  const [created, , checked] = await db.batch<SelectionStatus>([
    actorStatement(db, actor, `
      INSERT INTO change_record (id, title, author, created_at)
      SELECT ?4, ?5, ?2, ?6 WHERE ${activeActor}
        AND NOT EXISTS (
          SELECT 1 FROM json_each(?7) r ${selectionJoin}
          WHERE d.etag IS NOT (r.value ->> '$.etag')
            OR d.author IS NOT ?2 OR i.draft_version IS i.approved_version
        )
    `, id, title, new Date().toISOString(), selection),
    db.prepare(`
      INSERT INTO change_item (change_id, item_key, position, before_version, to_version)
      SELECT c.id, i.key, r.key, i.approved_version, i.draft_version
      FROM json_each(?1) r ${selectionJoin} JOIN change_record c ON c.id = ?2
    `).bind(selection, id),
    db.prepare(`
      SELECT
        d.etag IS NOT (r.value ->> '$.etag') AS stale,
        d.author IS NOT ?1 AS foreignDraft,
        i.draft_version IS i.approved_version AS alreadyApproved
      FROM json_each(?2) r ${selectionJoin}
      WHERE NOT EXISTS (SELECT 1 FROM change_record WHERE id = ?3)
    `).bind(actor.email, selection, id),
  ]);
  if (!created?.meta.changes) {
    const checks = checked?.results ?? [];
    if (checks.some(({ stale }) => stale)) throw new ApiError(412, "draft_conflict", "Reload the selected drafts.");
    if (checks.some(({ foreignDraft }) => foreignDraft)) {
      throw new ApiError(403, "forbidden", "Only the author of a draft can submit it.");
    }
    if (checks.some(({ alreadyApproved }) => alreadyApproved)) {
      throw new ApiError(409, "already_approved", "Select a draft that is not already approved.");
    }
    throw new ApiError(403, "forbidden");
  }
  return getChange(db, id);
}

export async function reviewChange(request: Request, db: D1Database, actor: Actor, id: string) {
  if (actor.role === "member") throw new ApiError(403, "forbidden");
  const parsed = reviewBody.safeParse(await readJson(request, 16 * 1024));
  if (!parsed.success) throw new ApiError(422, "invalid_review", "Provide a decision and optional note.");
  const { decision, note } = parsed.data;
  const result = await actorStatement(db, actor, `
    UPDATE change_record AS c SET status = ?5, reviewer = ?2, note = ?6, reviewed_at = ?7
    WHERE c.id = ?4 AND c.status = 'open' AND c.author != ?2 AND ${activeActor}
      AND (?5 = 'rejected' OR NOT EXISTS (
        SELECT 1 FROM change_item ci JOIN item i ON i.key = ci.item_key
        WHERE ci.change_id = c.id AND i.approved_version IS NOT ci.before_version
      ))
    RETURNING id
  `, id, decision === "approve" ? "approved" : "rejected", note ?? null, new Date().toISOString()).first();
  if (!result) {
    const change = await db.prepare("SELECT author, status FROM change_record WHERE id = ?")
      .bind(id).first<Pick<Summary, "author" | "status">>();
    if (!change) throw new ApiError(404, "not_found");
    if (change.author === actor.email) throw new ApiError(403, "forbidden", "The author cannot review their own Change.");
    if (change.status !== "open") throw new ApiError(409, "change_closed", "This Change has already been reviewed.");
    // Permission may also have changed while reading the request body.
    const allowed = await actorStatement(db, actor, `SELECT ${activeActor} AS allowed`).first<number>("allowed");
    if (allowed !== 1) throw new ApiError(403, "forbidden");
    throw new ApiError(409, "stale_basis", "An approved item changed. Submit a new Change from the current basis.");
  }
  return getChange(db, id);
}
