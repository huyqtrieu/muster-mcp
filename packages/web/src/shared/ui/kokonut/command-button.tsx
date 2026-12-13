/**
 * Command button, adapted from Kokonut UI (MIT): https://kokonutui.com/docs/buttons/command-button
 * Kept: the shortcut drawn as keycaps that sink as each key goes down, and a shortcut that works page-wide.
 * Adapted: keycaps sink by a 1px shift on a flat cap (no hard offset shadow), console tokens and classes in style.css, the
 * shortcut runs a callback instead of clicking the button, and the host decides when the shortcut is its to take.
 */
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "../primitives.tsx";

type Modifier = "mod" | "ctrl" | "alt" | "shift";
type Shortcut = { modifiers: Modifier[]; key: string };
const applePlatform = /mac|iphone|ipad|ipod/i;
const modifierNames = new Set<Modifier>(["mod", "ctrl", "alt", "shift"]);

const parseShortcut = (shortcut: string): Shortcut => {
  const parts = shortcut.toLowerCase().split("+").map((part) => part.trim()).filter(Boolean);
  const modifiers = parts.filter((part): part is Modifier => modifierNames.has(part as Modifier));
  return { modifiers, key: parts.find((part) => !modifierNames.has(part as Modifier)) ?? "k" };
};

const macLabels: Record<Modifier, string> = { mod: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧" };
const pcLabels: Record<Modifier, string> = { mod: "Ctrl", ctrl: "Ctrl", alt: "Alt", shift: "Shift" };
// aria-keyshortcuts takes KeyboardEvent.key names: Meta, not Command.
const ariaKeys: Record<Modifier, [mac: string, pc: string]> = {
  mod: ["Meta", "Control"], ctrl: ["Control", "Control"], alt: ["Alt", "Alt"], shift: ["Shift", "Shift"],
};

// Matches by physical key too, since Option on a Mac changes event.key.
const isKey = (event: KeyboardEvent, key: string) =>
  event.key.toLowerCase() === key || event.code === `Key${key.toUpperCase()}` || event.code === `Digit${key}`;

const isModifierDown = (modifier: Modifier, event: KeyboardEvent, mac: boolean) => {
  if (modifier === "mod") return mac ? event.metaKey : event.ctrlKey;
  if (modifier === "ctrl") return event.ctrlKey;
  if (modifier === "alt") return event.altKey;
  return event.shiftKey;
};

const matches = (event: KeyboardEvent, { modifiers, key }: Shortcut, mac: boolean) => isKey(event, key)
  && event.metaKey === (modifiers.includes("mod") && mac)
  && event.ctrlKey === (modifiers.includes("ctrl") || (modifiers.includes("mod") && !mac))
  && event.altKey === modifiers.includes("alt") && event.shiftKey === modifiers.includes("shift");

const Keycap = ({ label, pressed }: { label: string; pressed: boolean }) => (
  <kbd className="keycap" data-pressed={pressed || undefined}>{label}</kbd>
);

/**
 * A button that shows its keyboard shortcut as keycaps. While `active` is set, pressing the shortcut anywhere sinks the
 * caps and calls `onShortcut`, unless another handler already took the key (`defaultPrevented`) or `claims` says no.
 */
export const CommandButton = ({ className, children, shortcut = "mod+k", active = true, claims, onShortcut, ...props }:
  ComponentProps<"button"> & {
    children: ReactNode;
    shortcut?: string;
    active?: boolean;
    /** Whether this press of the shortcut is the button's to take, such as not while a dialog is open. */
    claims?: (event: KeyboardEvent) => boolean;
    onShortcut: () => void;
  }) => {
  const [mac, setMac] = useState(true);
  const [known, setKnown] = useState(false);
  const [held, setHeld] = useState<{ modifiers: Modifier[]; key: boolean }>({ modifiers: [], key: false });
  const parsed = parseShortcut(shortcut);
  const latest = useRef({ parsed, claims, onShortcut });
  latest.current = { parsed, claims, onShortcut };

  useEffect(() => {
    const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform;
    setMac(applePlatform.test(platform));
    setKnown(true);
  }, []);

  useEffect(() => {
    if (!active) return;
    const sync = (event: KeyboardEvent, down: boolean) => {
      const { modifiers, key } = latest.current.parsed;
      const next = { modifiers: modifiers.filter((modifier) => isModifierDown(modifier, event, mac)), key: down && isKey(event, key) };
      // Every key on the page lands here; only re-render when a cap moves.
      setHeld((current) => current.key === next.key && current.modifiers.join() === next.modifiers.join() ? current : next);
    };
    // Bubbling on window, so a page handler that takes the same keys first (the workflow editor's ⌘K) wins.
    const down = (event: KeyboardEvent) => {
      const { parsed, claims, onShortcut } = latest.current;
      if (event.defaultPrevented) return;
      sync(event, true);
      if (event.repeat || !matches(event, parsed, mac) || (claims && !claims(event))) return;
      event.preventDefault();
      onShortcut();
    };
    const up = (event: KeyboardEvent) => sync(event, false);
    const release = () => setHeld((current) => current.key || current.modifiers.length ? { modifiers: [], key: false } : current);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, [active, mac]);

  const labels = mac ? macLabels : pcLabels;
  const keyshortcuts = [...parsed.modifiers.map((modifier) => ariaKeys[modifier][mac ? 0 : 1]), parsed.key.toUpperCase()].join("+");
  return <button type="button" aria-keyshortcuts={keyshortcuts} {...props} className={cn("command-button", className)}>
    {children}
    <span className="command-button-keys" aria-hidden="true" data-known={known || undefined}>
      {parsed.modifiers.map((modifier) => <Keycap key={modifier} label={labels[modifier]} pressed={held.modifiers.includes(modifier)} />)}
      <Keycap label={parsed.key.toUpperCase()} pressed={held.key} />
    </span>
  </button>;
};
