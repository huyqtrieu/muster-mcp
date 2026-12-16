import { useId } from "react";
import type { AuthoredItem } from "@std/core";
import { kindNames } from "../../../shared/api/authoring.ts";
import { ItemChoice, useWorkspaceItems, type LinkedKind } from "../../../shared/standards/item-choice.tsx";

/** The items that link others by ID, and the fields they link with. */
export type LinkingItem = Extract<AuthoredItem, { kind: "skill" | "command" | "agent" }>;
export type LinkField = "rules" | "templates" | "skills";

/** What each link field holds and the most it takes, as core lint allows. */
const fields: Record<LinkField, { kind: LinkedKind; legend: string; hint: string; plural: string; max: number }> = {
  rules: { kind: "rule", legend: "Rules to follow first", hint: "The agent reads these before it starts the work.", plural: "Rules", max: 20 },
  templates: { kind: "template", legend: "Output format", hint: "The agent writes its output in this format.", plural: "Templates", max: 5 },
  skills: { kind: "skill", legend: "Skills", hint: "Each Skill comes with the Rules and Templates it links.", plural: "Skills", max: 10 },
};

const LinkChoice = ({ field, value, onChange }: { field: LinkField; value: string[] | undefined; onChange: (next: string[] | undefined) => void }) => {
  const { kind, legend, hint, plural, max } = fields[field];
  const options = useWorkspaceItems(kind);
  return <ItemChoice value={value} options={options} max={max} onChange={onChange} copy={{
    legend, hint,
    loading: `Loading ${plural}…`,
    failed: `${plural} couldn’t load, so only the current choices are listed.`,
    empty: `No ${plural} in this workspace yet.`,
    full: `Link at most ${max} ${plural}.`,
    unlisted: "Not in this workspace",
  }} />;
};

/**
 * The Rules, Skills and Templates agents get with this item: workspace items, drafts included, ticked by name. An empty
 * choice leaves the field out, so the draft reads as if it was never touched.
 */
export const LinkFields = <Item extends LinkingItem>({ item, setItem, links }: {
  item: Item; setItem: (item: Item) => void; links: readonly LinkField[];
}) => {
  const heading = useId();
  const update = (field: LinkField, next: string[] | undefined) => {
    const { [field]: _previous, ...rest } = item as Record<string, unknown>;
    setItem((next ? { ...rest, [field]: next } : rest) as Item);
  };
  return <section className="flow editor-section link-fields" aria-labelledby={heading}>
    <div className="flow section-intro">
      <h3 id={heading}>Delivered with this {kindNames[item.kind]}</h3>
      <p className="muted">Agents get the approved version of each, before they start.</p>
    </div>
    {links.map((field) => <LinkChoice key={field} field={field}
      value={(item as Partial<Record<LinkField, string[]>>)[field]} onChange={(next) => update(field, next)} />)}
  </section>;
};
