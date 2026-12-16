import { renderDelivered, resolveLinks, type AuthoredItem, type CatalogItem, type LinkedRule, type LinkedTemplate } from "@std/core";

/** One approved version, as MCP reads it. */
export interface ApprovedEntry { key: string; version: number; digest: string; item: AuthoredItem }

type LinkingItem = Extract<AuthoredItem, { kind: "skill" | "command" | "agent" }>;
const isLinking = (item: AuthoredItem): item is LinkingItem =>
  item.kind === "skill" || item.kind === "command" || item.kind === "agent";

/** The keys an item links directly: a Skill's or Command's Rules and Templates, an Agent Profile's Skills and Templates. */
export function linkedKeys(item: AuthoredItem): string[] {
  const keys = (kind: string, ids: readonly string[] = []) => ids.map((id) => `${kind}:${id}`);
  if (item.kind === "agent") return [...keys("skill", item.skills), ...keys("template", item.templates)];
  if (item.kind === "skill" || item.kind === "command") return [...keys("rule", item.rules), ...keys("template", item.templates)];
  return [];
}

/**
 * A Skill, Command or Agent Profile with what it brings when delivered: `linked`, the approved Rules, Templates and (for an
 * Agent Profile) Skills it links, one hop deep, with the keys not approved in `missing`; and `delivered`, the text an agent
 * follows, as every other channel renders it. `approved` holds approved versions only, at least those the item links and,
 * for an Agent Profile, those its Skills link. Other kinds are returned unchanged.
 */
export function withLinks(entry: ApprovedEntry, approved: readonly ApprovedEntry[]) {
  const { item } = entry;
  if (!isLinking(item)) return entry;
  const items = approved.map((found) => found.item);
  const versions = new Map(approved.map(({ key, version }) => [key, version]));
  const ref = ({ kind, id }: CatalogItem) => {
    const key = `${kind}:${id}`;
    return { key, version: versions.get(key)! };
  };
  const rule = (found: LinkedRule) => ({ ...ref(found), level: found.level, body: found.body });
  const template = (found: LinkedTemplate) => ({ ...ref(found), name: found.name, body: found.body });
  const links = resolveLinks(item, items);
  return {
    ...entry,
    linked: {
      rules: links.rules.map(rule),
      templates: links.templates.map(template),
      ...(item.kind === "agent" ? {
        skills: links.skills.map((skill) => ({
          ...ref(skill.item), name: skill.item.name, description: skill.item.description, body: skill.item.body,
          rules: skill.rules.map(rule), templates: skill.templates.map(template),
        })),
      } : {}),
      missing: links.missing,
    },
    delivered: renderDelivered(item, items),
  };
}
