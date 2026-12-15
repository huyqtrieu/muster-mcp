import { useCallback, useEffect, useState } from "react";
import { compileStandards } from "@std/core";
import type { AuthoredItem, Snapshot } from "@std/core";
import { ApiError, itemPath, request } from "../api/authoring.ts";
import type { ApprovedPage, ItemDetail } from "../api/authoring.ts";

export type SnapshotDiagnostic = { severity: string; message: string; kind?: string; id?: string };
export type LoadedSnapshot = { snapshot?: Snapshot; diagnostics: SnapshotDiagnostic[] };

const maxRestarts = 3;
const itemKey = (item: AuthoredItem) => `${item.kind}:${item.id}`;

/** One pass over every page; null when approvals landed between two pages, so the pages don't describe one catalog. */
const readPages = async (signal?: AbortSignal) => {
  const items: ApprovedPage["items"] = [];
  let catalog: string | undefined;
  let after: string | null = null;
  do {
    const query: string = after === null ? "" : `?after=${encodeURIComponent(after)}`;
    const page: ApprovedPage = await request<ApprovedPage>(`/standards/approved${query}`, { signal });
    if (catalog !== undefined && page.catalog !== catalog) return null;
    catalog = page.catalog;
    items.push(...page.items);
    after = page.next;
  } while (after !== null);
  return items;
};

/**
 * Compiles every approved standard in the browser, as `std build` would, so the console can show what `std` would select.
 * The server pages its answer and each page carries a catalog token; when the token changes between pages the read starts
 * over. An `overlay` replaces (or adds) the item with its key, to preview a draft that isn't approved.
 */
export const loadApprovedSnapshot = async ({ signal, overlay }: { signal?: AbortSignal; overlay?: AuthoredItem } = {}): Promise<LoadedSnapshot> => {
  for (let attempt = 0; attempt <= maxRestarts; attempt++) {
    const pages = await readPages(signal);
    if (pages === null) continue;
    const byKey = new Map(pages.map(({ key, item }) => [key, item] as const));
    if (overlay) byKey.set(itemKey(overlay), overlay);
    // Workflows never affect rule selection, and the snapshot doesn't carry them.
    const items = [...byKey.values()].filter((item) => item.kind !== "workflow");
    const { snapshot, diagnostics } = await compileStandards(items, { version: 1 });
    return { snapshot, diagnostics: diagnostics.map(({ severity, message, kind, id }) => ({ severity, message, kind, id })) };
  }
  throw new Error("The approved standards changed while loading.");
};

export type ApprovedSnapshotState =
  | { loading: true }
  | { error: unknown; retry: () => void }
  | { data: LoadedSnapshot & { overlay?: { key: string; version: number }; overlayMissing?: string } };

/** The approved snapshot; with `overlayKey`, that item's latest saved draft stands in for it when the draft is newer. */
export const useApprovedSnapshot = (overlayKey?: string): ApprovedSnapshotState => {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ overlayKey?: string; revision: number; state: Exclude<ApprovedSnapshotState, { loading: true }> }>();
  const retry = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    const finish = (state: Exclude<ApprovedSnapshotState, { loading: true }>) => {
      if (!controller.signal.aborted) setResult({ overlayKey, revision, state });
    };
    void (async () => {
      let overlay: AuthoredItem | undefined;
      let used: { key: string; version: number } | undefined;
      let missing: string | undefined;
      if (overlayKey) {
        try {
          const detail = await request<ItemDetail>(itemPath(overlayKey), { signal: controller.signal });
          if (detail.draft && detail.draft.version > (detail.approved?.version ?? 0)) {
            overlay = detail.draft.item;
            used = { key: overlayKey, version: detail.draft.version };
          }
        } catch (error) {
          // An unknown key shouldn't block the approved preview; every other failure still does.
          if (!(error instanceof ApiError && error.status === 404)) throw error;
          missing = overlayKey;
        }
      }
      const loaded = await loadApprovedSnapshot({ signal: controller.signal, overlay });
      finish({ data: { ...loaded, ...(used ? { overlay: used } : {}), ...(missing ? { overlayMissing: missing } : {}) } });
    })().catch((error: unknown) => finish({ error, retry }));
    return () => controller.abort();
  }, [overlayKey, revision, retry]);
  return result && result.overlayKey === overlayKey && result.revision === revision ? result.state : { loading: true };
};
