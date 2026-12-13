/**
 * Action search bar (command palette), adapted from Kokonut UI (MIT): https://kokonutui.com/docs/navigation/action-search-bar
 * Kept: a combobox over a grouped listbox with fuzzy matching that bolds the matched letters, a "Recent" group before
 * anything is typed, the list height springing to fit its results, and arrow, Home, End and Enter keys that move and run
 * while focus stays in the input. Adapted: rows come from the host (pages, actions and approved standards found by the
 * API) instead of sample commands; no nested pages or in-row progress (every row navigates); console tokens and classes
 * in style.css. The host puts it in a dialog and owns opening, closing and ⌘K.
 */
import { animate, useReducedMotion } from "motion/react";
import { CornerDownLeft, LoaderCircle, Search } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";

export type CommandItem = {
  id: string;
  label: string;
  /** Section heading, such as "Pages" or "Approved standards". */
  group: string;
  icon?: ReactNode;
  /** Extra words the row matches on, without being shown. */
  keywords?: string[];
  /** Quiet text at the end of the row, such as "Approved v3". */
  hint?: string;
  /** The server already matched this row to the query, so it stays even when its label doesn't. */
  matched?: boolean;
  /** Shown in monospace, for keys and IDs. */
  literal?: boolean;
};
type Row = { item: CommandItem; key: string; matches: number[]; score: number };
type Section = { key: string; label: string; rows: Row[] };

const wordBreak = /[\s\-_/.:]/;
const whitespace = /\s+/g;
const isWordStart = (text: string, i: number) => i === 0 || wordBreak.test(text[i - 1] ?? "");

/** The first word start at or after `from` that holds `ch`, else `from`. */
const nextWordStart = (text: string, ch: string, from: number) => {
  for (let j = from; j < text.length; j++) if (text[j] === ch && isWordStart(text, j)) return j;
  return from;
};

const subsequence = (text: string, query: string, preferWordStarts: boolean) => {
  const matches: number[] = [];
  let score = 0;
  let from = 0;
  for (const ch of query) {
    let i = text.indexOf(ch, from);
    if (i < 0) return null;
    const previous = matches.at(-1);
    // Unless it continues a run, jump ahead to a word start holding `ch`.
    if (preferWordStarts && (previous === undefined || i !== previous + 1)) i = nextWordStart(text, ch, i);
    score += previous !== undefined && i === previous + 1 ? 6 : 1;
    score += isWordStart(text, i) ? 8 : 0;
    score -= previous === undefined ? i * 0.5 : (i - previous - 1) * 0.2;
    matches.push(i);
    from = i + 1;
  }
  return { score, matches };
};

/** Fuzzy match favouring contiguous runs, word starts and early matches; null when `query` isn't a subsequence of `text`. */
export const fuzzyMatch = (text: string, query: string): { score: number; matches: number[] } | null => {
  const t = text.toLowerCase();
  const q = query.toLowerCase().replace(whitespace, "");
  if (!q) return { score: 0, matches: [] };
  const at = t.indexOf(q);
  if (at >= 0) return { score: 100 - at + (isWordStart(t, at) ? 30 : 0), matches: Array.from({ length: q.length }, (_, k) => at + k) };
  return subsequence(t, q, true) ?? subsequence(t, q, false);
};

const scoreItem = (item: CommandItem, query: string) => {
  const onLabel = fuzzyMatch(item.label, query);
  if (onLabel) return onLabel;
  // Keywords still find the row, ranked lower and unbolded.
  let best: number | null = null;
  for (const word of item.keywords ?? []) {
    const hit = fuzzyMatch(word, query);
    if (hit && (best === null || hit.score > best)) best = hit.score;
  }
  if (best !== null) return { score: best / 2, matches: [] };
  return item.matched ? { score: 0, matches: [] } : null;
};

const groupRows = (rows: Row[]): Section[] => {
  const groups = new Map<string, Row[]>();
  for (const row of rows) groups.set(row.item.group, [...(groups.get(row.item.group) ?? []), row]);
  return [...groups].map(([label, list]) => ({ key: label, label, rows: list }));
};

const buildSections = (items: CommandItem[], query: string, recent: CommandItem[]): Section[] => {
  if (!query.trim()) {
    const sections = groupRows(items.map((item) => ({ item, key: item.id, matches: [], score: 0 })));
    if (recent.length) sections.unshift({
      key: "recent", label: "Recent", rows: recent.map((item) => ({ item, key: `recent-${item.id}`, matches: [], score: 0 })),
    });
    return sections;
  }
  const rows = items.flatMap((item) => {
    const hit = scoreItem(item, query);
    return hit ? [{ item, key: item.id, ...hit }] : [];
  });
  const sections = groupRows(rows);
  for (const section of sections) section.rows.sort((a, b) => b.score - a.score);
  return sections;
};

const Highlighted = ({ text, matches }: { text: string; matches: number[] }) => {
  if (!matches.length) return <>{text}</>;
  const hit = new Set(matches);
  const parts: { start: number; text: string; on: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const on = hit.has(i);
    const last = parts.at(-1);
    if (last && last.on === on) last.text += text[i];
    else parts.push({ start: i, text: text[i] ?? "", on });
  }
  return <>{parts.map((part) => part.on ? <b key={part.start}>{part.text}</b> : <span key={part.start}>{part.text}</span>)}</>;
};

