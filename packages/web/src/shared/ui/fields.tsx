import { useId, useState, type CSSProperties } from "react";
import { cn, Input } from "./primitives.tsx";

export const TextField = ({ id: givenId, label, value, onChange, rows, type = "text", hint, hintOver, placeholder, disabled, readOnly, grow, name, error, required, mono }: {
  /** The control's id, for a caller that moves focus to it; generated otherwise. */
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  type?: "text" | "date";
  hint?: string;
  /** Marks the hint as a problem, e.g. a character count past its limit. */
  hintOver?: boolean;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  grow?: boolean;
  name?: string;
  error?: string;
  required?: boolean;
  /** Literal values such as branch names: set in mono, with no spelling or case help. */
  mono?: boolean;
}) => {
  const generatedId = useId();
  const id = givenId ?? generatedId;
  const descriptions = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean);
  const common = { id, name, value, disabled, readOnly, required, placeholder, "aria-invalid": error || hintOver ? true : undefined,
    "aria-describedby": descriptions.length ? descriptions.join(" ") : undefined,
    ...(mono ? { spellCheck: false, autoCapitalize: "off", autoCorrect: "off" } : {}) };
  const sizing: (CSSProperties & { "--field-min-lines": number }) | undefined =
    grow && rows !== undefined ? { "--field-min-lines": rows } : undefined;
  return <div className="field">
    <label htmlFor={id}>{label}{required && <small aria-hidden="true"> (required)</small>}</label>
    {rows === undefined
      ? <Input {...common} type={type} className={mono ? "font-mono" : undefined} onChange={(event) => onChange(event.target.value)} />
      : <textarea {...common} className={cn(grow && "field-grow", mono && "font-mono") || undefined} rows={rows} style={sizing}
        onChange={(event) => onChange(event.target.value)} />}
    {hint && <small id={`${id}-hint`} className="field-count" data-over={hintOver || undefined}>{hint}</small>}
    {error && <small id={`${id}-error`} className="field-error" role="alert">{error}</small>}
  </div>;
};

export const ListField = ({ label, values, onChange, rows = 2, hint = "One entry per line; leave blank for none.", placeholder, mono, error }: {
  label: string; values?: string[]; onChange: (values: string[]) => void; rows?: number; hint?: string; placeholder?: string; mono?: boolean;
  error?: string;
}) => {
  const [lines, setLines] = useState(values?.join("\n") ?? "");
  return <TextField label={label} value={lines} rows={rows} grow hint={hint || undefined} placeholder={placeholder} mono={mono} error={error}
    onChange={(text) => {
      setLines(text);
      onChange(text.split("\n").filter((line) => line.trim() !== ""));
    }} />;
};
