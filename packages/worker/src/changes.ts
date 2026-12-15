import type { AuthoredItem } from "@std/core";
import { z } from "zod";
import { activeActor, actorStatement, type Actor } from "./auth.ts";
import { itemKey } from "./authored.ts";
import { countChanges, parseChangeQuery } from "@std/core/authoring";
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
  /** When the Change was approved or rejected; null while it is open. */
  reviewedAt: string | null;
};
type ChangeRow = Summary & { key: string; version: number; beforeVersion: number | null; before: string | null; after: string };
const summaryFields = "c.id, c.title, c.status, c.author, c.reviewer, c.note, c.created_at AS createdAt, c.reviewed_at AS reviewedAt";
const detailFields = `${summaryFields}, ci.item_key AS key, ci.to_version AS version, ci.before_version AS beforeVersion, bv.body AS before, av.body AS after`;
const versionJoins = `
  LEFT JOIN item_version av ON av.item_key = ci.item_key AND av.version = ci.to_version
  LEFT JOIN item_version bv ON bv.item_key = ci.item_key AND bv.version = ci.before_version
`;
export const basisIsCurrent = `NOT EXISTS (
  SELECT 1 FROM change_item basis JOIN item current_item ON current_item.key = basis.item_key
  WHERE basis.change_id = c.id AND current_item.approved_version IS NOT basis.before_version
)`;

export async function listChanges(db: D1Database, actor: Actor, query: URLSearchParams) {
  const { limit, offset, status, mine, paged } = parseChangeQuery(query);
  const author = mine ? actor.email : null;
  // The unpaged list stays newest first. A paged list of every status leads with the open Changes, which need action,
  // and the open list itself is a review queue, so it starts with the oldest.
  const direction = status === "open" ? "ASC" : "DESC";
  const openFirst = paged && !status ? "(c.status = 'open') DESC, " : "";
  const page = db.prepare(`
    SELECT ${summaryFields} FROM change_record c WHERE (?1 IS NULL OR c.status = ?1) AND (?4 IS NULL OR c.author = ?4)
    ORDER BY ${openFirst}c.created_at ${direction}, c.id ${direction} LIMIT ?2 OFFSET ?3
  `).bind(status ?? null, limit ?? -1, offset, author);
  if (!paged) return { changes: ((await page.all<Summary>()).results) };
  const [rows, grouped] = await db.batch<Summary | { status: string; n: number }>([
    page, db.prepare("SELECT status, COUNT(*) AS n FROM change_record WHERE (?1 IS NULL OR author = ?1) GROUP BY status").bind(author),
  ]);
  const changes = (rows?.results ?? []) as Summary[];
  const counts = countChanges((grouped?.results ?? []) as { status: string; n: number }[]);
  return { changes, total: status ? counts[status] : counts.all, counts };
}

export async function getChange(db: D1Database, id: string) {
  const { results } = await db.prepare(`
    SELECT ${detailFields}
    FROM change_record c JOIN change_item ci ON ci.change_id = c.id ${versionJoins}
    WHERE c.id = ? AND av.version IS NOT NULL ORDER BY ci.position
  `).bind(id).all<ChangeRow>();
  const first = results[0];
  if (!first) throw new ApiError(404, "not_found");
  return changeDetail(first, results);
}

