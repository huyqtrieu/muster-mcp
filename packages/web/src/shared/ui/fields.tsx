import { useId, useState } from "react";
import { Input } from "./primitives.tsx";

export const TextField = ({ label, value, onChange, rows, type = "text", hint, disabled, grow }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  type?: "text" | "date";
  hint?: string;
  disabled?: boolean;
  grow?: boolean;
}) => {
  const id = useId();
  const common = { id, value, disabled, "aria-describedby": hint ? `${id}-hint` : undefined };
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    {rows === undefined
      ? <Input {...common} type={type} onChange={(event) => onChange(event.target.value)} />
      : <textarea {...common} className={grow ? "field-grow" : undefined} rows={rows} onChange={(event) => onChange(event.target.value)} />}
    {hint && <small id={`${id}-hint`}>{hint}</small>}
  </div>;
};

export const ListField = ({ label, values, onChange, hint = "One entry per line; leave blank for none." }: {
  label: string; values?: string[]; onChange: (values: string[]) => void; hint?: string;
}) => {
  const [lines, setLines] = useState(values?.join("\n") ?? "");
  return <TextField label={label} value={lines} rows={2} hint={hint || undefined}
    onChange={(text) => {
      setLines(text);
      onChange(text.split("\n").filter((line) => line.trim() !== ""));
    }} />;
};
