import { Dialog } from "@base-ui/react/dialog";
import { ArrowLeft, Search } from "lucide-react";
import { useId, useMemo, useRef, useState, type ReactNode } from "react";

/** One thing the palette can run. `page` opens a list of further commands instead of running. */
export type Command = {
  id: string;
  group: string;
  label: string;
  /** Extra words a search matches, such as a step's ID. */
  keywords?: string;
  shortcut?: string;
  icon?: ReactNode;
  disabled?: boolean;
  run?: () => void;
  page?: { title: string; commands: Command[] };
};

const matches = (command: Command, words: string[]) => {
  const text = `${command.label} ${command.keywords ?? ""} ${command.group}`.toLowerCase();
  return words.every((word) => text.includes(word));
};
const rank = (command: Command, query: string) => {
  const label = command.label.toLowerCase();
  return label.startsWith(query) ? 0 : label.split(/\s+/u).some((word) => word.startsWith(query)) ? 1 : 2;
};

/**
 * ⌘K: a searchable list of every editor command and every step. Arrow keys move, Enter runs, Escape goes back from a
 * sub-list or closes. It's a combobox over a listbox, so screen readers announce the highlighted command.
 */
export const CommandPalette = ({ open, onOpenChange, commands }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: Command[];
}) => {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState<Command["page"]>();
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const source = page?.commands ?? commands;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const words = q.split(/\s+/u).filter(Boolean);
    const found = source.filter((command) => matches(command, words));
    // Searching ranks each group's commands by how well the label starts with the query; groups keep their order.
    const groups = [...new Set(found.map((command) => command.group))];
    return groups.flatMap((group) => {
      const inGroup = found.filter((command) => command.group === group);
      return q ? [...inGroup].sort((a, b) => rank(a, q) - rank(b, q)) : inGroup;
    });
  }, [source, query]);
  const enabled = shown.filter((command) => !command.disabled);
  const current = enabled[Math.min(active, enabled.length - 1)];
  const optionId = (command: Command) => `${id}-${command.id}`;

  const reset = () => {
    setQuery("");
    setPage(undefined);
    setActive(0);
  };
  const choose = (command: Command | undefined) => {
    if (!command || command.disabled) return;
    if (command.page) {
      setPage(command.page);
      setQuery("");
      setActive(0);
      return;
    }
    onOpenChange(false);
    reset();
    // The palette closes first, so a command that opens another dialog or moves focus does it from the page.
    requestAnimationFrame(() => command.run?.());
  };
  const move = (by: number) => {
    if (!enabled.length) return;
    const index = (Math.min(active, enabled.length - 1) + by + enabled.length) % enabled.length;
    setActive(index);
    const target = enabled[index];
    if (target) list.current?.querySelector(`#${CSS.escape(optionId(target))}`)?.scrollIntoView({ block: "nearest" });
  };

  let lastGroup: string | undefined;
  return <Dialog.Root open={open} onOpenChange={(next, details) => {
    // Escape in a sub-list goes back to every command instead of closing.
    if (!next && page && details.reason === "escape-key") {
      details.cancel();
      setPage(undefined);
      setQuery("");
      setActive(0);
      return;
    }
    onOpenChange(next);
    if (!next) reset();
  }}>
    <Dialog.Portal>
      <Dialog.Backdrop className="review-backdrop" />
      <Dialog.Popup className="workflow-command-palette" initialFocus={input}>
        <Dialog.Title className="sr-only">Commands</Dialog.Title>
        <div className="workflow-command-search">
          {page ? <button type="button" className="workflow-command-back" aria-label="Back to all commands" onClick={() => {
            setPage(undefined);
            setQuery("");
            input.current?.focus();
          }}><ArrowLeft size={16} aria-hidden="true" /></button>
            : <Search size={16} aria-hidden="true" className="workflow-command-search-icon" />}
          <input ref={input} type="text" role="combobox" aria-expanded="true" aria-controls={`${id}-list`} aria-autocomplete="list"
            aria-activedescendant={current ? optionId(current) : undefined}
            aria-label={page ? page.title : "Search commands and steps"}
            placeholder={page ? page.title : "Search commands and steps"} value={query} autoComplete="off" spellCheck={false}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
              else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
              else if (event.key === "Home" && event.ctrlKey) { event.preventDefault(); setActive(0); }
              else if (event.key === "Enter") { event.preventDefault(); choose(current); }
              else if (event.key === "Backspace" && query === "" && page) { event.preventDefault(); setPage(undefined); }
            }} />
        </div>
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label={page ? page.title : "Commands"} className="workflow-command-list">
          {shown.map((command) => {
            const heading = command.group !== lastGroup ? command.group : undefined;
            lastGroup = command.group;
            const selected = current === command;
            return <li key={command.id} role="presentation">
              {heading && <div className="workflow-command-group" role="presentation" aria-hidden="true">{heading}</div>}
              <div id={optionId(command)} role="option" aria-selected={selected} aria-disabled={command.disabled || undefined}
                className="workflow-command-option" data-active={selected ? "" : undefined}
                onPointerMove={() => {
                  const index = enabled.indexOf(command);
                  if (index >= 0 && index !== active) setActive(index);
                }}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(command)}>
                {command.icon ?? <span className="workflow-command-icon-gap" aria-hidden="true" />}
                <span className="workflow-command-label">{command.label}</span>
                {command.shortcut && <kbd aria-hidden="true">{command.shortcut}</kbd>}
              </div>
            </li>;
          })}
          {shown.length === 0 && <li role="presentation" className="workflow-command-empty">No command or step matches “{query}”.</li>}
        </ul>
        <p className="workflow-command-hint" aria-hidden="true"><kbd>↑</kbd> <kbd>↓</kbd> to move, <kbd>Enter</kbd> to run, <kbd>Esc</kbd> to {page ? "go back" : "close"}</p>
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
};
