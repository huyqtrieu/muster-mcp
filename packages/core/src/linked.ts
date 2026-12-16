/**
 * What a Skill, Command or Agent Profile brings with it when it is delivered: the approved Rules to follow first and the
 * output Templates it links, and for an Agent Profile its linked Skills, each with its own Rules and Templates. Links reach
 * one hop only. Only the items given are delivered; callers pass approved items only, so a link to anything else is
 * listed as missing and never fails delivery. Links never affect rule selection or Briefs.
 */

/** Any approved item a link may name; only kind and ID are read until it is rendered. */
export interface CatalogItem { kind: string; id: string }
export interface LinkedRule extends CatalogItem { kind: "rule"; level: "must" | "should"; body: string }
export interface LinkedTemplate extends CatalogItem { kind: "template"; name: string; body: string }
interface Links { rules?: readonly string[]; templates?: readonly string[] }
export interface LinkedSkill extends CatalogItem, Links { kind: "skill"; name: string; description: string; body: string }
export interface LinkingCommand extends CatalogItem, Links { kind: "command"; body: string }
export interface LinkingAgent extends CatalogItem {
  kind: "agent"; instructions: string; skills?: readonly string[]; templates?: readonly string[];
}
/** An item that links Rules, Skills or Templates. */
export type Linking = LinkedSkill | LinkingCommand | LinkingAgent;

/** The approved Rules and Templates one Skill or Command links, in authored order, and the keys of those not approved. */
export interface OwnLinks<I extends CatalogItem> {
  rules: (I & LinkedRule)[];
  templates: (I & LinkedTemplate)[];
  missing: string[];
}
/** A linked Skill with what it links in turn. */
export interface ResolvedSkill<I extends CatalogItem> extends OwnLinks<I> {
  item: I & LinkedSkill;
}
/**
 * What an item delivers. A Skill or Command has no skills. An Agent Profile has no rules of its own to deliver (its rules
 * bind it to Rules for Briefs) and lists its approved Skills with theirs. missing holds every key left out, the Agent
 * Profile's own first, then its Skills', each once.
 */
export interface ResolvedLinks<I extends CatalogItem> extends OwnLinks<I> {
  skills: ResolvedSkill<I>[];
}

/** The items of one kind with the given IDs, in that order; the key of each one not found goes to missing. */
function lookUp<I extends CatalogItem, T>(items: readonly I[], kind: string, ids: readonly string[] = [], missing: string[]): T[] {
  return ids.flatMap((id) => {
    const found = items.find((item) => item.kind === kind && item.id === id);
    if (found) return [found as unknown as T];
    missing.push(`${kind}:${id}`);
    return [];
  });
}

/** The Rules and Templates a Skill or Command links, or the Skills and Templates an Agent Profile links, without going further. */
export function ownLinks<I extends CatalogItem>(item: Linking, items: readonly I[]) {
  const missing: string[] = [];
  if (item.kind === "agent") {
    const skills = lookUp<I, I & LinkedSkill>(items, "skill", item.skills, missing);
    const templates = lookUp<I, I & LinkedTemplate>(items, "template", item.templates, missing);
    return { rules: [] as (I & LinkedRule)[], skills, templates, missing };
  }
  const rules = lookUp<I, I & LinkedRule>(items, "rule", item.rules, missing);
  const templates = lookUp<I, I & LinkedTemplate>(items, "template", item.templates, missing);
  return { rules, skills: [] as (I & LinkedSkill)[], templates, missing };
}

/** The approved items a Skill, Command or Agent Profile links, one hop deep, from the approved items given. */
export function resolveLinks<I extends CatalogItem>(item: Linking, items: readonly I[]): ResolvedLinks<I> {
  const own = ownLinks(item, items);
  const skills = own.skills.map((skill): ResolvedSkill<I> => {
    const { rules, templates, missing } = ownLinks(skill, items);
    return { item: skill, rules, templates, missing };
  });
  const missing = [...new Set([...own.missing, ...skills.flatMap((skill) => skill.missing)])];
  return { rules: own.rules, templates: own.templates, skills, missing };
}

function unique<T extends CatalogItem>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** A section: its heading and lead line, then its entries a blank line apart. */
const section = (head: string, entries: readonly string[]) => `${head}\n${entries.join("\n\n")}`;

const trimEnd = (text: string) => text.replace(/\n+$/u, "");

/**
 * The sections a delivered item ends with: the Rules to follow first, the output format and a line naming what was left
 * out, each only when it has something to say. A Template in omitTemplates is delivered alongside, so it is named by ID
 * instead of repeated.
 */
export function renderLinkSections(links: { rules: readonly LinkedRule[]; templates: readonly LinkedTemplate[]; missing: readonly string[] },
                                   options: { omitTemplates?: ReadonlySet<string> } = {}): string[] {
  const sections: string[] = [];
  if (links.rules.length) {
    sections.push(section("## Rules to follow first\nFollow these approved Rules before you start.",
      links.rules.map(({ id, level, body }) => `### ${id} (${level})\n${trimEnd(body)}`)));
  }
  if (links.templates.length) {
    const entries = links.templates.map(({ id, name, body }) => `### ${id} — ${name}\n${
      options.omitTemplates?.has(id) ? `Given with this step as template:${id}; not repeated here.` : trimEnd(body)}`);
    sections.push(section("## Output format\nWrite your output in this format.", entries));
  }
  if (links.missing.length) sections.push(`Not yet approved, so not included: ${links.missing.join(", ")}.`);
  return sections;
}

/**
 * A Skill's or Command's body, or an Agent Profile's instructions, followed by what it links: for an Agent Profile its
 * Skills, then the Rules and Templates it and its Skills link, each once. An item without links renders as its own text.
 */
export function renderDelivered(item: Linking, items: readonly CatalogItem[],
                                options: { omitTemplates?: ReadonlySet<string> } = {}): string {
  const own = item.kind === "agent" ? item.instructions : item.body;
  const links = resolveLinks(item, items);
  const sections: string[] = [];
  if (links.skills.length) {
    sections.push(section("## Skills\nUse these approved Skills when the task calls for them.",
      links.skills.map(({ item: { id, name, description, body } }) => `### ${id} — ${name}\n${description}\n\n${trimEnd(body)}`)));
  }
  sections.push(...renderLinkSections({
    rules: unique([...links.rules, ...links.skills.flatMap(({ rules }) => rules)]),
    templates: unique([...links.templates, ...links.skills.flatMap(({ templates }) => templates)]),
    missing: links.missing,
  }, options));
  return sections.length ? [trimEnd(own), ...sections].join("\n\n") : own;
}
