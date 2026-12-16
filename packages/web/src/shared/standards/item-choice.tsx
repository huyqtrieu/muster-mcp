import { useEffect, useId, useState } from "react";
import { itemPath, request, type ItemDetail, type ItemPage } from "../api/authoring.ts";
import { visibleText } from "../text.ts";
import { Badge } from "../ui/primitives.tsx";

/** One item to tick: its ID, its name or summary once known, and whether a version of it is approved. */
export type ChoiceOption = { id: string; name?: string; approved: boolean };
/** The items to choose from, null while they load. */
export type ChoiceOptions = readonly ChoiceOption[] | "failed" | null;

/** What a choice says about itself and about the list it offers. */
export type ItemChoiceCopy = {
  legend: string;
  hint: string;
  loading: string;
  failed: string;
  empty: string;
  /** Said once the most allowed are ticked. */
  full: string;
  /** The badge on a chosen ID the loaded list doesn't offer. */
  unlisted: string;
};

/**
 * Ticks the items of one kind by name, with the ID in mono. An offered item that isn't approved says so; a stored ID the
 * loaded list doesn't offer stays listed and flagged, so a draft written elsewhere still reads true, and one unticked here
 * stays listed to tick again. Ticking adds to the end, so the stored order never changes.
 */
export function ItemChoice({ copy, value, options, max, onChange }: {
  copy: ItemChoiceCopy;
  value: readonly string[] | undefined;
  options: ChoiceOptions;
  max: number;
  onChange: (next: string[] | undefined) => void;
}) {
  const id = useId();
  const [opened] = useState(() => value ?? []);
  const chosen = value ?? [];
  const offered = Array.isArray(options) ? options : [];
  const known = new Set(offered.map((entry) => entry.id));
  const others = [...new Set([...opened, ...chosen])].filter((entry) => !known.has(entry));
  const full = chosen.length >= max;
  const toggle = (item: string, on: boolean) => {
    const next = on ? [...chosen.filter((entry) => entry !== item), item] : chosen.filter((entry) => entry !== item);
    onChange(next.length ? next : undefined);
  };
  const status = options === null ? copy.loading
    : options === "failed" ? copy.failed
    : offered.length === 0 ? copy.empty
    : full ? copy.full : undefined;
  const row = (item: string, name: string | undefined, flag: string | undefined) => <label key={item} className="checkbox">
    <input type="checkbox" checked={chosen.includes(item)} disabled={full && !chosen.includes(item)}
      onChange={(event) => toggle(item, event.target.checked)} />
    <span>
      {name !== undefined && <>{visibleText(name)}{" "}</>}
      <code>{visibleText(item)}</code>
      {flag && <>{" "}<Badge variant="warning">{flag}</Badge></>}
    </span>
  </label>;

  return <fieldset className="item-choices" aria-describedby={`${id}-hint`}>
    <legend>{copy.legend}</legend>
    <small id={`${id}-hint`}>{copy.hint}{status && <> {status}</>}</small>
    {offered.length + others.length > 0 && <div className="item-choices-list">
      {offered.map((entry) => row(entry.id, entry.name, entry.approved ? undefined : "Not approved"))}
      {/* Whether these exist is known only once the list has loaded. */}
      {others.map((entry) => row(entry, undefined, Array.isArray(options) ? copy.unlisted : undefined))}
    </div>}
  </fieldset>;
}

/** The kinds an item links by ID. */
export type LinkedKind = "rule" | "skill" | "template";

const listPages = 40;
const detailConcurrency = 4;

/** Every row of one kind in the workspace, drafts included, read page by page; throws when the list is longer than the cap. */
const readItemRows = async (kind: string, signal?: AbortSignal) => {
  const rows: ItemPage["items"] = [];
  let after: string | null = null;
  for (let pages = 0; pages < listPages; pages++) {
    const params = new URLSearchParams({ kind });
    if (after !== null) params.set("after", after);
    const page: ItemPage = await request<ItemPage>(`/items?${params}`, { signal });
    rows.push(...page.items.filter((row) => row.kind === kind));
    after = page.next;
    if (after === null) return rows;
  }
  throw new Error(`Too many pages of ${kind} items.`);
};

/** Runs `work` over `entries` a few at a time. */
const eachLimited = async <T,>(entries: readonly T[], work: (entry: T) => Promise<void>, signal?: AbortSignal) => {
  let next = 0;
  const worker = async () => {
    while (next < entries.length && !signal?.aborted) await work(entries[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(detailConcurrency, entries.length) }, worker));
};

/**
 * The workspace's items of one kind, drafts included, to link. A Rule is named by its summary from the list; a Skill's or
 * Template's name follows from its approved version (or its draft when none is approved), a few at a time.
 */
export const useWorkspaceItems = (kind: LinkedKind): ChoiceOptions => {
  const [items, setItems] = useState<ChoiceOptions>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    readItemRows(kind, signal).then(async (rows) => {
      if (signal.aborted) return;
      const options = rows.map((row): ChoiceOption => ({
        id: row.id, approved: row.approvedVersion !== null,
        ...(kind === "rule" && row.summary?.trim() ? { name: row.summary } : {}),
      }));
      setItems(options);
      if (kind === "rule") return;
      const names = new Map<string, string>();
      await eachLimited(options, async ({ id }) => {
        try {
          const detail = await request<ItemDetail>(itemPath(`${kind}:${id}`), { signal });
          const item = detail.approved?.item ?? detail.draft?.item;
          if ((item?.kind === "skill" || item?.kind === "template") && item.name.trim()) names.set(id, item.name);
        } catch {
          // A name that doesn't load leaves the ID shown alone.
        }
      }, signal);
      if (!signal.aborted && names.size) setItems(options.map((option) => ({ ...option, name: names.get(option.id) })));
    }, () => { if (!signal.aborted) setItems("failed"); });
    return () => controller.abort();
  }, [kind]);
  return items;
};
