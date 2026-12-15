import { useEffect, useRef, useState } from "react";
import { request } from "../api/authoring.ts";
import type { ItemPage, ItemSummary } from "../api/authoring.ts";

/** The most cursor pages read for one list: 40 pages of 50 rows. */
export const maxListPages = 40;
export const maxListRows = 2000;

type Loaded = { first: ItemPage; items: ItemSummary[]; next: string | null; busy: boolean; error?: unknown };

/**
 * Reads every cursor page that follows `first` (up to `maxListPages`), de-duplicating by key, so a list can be paged locally.
 * `pathAfter` builds the request for a cursor; the rows grow as pages arrive and a new `first` starts over.
 */
export const useAllPages = (first: ItemPage | undefined, pathAfter: (after: string) => string) => {
  const [loaded, setLoaded] = useState<Loaded>();
  const [attempt, setAttempt] = useState(0);
  const pathFor = useRef(pathAfter);
  pathFor.current = pathAfter;
  const progress = useRef<{ first: ItemPage; items: ItemSummary[]; next: string | null; pages: number }>(undefined);
  useEffect(() => {
    if (!first) return;
    if (progress.current?.first !== first) progress.current = { first, items: first.items, next: first.next, pages: 1 };
    const state = progress.current;
    const more = () => state.next !== null && state.pages < maxListPages;
    setLoaded({ first, items: state.items, next: state.next, busy: more() });
    if (!more()) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        while (more()) {
          const page = await request<ItemPage>(pathFor.current(state.next!), { signal });
          if (signal.aborted) return;
          state.items = [...new Map([...state.items, ...page.items].map((item) => [item.key, item])).values()];
          state.next = page.next;
          state.pages += 1;
          setLoaded({ first, items: state.items, next: state.next, busy: more() });
        }
      } catch (error) {
        if (!signal.aborted) setLoaded({ first, items: state.items, next: state.next, busy: false, error });
      }
    })();
    return () => controller.abort();
  }, [first, attempt]);
  const current = loaded?.first === first ? loaded : undefined;
  return {
    items: current?.items ?? first?.items,
    busy: first !== undefined && (current === undefined || current.busy),
    error: current?.error,
    /** More rows exist than the cap allows reading. */
    capped: current !== undefined && !current.busy && current.error === undefined && current.next !== null,
    retry: () => setAttempt((count) => count + 1),
  };
};
