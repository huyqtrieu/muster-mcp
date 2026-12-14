import { authoredItemSchema, lintStandards } from "@std/core";
import type { AuthoredItem } from "@std/core";
import { ApiError } from "../api/authoring.ts";
import { visibleText } from "../text.ts";

export type Diagnostic = {
  severity: "error" | "warning";
  field?: string;
  message: string;
  code?: string;
  id?: string;
};

type Check = { item?: AuthoredItem; diagnostics: Diagnostic[] };

type Issue = {
  code?: string; message: string; path: PropertyKey[]; input?: unknown; expected?: unknown;
  values?: unknown[]; keys?: string[]; errors?: Issue[][]; origin?: string; maximum?: unknown; minimum?: unknown;
};

const describe = (value: unknown) => Array.isArray(value) ? "a list" : value === null ? "null" : typeof value === "object" ? "an object" : `a ${typeof value}`;

/** Zod's defaults ("Invalid input") don't say what to change; name the expected shape or the allowed values instead. */
const friendlyMessage = (issue: Issue): string => {
  switch (issue.code) {
    case "invalid_type":
      if (/received undefined/u.test(issue.message)) return `This field is required${issue.expected ? `; enter ${issue.expected === "array" ? "a list" : `a ${String(issue.expected)}`}` : ""}.`;
      return `Expected ${issue.expected === "array" ? "a list" : `a ${String(issue.expected)}`}, but found ${/received (\w+)/u.exec(issue.message)?.[1] ?? describe(issue.input)}.`;
    case "invalid_value":
      return issue.values?.length ? `Use one of: ${issue.values.map((value) => JSON.stringify(value)).join(", ")}.` : issue.message;
    case "unrecognized_keys":
      return issue.keys?.length ? `Remove ${issue.keys.length === 1 ? "the unknown field" : "unknown fields"} ${issue.keys.join(", ")}.` : issue.message;
    case "too_big":
      if (issue.origin === "array" && typeof issue.maximum === "number") return `Use ${issue.maximum} entries or fewer.`;
      return issue.origin === "string" && typeof issue.maximum === "number" ? `Use ${issue.maximum} characters or fewer.` : issue.message;
    case "too_small":
      if (issue.origin === "array" && issue.minimum === 1) return "Add at least one entry.";
      return issue.origin === "string" && issue.minimum === 1 ? "This field can’t be empty." : issue.message;
    case "invalid_union": {
      const nested = issue.errors?.flat()[0];
      return nested ? friendlyMessage(nested) : "This value doesn’t match any allowed shape. Check the JSON tab for the expected fields.";
    }
    default:
      return issue.message;
  }
};

export const checkItem = (input: unknown): Check => {
  const parsed = authoredItemSchema.safeParse(input);
  if (!parsed.success) {
    return { diagnostics: parsed.error.issues.map((issue) => ({
      severity: "error", field: issue.path.map(String).join(".") || undefined, message: friendlyMessage(issue as unknown as Issue),
    })) };
  }
  return { item: parsed.data, diagnostics: lintStandards([parsed.data]) };
};

export const errorDiagnostics = (error: unknown): Diagnostic[] => {
  if (!(error instanceof ApiError) || !Array.isArray(error.problem.diagnostics)) return [];
  return error.problem.diagnostics.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || typeof entry.message !== "string") return [];
    return [{
      severity: entry.severity === "warning" ? "warning" : "error",
      field: typeof entry.field === "string" ? entry.field :
        Array.isArray(entry.path) ? entry.path.join(".") :
        typeof entry.path === "string" ? entry.path : undefined,
      message: entry.message,
      code: typeof entry.code === "string" ? entry.code : undefined,
      id: typeof entry.id === "string" ? entry.id : undefined,
    }];
  });
};

export const Diagnostics = ({ entries, title, showItem = false }: { entries: Diagnostic[]; title: string; showItem?: boolean }) => {
  if (entries.length === 0) return null;
  const tone = entries.some(({ severity }) => severity === "error") ? "error" : "warning";
  return <section className={`notice diagnostics ${tone}`} aria-label={title} aria-live="polite">
    <h3>{title}</h3>
    <ul>
      {entries.map(({ severity, field, message, code, id }, index) => <li key={`${field}:${code}:${index}`}>
        <strong className={severity}>{severity === "warning" ? "Warning" : "Error"}</strong>
        {showItem && id && <> · <code>{visibleText(id)}</code></>}
        {field && <> · <code>{visibleText(field)}</code></>}
        {": "}{visibleText(message)}
      </li>)}
    </ul>
  </section>;
};
