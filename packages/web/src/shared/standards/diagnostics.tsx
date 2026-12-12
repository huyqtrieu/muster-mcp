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

export const checkItem = (input: unknown): Check => {
  const parsed = authoredItemSchema.safeParse(input);
  if (!parsed.success) {
    return { diagnostics: parsed.error.issues.map(({ path, message }) => ({
      severity: "error", field: path.join("."), message,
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
  return <section className="notice diagnostics" aria-label={title} aria-live="polite">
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
