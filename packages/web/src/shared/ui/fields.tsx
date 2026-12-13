import { useId, useState, type CSSProperties } from "react";
import { Input } from "./primitives.tsx";

export const TextField = ({ label, value, onChange, rows, type = "text", hint, hintOver, placeholder, disabled, readOnly, grow, name, error, required }: {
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
}) => {
  const id = useId();
  const descriptions = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean);
  const common = { id, name, value, disabled, readOnly, required, placeholder, "aria-invalid": error || hintOver ? true : undefined,
    "aria-describedby": descriptions.length ? descriptions.join(" ") : undefined };
  const sizing: (CSSProperties & { "--field-min-lines": number }) | undefined =
    grow && rows !== undefined ? { "--field-min-lines": rows } : undefined;
  return <div className="field">
    <label htmlFor={id}>{label}{required && <small aria-hidden="true"> (required)</small>}</label>
    {rows === undefined
      ? <Input {...common} type={type} onChange={(event) => onChange(event.target.value)} />
      : <textarea {...common} className={grow ? "field-grow" : undefined} rows={rows} style={sizing}
        onChange={(event) => onChange(event.target.value)} />}
    {hint && <small id={`${id}-hint`} className={hintOver ? "field-count" : undefined} data-over={hintOver || undefined}>{hint}</small>}
    {error && <small id={`${id}-error`} className="field-error" role="alert">{error}</small>}
  </div>;
};

export const ListField = ({ label, values, onChange, rows = 2, hint = "One entry per line; leave blank for none.", placeholder }: {
  label: string; values?: string[]; onChange: (values: string[]) => void; rows?: number; hint?: string; placeholder?: string;
}) => {
  const [lines, setLines] = useState(values?.join("\n") ?? "");
  return <TextField label={label} value={lines} rows={rows} grow hint={hint || undefined} placeholder={placeholder}
    onChange={(text) => {
      setLines(text);
      onChange(text.split("\n").filter((line) => line.trim() !== ""));
    }} />;
};
