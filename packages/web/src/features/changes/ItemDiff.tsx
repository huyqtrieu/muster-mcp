import { useId, type ReactNode } from "react";
import { lintStandards } from "@std/core";
import { ChevronDown, FileDiff } from "lucide-react";
import { links } from "../../app/routes.ts";
import type { ChangeItem } from "../../shared/api/authoring.ts";
import { Diagnostics } from "../../shared/standards/diagnostics.tsx";
import { asRecord, fieldLabel, fieldRank, ItemRecord, levelName, scopeSummary } from "../../shared/standards/item-record.tsx";
import { jsonSource, visibleText } from "../../shared/text.ts";
import { Badge } from "../../shared/ui/primitives.tsx";
import { JsonSource } from "../../shared/ui/source.tsx";
import { alignSequence } from "./diff-alignment.ts";
import { compareText } from "./diff-text.ts";

const sortedKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortedKeys);
  const record = asRecord(value);
  return record ? Object.fromEntries(Object.keys(record).sort().map((key) => [key, sortedKeys(record[key])])) : value;
};

type Side = "before" | "after";
type Field = { path: string[]; before: unknown; after: unknown };
const fingerprint = (value: unknown) => JSON.stringify(sortedKeys(value));

const changedFields = (before: Record<string, unknown>, after: Record<string, unknown>, parent: string[] = []): Field[] =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => {
    const previous = Object.hasOwn(before, key) ? before[key] : undefined;
    const proposed = Object.hasOwn(after, key) ? after[key] : undefined;
    const path = [...parent, key];
    const left = previous === undefined ? {} : asRecord(previous);
    const right = proposed === undefined ? {} : asRecord(proposed);
    if (left && right && (Object.keys(left).length || Object.keys(right).length)) return changedFields(left, right, path);
    return fingerprint(previous) === fingerprint(proposed) ? [] : [{ path, before: previous, after: proposed }];
  });

