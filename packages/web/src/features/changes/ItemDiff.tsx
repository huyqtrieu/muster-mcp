import { useId } from "react";
import { lintStandards } from "@std/core";
import { FileDiff, Minus, Plus } from "lucide-react";
import type { ChangeItem } from "../../shared/api/authoring.ts";
import { Diagnostics } from "../../shared/standards/diagnostics.tsx";
import { visibleText } from "../../shared/text.ts";
import { JsonSource } from "../../shared/ui/source.tsx";

const sortedKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, data]) => [key, sortedKeys(data)]));
  }
  return value;
};

const selectFields = (record: Record<string, unknown>, fields: string[]) => {
  return Object.fromEntries(fields.filter((field) => Object.hasOwn(record, field)).map((field) => [field, record[field]]));
};

export const ItemDiff = ({ item }: { item: ChangeItem }) => {
  const heading = useId();
  const before = item.before ? { ...item.before } as Record<string, unknown> : null;
  const after = { ...item.after } as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after)])];
  const changed = before === null ? keys : keys.filter((key) =>
    JSON.stringify(sortedKeys(before[key])) !== JSON.stringify(sortedKeys(after[key])));
  const diagnostics = lintStandards([item.after]);
  return <section className="panel flow change-diff" aria-labelledby={heading}>
    <h2 id={heading} className="section-heading"><FileDiff size={17} aria-hidden="true" />{visibleText(item.key)} · v{item.version}</h2>
    <p className="muted">{before === null ? "New item." : changed.length === 0 ? "No authored fields changed." :
      `${changed.length} ${changed.length === 1 ? "field differs" : "fields differ"} from the approved version.`}{" "}
      Source is shown literally; invisible characters are escaped.</p>
    {(before === null || changed.length > 0) && <div className="diff">
      <section className="diff-side before flow" aria-label="Before">
        <h3 className="section-heading diff-heading"><Minus size={16} aria-hidden="true" />Previously approved</h3>
        {before === null ? <p className="muted">No approved version.</p> :
          <JsonSource value={selectFields(before, changed)} label="Previously approved changed fields" />}
      </section>
      <section className="diff-side after flow" aria-label="After">
        <h3 className="section-heading diff-heading"><Plus size={16} aria-hidden="true" />Proposed v{item.version}</h3>
        <JsonSource value={selectFields(after, changed)} label="Proposed changed fields" />
      </section>
    </div>}
    {before !== null && changed.length !== keys.length && <details className="fold">
      <summary>Show full source, including unchanged fields</summary>
      <div className="diff">
        <div className="flow"><h3>Before · full source</h3><JsonSource value={before} label="Full approved source" /></div>
        <div className="flow"><h3>After · full source</h3><JsonSource value={after} label="Full proposed source" /></div>
      </div>
    </details>}
    <Diagnostics entries={diagnostics} title="Proposed item diagnostics" />
  </section>;
};