export const ActionSearchBar = ({ items, recent = [], label, placeholder, query, onQueryChange, busy = false, notice, onSelect, inputRef }: {
  items: CommandItem[];
  recent?: CommandItem[];
  /** The input's accessible name. */
  label: string;
  placeholder: string;
  query: string;
  onQueryChange: (query: string) => void;
  /** The host is still finding rows for this query (the search icon turns into a spinner). */
  busy?: boolean;
  /** A line under the results, such as a failed search. */
  notice?: string;
  onSelect: (item: CommandItem) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}) => {
  const uid = useId();
  const listboxId = `${uid}-listbox`;
  const optionId = (index: number) => `${uid}-option-${index}`;
  const reduce = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const sections = useMemo(() => buildSections(items, query, recent), [items, query, recent]);
  const rows = useMemo(() => sections.flatMap((section) => section.rows), [sections]);
  const highlighted = Math.min(activeIndex, rows.length - 1);
  const activeRow = rows[highlighted];

  // The list's height springs to fit its rows as results come and go.
  useLayoutEffect(() => {
    const box = body.current;
    const inner = content.current;
    if (!box || !inner) return;
    let controls: ReturnType<typeof animate> | undefined;
    let first = true;
    const fit = () => {
      const height = `${inner.offsetHeight}px`;
      controls?.stop();
      if (first || reduce) box.style.height = height;
      else controls = animate(box, { height }, { type: "spring", bounce: 0, duration: 0.32 });
      first = false;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(inner);
    return () => {
      observer.disconnect();
      controls?.stop();
    };
  }, [reduce]);

  // Keep the highlighted row inside the list's scroll box (never the page).
  useLayoutEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>(`#${CSS.escape(optionId(highlighted))}`);
    if (!box || !row) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < box.scrollTop + 6) box.scrollTop = top - 30;
    else if (bottom > box.scrollTop + box.clientHeight - 6) box.scrollTop = bottom - box.clientHeight + 6;
  });

  const move = (step: number) => {
    if (rows.length) setActiveIndex((Math.max(highlighted, 0) + step + rows.length) % rows.length);
  };
  const resultCount = rows.length === 1 ? "1 result" : `${rows.length} results`;

  let rowIndex = -1;
  return <div className="action-search">
    <div className="action-search-field">
      {busy ? <LoaderCircle size={16} aria-hidden="true" className="action-search-icon search-spinner" />
        : <Search size={16} aria-hidden="true" className="action-search-icon" />}
      <input ref={inputRef} type="text" role="combobox" aria-label={label} aria-expanded="true" aria-controls={listboxId}
        aria-autocomplete="list" aria-activedescendant={activeRow ? optionId(highlighted) : undefined}
        placeholder={placeholder} value={query} autoComplete="off" spellCheck={false}
        onChange={(event) => {
          onQueryChange(event.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            move(event.key === "ArrowDown" ? 1 : -1);
          } else if ((event.key === "Home" || event.key === "End") && rows.length) {
            event.preventDefault();
            setActiveIndex(event.key === "Home" ? 0 : rows.length - 1);
          } else if (event.key === "Enter") {
            event.preventDefault();
            if (activeRow) onSelect(activeRow.item);
          }
        }} />
    </div>
    <div className="action-search-body" ref={body}>
      <div ref={content}>
        <div ref={list} id={listboxId} role="listbox" aria-label="Results" className="action-search-list"
          // Keep focus in the input while pressing inside the list.
          onPointerDown={(event) => event.preventDefault()}>
          {sections.map((section) => <div key={section.key} role="group" aria-label={section.label}>
            <div className="action-search-group" aria-hidden="true">{section.label}</div>
            {section.rows.map((row) => {
              rowIndex += 1;
              const index = rowIndex;
              return <div key={row.key} id={optionId(index)} role="option" aria-selected={index === highlighted}
                className="action-search-option" data-literal={row.item.literal || undefined}
                onClick={() => onSelect(row.item)}
                onPointerMove={(event) => { if (event.pointerType === "mouse" && index !== highlighted) setActiveIndex(index); }}>
                <span className="action-search-option-icon" aria-hidden="true">{row.item.icon}</span>
                <span className="action-search-option-label"><Highlighted text={row.item.label} matches={row.matches} /></span>
                {row.item.hint && <span className="action-search-option-hint">{row.item.hint}</span>}
                <CornerDownLeft size={14} aria-hidden="true" className="action-search-option-enter" />
              </div>;
            })}
          </div>)}
        </div>
        {rows.length === 0 && !busy && <p className="action-search-empty">No page or approved standard matches “{query.trim()}”.</p>}
        {notice && <p className="action-search-notice">{notice}</p>}
      </div>
    </div>
    <div className="action-search-footer" aria-hidden="true">
      <span><kbd>↑</kbd><kbd>↓</kbd> Move</span>
      <span><kbd>↵</kbd> Open</span>
      <span><kbd>esc</kbd> Close</span>
    </div>
    <span className="sr-only" aria-live="polite">{query.trim() && !busy ? resultCount : ""}</span>
  </div>;
};