function changeDetail({ id, title, status, author, reviewer, note, createdAt, reviewedAt }: Summary, rows: ChangeRow[]) {
  return {
    id, title, status, author, reviewer, note, createdAt, reviewedAt,
    items: rows.map(({ key, version, beforeVersion, before, after }) => ({
      key, version, beforeVersion,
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
const matchingReviews = `
  FROM json_each(?5) r JOIN item i ON i.key = r.value ->> '$.key'
  JOIN change_item ci ON ci.item_key = i.key AND ci.to_version = i.draft_version
  JOIN change_record c ON c.id = ci.change_id
  WHERE c.status = 'open' AND ${basisIsCurrent} AND c.id != ?4
`;
type SubmissionRow = (ChangeRow | { id: null }) & {
  stale: number; foreignDraft: number; alreadyApproved: number; exact: number | null;
};

export async function submitChange(request: Request, db: D1Database, actor: Actor) {
  const parsed = submitBody.safeParse(await readJson(request, 96 * 1024));
  if (!parsed.success) throw new ApiError(422, "invalid_change", "Provide a title and up to 50 draft selections.");
  const { title, items } = parsed.data;
  if (new Set(items.map(({ key }) => key)).size !== items.length) {
    throw new ApiError(422, "duplicate_item", "Select each item only once.");
  }
  const id = crypto.randomUUID();
  const selection = JSON.stringify(items);
  const [created, , checked] = await db.batch<SubmissionRow>([
    actorStatement(db, actor, `
      INSERT INTO change_record (id, title, author, created_at)
      SELECT ?4, ?6, ?2, ?7 WHERE ${activeActor}
        AND NOT EXISTS (
          SELECT 1 FROM json_each(?5) r ${selectionJoin}
          WHERE d.etag IS NOT (r.value ->> '$.etag')
            OR d.author IS NOT ?2 OR i.draft_version IS i.approved_version
        )
        AND NOT EXISTS (SELECT 1 ${matchingReviews})
    `, id, selection, title, new Date().toISOString()),
    db.prepare(`
      INSERT INTO change_item (change_id, item_key, position, before_version, to_version)
      SELECT c.id, i.key, r.key, i.approved_version, i.draft_version
      FROM json_each(?1) r ${selectionJoin} JOIN change_record c ON c.id = ?2
    `).bind(selection, id),
    // Read the authorized winner and its detail before the batch commits. Invalid
    // selections and partial matches don't join any Change detail.
    actorStatement(db, actor, `
      WITH checks AS (
        SELECT MAX(d.etag IS NOT (r.value ->> '$.etag')) AS stale,
          MAX(d.author IS NOT ?2) AS foreignDraft,
          MAX(i.draft_version IS i.approved_version) AS alreadyApproved
        FROM json_each(?5) r ${selectionJoin}
      ), created_change AS (
        SELECT id FROM change_record WHERE id = ?4
      ), best_match AS (
        SELECT c.id, COUNT(*) = json_array_length(?5)
          AND COUNT(*) = (SELECT COUNT(*) FROM change_item whole WHERE whole.change_id = c.id) AS exact
        ${matchingReviews} AND ${activeActor}
          AND NOT EXISTS (SELECT 1 FROM created_change)
          AND EXISTS (SELECT 1 FROM checks WHERE NOT stale AND NOT foreignDraft AND NOT alreadyApproved)
        GROUP BY c.id ORDER BY exact DESC, c.created_at, c.id LIMIT 1
      )
      SELECT checks.*, best_match.exact, ${detailFields}
      FROM checks LEFT JOIN best_match ON true
      LEFT JOIN change_record c ON c.id = COALESCE(
        (SELECT id FROM created_change),
        CASE WHEN best_match.exact THEN best_match.id END
      )
      LEFT JOIN change_item ci ON ci.change_id = c.id ${versionJoins}
      ORDER BY ci.position
    `, id, selection),
  ]);
  const wasCreated = !!created?.meta.changes;
  const rows = checked?.results ?? [];
  const check = rows[0];
  if (!wasCreated) {
    if (check?.stale) throw new ApiError(412, "draft_conflict", "Reload the selected drafts.");
    if (check?.foreignDraft) {
      throw new ApiError(403, "forbidden", "Only the author of a draft can submit it.");
    }
    if (check?.alreadyApproved) {
      throw new ApiError(409, "already_approved", "Select a draft that is not already approved.");
    }
    if (check?.exact === 0) throw new ApiError(409, "draft_already_in_review", "Reload the item to find its open Change.");
  }
  if (!check?.id) throw new ApiError(403, "forbidden");
  const detail = rows.filter((row): row is SubmissionRow & ChangeRow => row.id !== null);
  return { change: changeDetail(check, detail), created: wasCreated };
}

export async function reviewChange(request: Request, db: D1Database, actor: Actor, id: string) {
  if (actor.role === "member") throw new ApiError(403, "forbidden");
  const parsed = reviewBody.safeParse(await readJson(request, 16 * 1024));
  if (!parsed.success) throw new ApiError(422, "invalid_review", "Provide a decision and optional note.");
  const { decision, note } = parsed.data;
  const result = await actorStatement(db, actor, `
    UPDATE change_record AS c SET status = ?5, reviewer = ?2, note = ?6, reviewed_at = ?7
    WHERE c.id = ?4 AND c.status = 'open' AND c.author != ?2 AND ${activeActor}
      AND (?5 = 'rejected' OR ${basisIsCurrent})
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
