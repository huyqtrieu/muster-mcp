import { useEffect, useState } from "react";
import { itemPath, request, type ItemDetail, type ItemPage } from "../../shared/api/authoring.ts";
import { ItemChoice as SharedItemChoice } from "../../shared/standards/item-choice.tsx";

/** The workspace kinds an agent step names by ID. */
export type StepItemKind = "skill" | "template";
/** Approved items of one kind, with the name of each approved version once it has loaded; null while loading. */
export type ApprovedItems = { id: string; name?: string }[] | "failed" | null;

/** The most of each kind one step can use, as the workflow schema allows. */
export const maxStepItems = 5;
const detailConcurrency = 4;

const copy: Record<StepItemKind, { legend: string; hint: string }> = {
  skill: { legend: "Skills", hint: "Teaches the agent how to do the work." },
  template: { legend: "Templates", hint: "The format of what the agent writes." },
};

/** The approved IDs to check a workflow's references against, or null while they are unknown, so the check is skipped. */
export const approvedIds = (items: ApprovedItems): ReadonlySet<string> | null =>
  Array.isArray(items) ? new Set(items.map(({ id }) => id)) : null;

/**
 * The team's approved items of one kind, every page of them. The IDs arrive first, so validation can use them; each
 * name follows from its approved version, a few at a time, and one that doesn't load leaves its ID shown alone.
 * They load again whenever `revision` changes (Re-validate), and come with the revision they were loaded for (null
 * before the first load ends), so a caller can tell when a reload has finished. Earlier items stay until then.
 */
export const useApprovedItemsCheck = (kind: StepItemKind, revision: number): { items: ApprovedItems; revision: number | null } => {
  const [state, setState] = useState<{ items: ApprovedItems; revision: number | null }>({ items: null, revision: null });
  useEffect(() => {
    const setItems = (items: ApprovedItems) => setState({ items, revision });
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      const ids: string[] = [];
      let after: string | null = null;
      // A bounded walk, so a server that keeps returning a cursor can't hold the drawer forever.
      for (let pages = 0; pages < 50; pages++) {
        const params = new URLSearchParams({ kind });
        if (after !== null) params.set("after", after);
        const page: ItemPage = await request<ItemPage>(`/items?${params}`, { signal });
        ids.push(...page.items.filter((entry) => entry.approvedVersion !== null).map((entry) => entry.id));
        after = page.next;
        if (after === null) return ids;
      }
      // Still a cursor after the last page: the list is partial, so it is unknown rather than wrong.
      throw new Error(`Too many pages of ${kind} items.`);
    };
    const name = async (id: string) => {
      try {
        const item = (await request<ItemDetail>(itemPath(`${kind}:${id}`), { signal })).approved?.item;
        return item?.kind === kind ? item.name : undefined;
      } catch {
        return undefined;
      }
    };
    load().then(async (ids) => {
      if (signal.aborted) return;
      setItems(ids.map((id) => ({ id })));
      const names = new Map<string, string>();
      let next = 0;
      const work = async () => {
        while (next < ids.length && !signal.aborted) {
          const id = ids[next++]!;
          const found = await name(id);
          if (found !== undefined) names.set(id, found);
        }
      };
      await Promise.all(Array.from({ length: Math.min(detailConcurrency, ids.length) }, work));
      if (!signal.aborted && names.size) setItems(ids.map((id) => ({ id, name: names.get(id) })));
    }, () => { if (!signal.aborted) setItems("failed"); });
    return () => controller.abort();
  }, [kind, revision]);
  return state;
};

/** Ticks the approved items of one kind a step uses; a stored ID that isn't approved stays listed and flagged. */
export function ItemChoice({ kind, value, approved, onChange }: {
  kind: StepItemKind;
  value: readonly string[] | undefined;
  approved: ApprovedItems;
  onChange: (next: string[] | undefined) => void;
}) {
  const { legend, hint } = copy[kind];
  const options = Array.isArray(approved) ? approved.map((entry) => ({ ...entry, approved: true })) : approved;
  return <SharedItemChoice value={value} options={options} max={maxStepItems} onChange={onChange} copy={{
    legend, hint,
    loading: `Loading approved ${legend}…`,
    failed: `Approved ${legend} couldn’t load, so only the current choices are listed.`,
    empty: `No approved ${legend} yet.`,
    full: `A step uses at most ${maxStepItems} ${legend}.`,
    unlisted: "Not approved",
  }} />;
}
