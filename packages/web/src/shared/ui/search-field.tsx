import { LoaderCircle, Search, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, type RefObject } from "react";
import { Button, Input } from "./primitives.tsx";

/** How long typing pauses before a search runs. Enter searches at once. */
export const searchDelay = 300;

/**
 * A labelled search box that searches as you type: the query applies after a short pause, Enter applies it at once
 * (through the surrounding form), and the clear button empties and applies it. "/" focuses it from anywhere on the page.
 */
export const SearchField = ({ label, hideLabel = false, value, onValueChange, applied, onSearch, placeholder, pending = false, inputRef, clearable = true }: {
  label: string;
  /** The label names the field for assistive tech only, when the page heading already says what is searched. */
  hideLabel?: boolean;
  value: string; onValueChange: (value: string) => void;
  /** The query the results currently reflect. */
  applied: string; onSearch: (query: string) => void;
  placeholder: string; pending?: boolean; inputRef?: RefObject<HTMLInputElement | null>;
  /** False hides the clear button, when the page already offers the one way to clear (an empty result's action). */
  clearable?: boolean;
}) => {
  const id = useId();
  const ownInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? ownInput;
  const search = useRef(onSearch);
  useLayoutEffect(() => { search.current = onSearch; });
  const query = value.trim();
  const waiting = query !== applied;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => search.current(query), searchDelay);
    return () => window.clearTimeout(timer);
  }, [query, waiting]);
  useEffect(() => {
    // "/" jumps to search from anywhere on the page, unless the person is already typing.
    const focusSearch = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='combobox'], [role='listbox'], [role='menu']")) return;
      event.preventDefault();
      input.current?.focus();
    };
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, [input]);
  const busy = pending || waiting;
  return <div className="search-field">
    <label htmlFor={id} className={hideLabel ? "sr-only" : undefined}>{label}</label>
    <div className="search-box" data-pending={busy || undefined}>
      {busy ? <LoaderCircle className="search-icon search-spinner" size={16} aria-hidden="true" />
        : <Search className="search-icon" size={16} aria-hidden="true" />}
      <Input id={id} ref={input} type="search" value={value} placeholder={placeholder} aria-keyshortcuts="/"
        autoComplete="off" spellCheck={false} onChange={(event) => onValueChange(event.target.value)} />
      {value && clearable ? <Button type="button" variant="ghost" size="icon" className="search-clear" aria-label="Clear search" title="Clear search"
        onClick={() => {
          onValueChange("");
          if (applied) search.current("");
          input.current?.focus();
        }}><X aria-hidden="true" /></Button>
        : !value && <kbd className="search-key" aria-hidden="true">/</kbd>}
    </div>
  </div>;
};
