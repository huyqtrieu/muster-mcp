import type { AuthoredItem } from "@std/core";
import { catalogSummaryText } from "@std/core/catalog";
import { kindNames } from "../api/authoring.ts";
import { SourceBlock } from "../ui/source.tsx";
import { displayDate, jsonSource, visibleText } from "../text.ts";

type Rule = Extract<AuthoredItem, { kind: "rule" }>;
export type FieldEntry = { path: string[]; value: unknown };

export const asRecord = (value: unknown) =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

const fieldNames: Record<string, string> = {
  id: "ID", when: "Scope", review_by: "Review by", do_not_touch: "Do not touch", git: "Git workflow",
  // The Templates a Skill, Command or Agent Profile links, as its editor names them.
  templates: "Output format",
};
/** A Skill's or Command's rules are the Rules it links by ID; an Agent Profile's are globs that bind it to Rules for Briefs. */
const linksRules = (kind: string | undefined) => kind === "skill" || kind === "command";
export const fieldLabel = (path: string[], kind?: string) => path.length === 1 && path[0] === "rules" && linksRules(kind)
  ? "Rules to follow first"
  : path.map((key, index) =>
    key === "tags" && path[index - 1] === "classification" ? "Discovery Tags" :
      fieldNames[key] ?? visibleText(key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " "))).join(" · ");

/** People read what an item says before how it is keyed, so content fields lead and identity fields trail. */
const fieldOrder = ["summary", "body", "instructions", "done", "level", "when", "tasks", "keywords", "slot"];
export const fieldRank = (path: string[]) => {
  const index = fieldOrder.indexOf(path[0] ?? "");
  return index === -1 ? (path[0] === "kind" || path[0] === "id" ? 99 : 50) : index;
};

/** Skills, Templates and Commands are named documents: a name, a description and a Markdown body. */
const isNamedBody = (item: AuthoredItem): item is Extract<AuthoredItem, { kind: "skill" | "template" | "command" }> =>
  item.kind === "skill" || item.kind === "template" || item.kind === "command";

/** What people call an item: a Rule's summary or a Skill's, Template's or Command's name, or null to fall back to the ID. */
export const itemTitle = (item: AuthoredItem) =>
  catalogSummaryText(item) ?? (isNamedBody(item) ? item.name.trim() || null : null);

export const levelName = (level: Rule["level"]) => level === "must" ? "Must" : "Should";

