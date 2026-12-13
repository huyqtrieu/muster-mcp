import { createHash } from "node:crypto";

/** Identifies the approved state: sha256 over `key@version:digest` lines sorted by key. */
export function catalogDigest(rows: { key: string; version: number; digest: string }[]) {
  const lines = rows.map(({ key, version, digest }) => ({ key, line: `${key}@${version}:${digest}` }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map(({ line }) => line);
  return createHash("sha256").update(lines.join("\n"), "utf8").digest("hex");
}
