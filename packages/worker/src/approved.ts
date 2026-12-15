import { catalogDigest } from "@std/core/catalog";
import type { AuthoredItem } from "@std/core";

const pageSize = 50;
type Row = { key: string; version: number; digest: string; body: string };

/** One batch reads the page and the whole approved catalog, so the digest matches the page. */
export async function exportApproved(db: D1Database, after?: string) {
  const [page, all] = await db.batch([
    db.prepare(`
      SELECT i.key, i.approved_version AS version, v.digest, v.body
      FROM item i JOIN item_version v ON v.item_key = i.key AND v.version = i.approved_version
      WHERE i.approved_version IS NOT NULL AND i.key > ?1 ORDER BY i.key LIMIT ?2
    `).bind(after ?? "", pageSize + 1),
    db.prepare(`
      SELECT i.key, i.approved_version AS version, v.digest
      FROM item i JOIN item_version v ON v.item_key = i.key AND v.version = i.approved_version
      WHERE i.approved_version IS NOT NULL
    `),
  ]);
  const rows = (page?.results ?? []) as Row[];
  const items = rows.slice(0, pageSize).map(({ key, version, digest, body }) =>
    ({ key, version, digest, item: JSON.parse(body) as AuthoredItem }));
  return {
    items, next: rows.length > pageSize ? items.at(-1)?.key ?? null : null,
    catalog: await catalogDigest((all?.results ?? []) as Omit<Row, "body">[]),
  };
}
