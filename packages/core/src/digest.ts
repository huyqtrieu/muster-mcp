import { canonicalize } from "./canonical.ts";
import { sha256Hex } from "./hash.ts";
import type { AuthoredItem } from "./schema.ts";

export async function digest(item: AuthoredItem): Promise<string> {
  const hash = await sha256Hex(new TextEncoder().encode(canonicalize(item)));
  return hash.slice(0, 12);
}
