import type { AuthoredItem } from "@std/core";
import { lintAuthoredItems, needsVocabulary } from "@std/core/authoring";

export { itemKey, itemKinds, keyFor, parseCatalogQuery, parseItem, versionContent } from "@std/core/authoring";

export async function checkLint(db: D1Database, items: AuthoredItem[]) {
  const approved = needsVocabulary(items) ? await db.prepare(`
    SELECT v.body FROM item i JOIN item_version v ON v.item_key = i.key AND v.version = i.approved_version
    WHERE i.key = 'settings:settings'
  `).first<string>("body") : null;
  return lintAuthoredItems(items, approved ? JSON.parse(approved) as AuthoredItem : undefined);
}
