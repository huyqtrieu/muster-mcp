import { linkedKeys, type AuthoredItem } from "@std/core";
import { lintAuthoredItems, needsVocabulary } from "@std/core/authoring";

export { itemKey, itemKinds, keyFor, parseCatalogQuery, parseItem, versionContent } from "@std/core/authoring";

export async function checkLint(db: D1Database, items: AuthoredItem[]) {
  const approved = needsVocabulary(items) ? await db.prepare(`
    SELECT v.body FROM item i JOIN item_version v ON v.item_key = i.key AND v.version = i.approved_version
    WHERE i.key = 'settings:settings'
  `).first<string>("body") : null;
  // An item that links others is checked against the workspace, drafts included: only the keys it links are read.
  const links = [...new Set(items.flatMap(linkedKeys))];
  const workspace = links.length ? (await db.prepare(`
    SELECT key FROM item WHERE key IN (SELECT value FROM json_each(?))
  `).bind(JSON.stringify(links)).all<{ key: string }>()).results.map(({ key }) => key) : undefined;
  return lintAuthoredItems(items, approved ? JSON.parse(approved) as AuthoredItem : undefined, workspace);
}
