import { asRecord, fieldRank } from "./item-record.tsx";

const sortedKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sortedKeys);
  const record = asRecord(value);
  return record ? Object.fromEntries(Object.keys(record).sort().map((key) => [key, sortedKeys(record[key])])) : value;
};

export const fingerprint = (value: unknown) => JSON.stringify(sortedKeys(value));

export type Field = { path: string[]; before: unknown; after: unknown };

/** The authored fields whose values differ, descending into objects, in no particular order. */
export const changedFields = (before: Record<string, unknown>, after: Record<string, unknown>, parent: string[] = []): Field[] =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => {
    const previous = Object.hasOwn(before, key) ? before[key] : undefined;
    const proposed = Object.hasOwn(after, key) ? after[key] : undefined;
    const path = [...parent, key];
    const left = previous === undefined ? {} : asRecord(previous);
    const right = proposed === undefined ? {} : asRecord(proposed);
    if (left && right && (Object.keys(left).length || Object.keys(right).length)) return changedFields(left, right, path);
    return fingerprint(previous) === fingerprint(proposed) ? [] : [{ path, before: previous, after: proposed }];
  });

/** The field paths that differ, content fields first. */
export const changedFieldPaths = (before: Record<string, unknown>, after: Record<string, unknown>): string[][] =>
  changedFields(before, after).sort((a, b) => fieldRank(a.path) - fieldRank(b.path)).map(({ path }) => path);