const listEntries = (values: unknown[], opposite: unknown[]) => {
  const remaining = new Map<string, number>();
  for (const value of opposite) {
    const key = fingerprint(value);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  return values.map((value) => {
    const key = fingerprint(value);
    const count = remaining.get(key) ?? 0;
    if (count) remaining.set(key, count - 1);
    return { value, key, changed: count === 0 };
  });
};

type ListEntry = ReturnType<typeof listEntries>[number];

const matchInOrder = (before: ListEntry[], after: ListEntry[], retained: number) => {
  const [shorter, longer] = before.length <= after.length ? [before, after] : [after, before];
  if (shorter.length === retained) {
    // When all shared entries on one side must survive, a linear subsequence scan is sufficient.
    const matched = new Set(shorter);
    let i = 0;
    for (const entry of longer) {
      if (entry.key === shorter[i]?.key) {
        matched.add(entry);
        i++;
      }
    }
    return i === retained ? matched : undefined;
  }

  const pairs = alignSequence(before.map(({ key }) => key), after.map(({ key }) => key), "after");
  if (pairs?.length !== retained) return undefined;
  const matched = new Set<ListEntry>();
  for (const [i, j] of pairs) matched.add(before[i]!).add(after[j]!);
  return matched;
};

const compareLists = (previous: unknown[], proposed: unknown[]) => {
  const before = listEntries(previous, proposed);
  const after = listEntries(proposed, previous);
  const retainedBefore = before.filter((entry) => !entry.changed);
  const retainedAfter = after.filter((entry) => !entry.changed);
  if (!retainedBefore.some((entry, index) => entry.key !== retainedAfter[index]?.key)) {
    return { before, after, reordered: false };
  }
  const shared = new Set(retainedBefore.map(({ key }) => key));
  const matched = matchInOrder(before.filter(({ key }) => shared.has(key)), after.filter(({ key }) => shared.has(key)),
    retainedBefore.length);
  if (!matched) return { before, after, reordered: true };
  for (const entry of [...before, ...after]) entry.changed = !matched.has(entry);
  return { before, after, reordered: false };
};

const DiffMark = ({ side, children }: { side: Side; children: ReactNode }) => (
  <mark className={`diff-mark ${side}`}><span>{side === "before" ? "Removed" : "Added"}</span>{" "}{children}</mark>
);

const diffText = (text: string) => visibleText(text.replaceAll("\\", "\\\\"), true);
const showValue = (value: unknown) => typeof value === "string" && value.length ? diffText(value) : jsonSource(value);

const DiffValue = ({ value, side, spans, entries, listPresenceChanged }: {
  value: unknown; side: Side; spans?: ReturnType<typeof compareText>[Side]; entries?: ReturnType<typeof listEntries>;
  listPresenceChanged: boolean;
}) => {
  if (value === undefined) return <p className="muted">Not present.</p>;
  if (entries) return entries.length ? <ol className="diff-list">
    {entries.map(({ value, changed }, index) => <li className="diff-text" key={index}>
      {changed ? <DiffMark side={side}>{showValue(value)}</DiffMark> : showValue(value)}
    </li>)}
  </ol> : listPresenceChanged
    ? <p><DiffMark side={side}>Empty list.</DiffMark></p>
    : <p className="muted">Empty list.</p>;
  if (spans && spans.length) {
    return <p className="diff-text">{spans.map(({ text, changed }, index) => changed ?
      <DiffMark key={index} side={side}>{diffText(text)}</DiffMark> : diffText(text))}</p>;
  }
  return typeof value === "string" && value.length ?
    <p className="diff-text"><DiffMark side={side}>{showValue(value)}</DiffMark></p> :
    <pre className="diff-text"><DiffMark side={side}>{showValue(value)}</DiffMark></pre>;
};

const RuleContext = ({ rule, summaryChanged }: { rule: Extract<ChangeItem["after"], { kind: "rule" }>; summaryChanged: boolean }) => (
  <div className="diff-context">
    {!summaryChanged && <p><strong>{visibleText(rule.summary)}</strong></p>}
    <dl>
      <div><dt>Level</dt><dd>{levelName(rule.level)}</dd></div>
      <div><dt>Applies to</dt><dd>{visibleText(scopeSummary(rule))}</dd></div>
    </dl>
  </div>
);

/**
 * One changed field as a dense row: its label, then the approved and proposed values. Each side keeps its own
 * heading for screen readers; when the sides sit in columns, one shared column header names them visually.
 */
const FieldDiff = ({ path, before, after }: Field) => {
  const heading = useId();
  const text = typeof before === "string" && typeof after === "string" ? compareText(before, after) : undefined;
  const list = Array.isArray(before) || Array.isArray(after) ?
    compareLists(Array.isArray(before) ? before : [], Array.isArray(after) ? after : []) : undefined;
  return <section className="diff-field" aria-labelledby={heading}>
    <div className="diff-field-label">
      <h3 id={heading}>{fieldLabel(path)}</h3>
      {list?.reordered && <p className="muted">Order changed.</p>}
    </div>
    <div className="diff">
      <div className="diff-value">
        <h4>Before · approved</h4>
        <DiffValue value={before} side="before" spans={text?.before} entries={Array.isArray(before) ? list?.before : undefined}
          listPresenceChanged={!Array.isArray(after)} />
      </div>
      <div className="diff-value">
        <h4>After · proposed</h4>
        <DiffValue value={after} side="after" spans={text?.after} entries={Array.isArray(after) ? list?.after : undefined}
          listPresenceChanged={!Array.isArray(before)} />
      </div>
    </div>
  </section>;
};

export const ItemDiff = ({ item, id }: { item: ChangeItem; id?: string }) => {
  const heading = useId();
  const { before, after } = item;
  const changed = before === null ? [] : changedFields(before, after).sort((a, b) => fieldRank(a.path) - fieldRank(b.path));
  const summaryChanged = changed.some((field) => field.path[0] === "summary");
  const diagnostics = lintStandards([item.after]);
  return <section id={id} tabIndex={id ? -1 : undefined} className="panel change-diff" aria-labelledby={heading}>
    <div className="change-diff-head">
      <h2 id={heading} className="section-heading"><FileDiff size={16} aria-hidden="true" />
        <a href={links.item(item.key)}>{visibleText(item.key)}</a> · v{item.version}</h2>
      {before === null && <Badge variant="outline">New in this Change</Badge>}
    </div>
    <p className="change-diff-meta">
      <span>{before === null ? "No approved version yet. Everything below is proposed." : changed.length === 0 ?
        "No authored fields changed." :
        `${changed.length} ${changed.length === 1 ? "field differs" : "fields differ"} from the approved version.`}</span>
      {before !== null && changed.length > 0 && <>
        <span>Removed text is struck through.</span><span>Added text is underlined.</span>
      </>}
    </p>
    {before === null ? <ItemRecord item={after} /> : <>
      {after.kind === "rule" && <RuleContext rule={after} summaryChanged={summaryChanged} />}
      {changed.length > 0 && <div className="diff-fields">
        <div className="diff-columns" aria-hidden="true"><span /><span>Before · approved</span><span>After · proposed</span></div>
        {changed.map((field) => <FieldDiff key={JSON.stringify(field.path)} {...field} />)}
      </div>}
    </>}
    <details className="fold">
      <summary>Show full source<ChevronDown className="disclosure-arrow" aria-hidden="true" /></summary>
      <div className={before === null ? undefined : "diff"}>
        {before !== null && <div className="flow"><h3>Before · full source</h3><JsonSource value={before} label="Full approved source" /></div>}
        <div className="flow"><h3>After · full source</h3><JsonSource value={after} label="Full proposed source" /></div>
      </div>
    </details>
    <Diagnostics entries={diagnostics} title="Proposed item diagnostics" />
  </section>;
};
