import { sha256Hex } from "./hash.ts";
type SummarySource = { kind: string; summary?: unknown };
type CatalogRow = { key: string; kind: string; id: string; summary: string | null };

function catalogRuleSummary({ kind, summary }: SummarySource): string | null {
  return kind === "rule" && typeof summary === "string" ? summary : null;
}

export function catalogSummaryText(item: SummarySource) {
  return catalogRuleSummary(item)?.trim() || null;
}

// SQL adapters select just the Summary's JSON token, not the immutable version body.
export function decodeCatalogSummary({ kind, summaryJson }: { kind: string; summaryJson: string | null }) {
  return catalogRuleSummary({ kind, summary: summaryJson === null ? null : JSON.parse(summaryJson) });
}

const pageSize = 50;
const searchChunkSize = 100;

// readRows applies Kind and supported facets and returns keys in ascending DB order,
// strictly after the cursor, up to the given limit.
export async function readCatalogPage<T extends CatalogRow>(
  { q, after }: { q: string | null; after: string | null },
  readRows: (cursor: string | null, limit: number) => Promise<readonly T[]>,
) {
  if (q === null) {
    const rows = await readRows(after, pageSize + 1);
    const items = rows.slice(0, pageSize);
    return { items, next: rows.length > pageSize ? items.at(-1)!.key : null };
  }

  // Literal substring matching with Unicode simple case folding, independent of DB collation.
  const needle = new RegExp(q.normalize("NFC").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu");
  const matches = (text: string) => needle.test(text.normalize("NFC"));
  const items: T[] = [];
  let cursor = after;
  for (;;) {
    const rows = await readRows(cursor, searchChunkSize);
    for (const row of rows) {
      if (!matches(row.id)) {
        const summary = catalogSummaryText(row);
        if (summary === null || !matches(summary)) continue;
      }
      // The public cursor is the last returned match, not the last key scanned.
      if (items.length === pageSize) return { items, next: items.at(-1)!.key };
      items.push(row);
    }
    if (rows.length < searchChunkSize) return { items, next: null };
    cursor = rows.at(-1)!.key;
  }
}

/** Identifies the approved state: sha256 over `key@version:digest` lines sorted by key. */
export function catalogDigest(rows: { key: string; version: number; digest: string }[]): Promise<string> {
  const lines = rows.map(({ key, version, digest }) => ({ key, line: `${key}@${version}:${digest}` }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map(({ line }) => line);
  return sha256Hex(new TextEncoder().encode(lines.join("\n")));
}