export const scopeSummary = (rule: Rule) => {
  const parts = [
    rule.when.paths?.length ? `paths ${rule.when.paths.join(", ")}` : "",
    rule.when.stacks?.length ? `stacks ${rule.when.stacks.join(", ")}` : "",
    rule.when.projects?.length ? `projects ${rule.when.projects.join(", ")}` : "",
    rule.tasks?.length ? `task tags ${rule.tasks.join(", ")}` : "",
    rule.keywords?.length ? `keywords ${rule.keywords.join(", ")}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join("; ") : "every task and file";
};

const flatten = (value: Record<string, unknown>, parent: string[] = []): FieldEntry[] =>
  Object.keys(value).flatMap((key) => {
    const path = [...parent, key];
    const record = asRecord(value[key]);
    return record && Object.keys(record).length ? flatten(record, path) : [{ path, value: value[key] }];
  });

const isEmpty = (value: unknown) => value === undefined || (Array.isArray(value) && value.length === 0) ||
  (asRecord(value) !== undefined && Object.keys(asRecord(value)!).length === 0);

/** Long prose fields read as text rather than sit in the field grid. */
const readingFields = ["body", "instructions", "description", "facts"];
/** A Rule's scope fields are summarised once as "Applies to". */
const ruleScopeFields = new Set(["when", "tasks", "keywords"]);

const FieldValue = ({ path, value, kind }: FieldEntry & { kind: string }) => {
  // IDs, linked IDs and branch names are shown literally, as code.
  const literal = path.at(-1) === "id" || path[0] === "git" ||
    (path.length === 1 && (path[0] === "skills" || path[0] === "templates" || (path[0] === "rules" && linksRules(kind))));
  // A review date reads like every other date in the console.
  if (path[0] === "review_by" && typeof value === "string") return <>{displayDate(value)}</>;
  if (typeof value === "string") return literal ? <code>{visibleText(value)}</code> : <>{visibleText(value, true)}</>;
  if (typeof value === "boolean") return <>{value ? "Yes" : "No"}</>;
  if (typeof value === "number") return <>{value}</>;
  if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) {
    return literal ? <>{value.map((entry, index) => <span key={index}>{index > 0 && ", "}<code>{visibleText(entry)}</code></span>)}</>
      : <>{visibleText(value.join(", "))}</>;
  }
  return <pre className="source item-record-source">{jsonSource(value)}</pre>;
};

/**
 * A whole item as one record: the summary as a heading, prose as reading text, and every other authored
 * field in a compact definition grid. Used wherever a complete version is read rather than compared.
 */
export const ItemRecord = ({ item, heading: Heading = "h3", titled = false }: {
  item: AuthoredItem; heading?: "h2" | "h3";
  /** The page title already shows the summary or name, so the record doesn't repeat it. */
  titled?: boolean;
}) => {
  const record = item as unknown as Record<string, unknown>;
  const named = isNamedBody(item);
  const summary = named ? item.name.trim() || undefined
    : typeof record.summary === "string" && record.summary.trim() ? record.summary : undefined;
  // A Skill, Template or Command says when it applies before the body that does the work.
  const reading = (named ? ["description", "body"] : readingFields)
    .filter((key) => typeof record[key] === "string" && (record[key] as string).trim());
  const fields = flatten(record)
    .filter(({ path, value }) => path[0] !== "kind" && path[0] !== "summary" && path[0] !== "level" &&
      !(named && path[0] === "name") &&
      !reading.includes(path[0]!) && !(item.kind === "rule" && ruleScopeFields.has(path[0]!)) &&
      !(item.kind === "rule" && path[0] === "body") && !isEmpty(value))
    .sort((a, b) => fieldRank(a.path) - fieldRank(b.path));
  // Long values span the grid so they wrap as text instead of squeezing into one cell.
  const wide = (value: unknown) => {
    if (typeof value === "string") return value.length > 48;
    if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) return value.join(", ").length > 48;
    return typeof value === "object";
  };
  return <div className="item-record">
    {summary && !titled && <Heading className="item-record-summary">{visibleText(summary)}</Heading>}
    {reading.map((key) => <div className="item-record-reading" key={key}>
      {(key !== "body" || !summary || named) && <p className="item-record-label">{fieldLabel([key])}</p>}
      {/* A Skill, Template or Command body is Markdown the agent reads as written, so it keeps its line breaks and indents. */}
      {named && key === "body"
        ? <SourceBlock label={`${kindNames[item.kind]} body`}>{visibleText(item.body, true)}</SourceBlock>
        : <p className="reading-text">{visibleText(record[key] as string, true)}</p>}
    </div>)}
    {item.kind === "rule" && !item.body.trim() && <p className="muted">No body. This Should switches off its slot.</p>}
    <dl className="item-record-fields">
      {item.kind === "rule" && <>
        <div><dt>Level</dt><dd>{levelName(item.level)}</dd></div>
        <div data-wide={scopeSummary(item).length > 48 || undefined}><dt>Applies to</dt><dd>{visibleText(scopeSummary(item))}</dd></div>
      </>}
      {fields.map((field) => <div key={JSON.stringify(field.path)} data-wide={wide(field.value) || undefined}>
        <dt>{fieldLabel(field.path, item.kind)}</dt><dd><FieldValue {...field} kind={item.kind} /></dd>
      </div>)}
    </dl>
  </div>;
};
