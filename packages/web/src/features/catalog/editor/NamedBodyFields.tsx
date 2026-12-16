import { useId, useState, type CSSProperties, type ReactNode } from "react";
import type { AuthoredItem } from "@std/core";
import { kindNames } from "../../../shared/api/authoring.ts";
import { TextField } from "../../../shared/ui/fields.tsx";
import { Input } from "../../../shared/ui/primitives.tsx";

/** Skills, Templates and Commands share one shape: a name, an ID, a description and a Markdown body (a Command adds an argument hint). */
export type NamedBodyItem = Extract<AuthoredItem, { kind: "skill" | "template" | "command" }>;
export type NamedBodyCopy = {
  intro: string;
  namePlaceholder: string;
  idPlaceholder: string;
  descriptionHint: string;
  descriptionPlaceholder: string;
  bodyHint: string;
  bodyPlaceholder: string;
  /** The body field's label; "Body" when absent. */
  bodyLabel?: string;
  /** Commands only: the line a client shows after the command name. */
  argumentHint?: { hint: string; placeholder: string };
};

const bodyLimit = 20000;
const idLimit = 64;
const bodyLines = 12;
const number = new Intl.NumberFormat("en-US");

/** The ID a name suggests: lowercase words joined by single hyphens, the only form a Skill or Template ID takes. */
const idFromName = (name: string) => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^a-z0-9]+/gu, "-").slice(0, idLimit).replace(/^-+|-+$/gu, "");

export const NamedBodyFields = <Item extends NamedBodyItem>({ item, setItem, locked, copy, children }: {
  item: Item; setItem: (item: Item) => void; locked: boolean; copy: NamedBodyCopy;
  /** Fields that follow the body, such as the standards a Skill or Command links. */
  children?: ReactNode;
}) => {
  // The ID follows the name on a new draft until the author types their own; clearing it hands it back to the name.
  const [idFollowsName, setIdFollowsName] = useState(() => !locked && (item.id === "" || item.id === idFromName(item.name)));
  const field = useId();
  const length = Array.from(item.body).length;
  const over = length > bodyLimit;
  const kind = kindNames[item.kind];
  const sizing: CSSProperties & { "--field-min-lines": number } = { "--field-min-lines": bodyLines };
  return <section className="flow" aria-label={`${kind} content`}>
    <div className="form-section-title"><h2>{kind} content</h2><p>{copy.intro}</p></div>
    <TextField label="Name" value={item.name} placeholder={copy.namePlaceholder}
      onChange={(name) => setItem({ ...item, name, ...(idFollowsName ? { id: idFromName(name) } : {}) })} />
    {!locked && <div className="field">
      <label htmlFor={`${field}-id`}>ID</label>
      <Input id={`${field}-id`} className="font-mono" value={item.id} placeholder={copy.idPlaceholder}
        spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-describedby={`${field}-id-hint`}
        onChange={(event) => {
          setIdFollowsName(event.target.value === "");
          setItem({ ...item, id: event.target.value });
        }} />
      <small id={`${field}-id-hint`}>
        Filled in from the name until you edit it. Use lowercase words joined by hyphens. It can’t change after the first save.
      </small>
    </div>}
    <TextField label="Description" value={item.description} rows={2} grow placeholder={copy.descriptionPlaceholder}
      hint={copy.descriptionHint} onChange={(description) => setItem({ ...item, description })} />
    {item.kind === "command" && copy.argumentHint && <TextField label="Argument hint" value={item.argument_hint ?? ""} mono
      placeholder={copy.argumentHint.placeholder} hint={copy.argumentHint.hint}
      onChange={(hint) => {
        const { argument_hint: _previous, ...rest } = item;
        setItem((hint === "" ? rest : { ...rest, argument_hint: hint }) as Item);
      }} />}
    <div className="field">
      <label htmlFor={`${field}-body`}>{copy.bodyLabel ?? "Body"}</label>
      <textarea id={`${field}-body`} className="field-grow source-input" rows={bodyLines} style={sizing} value={item.body}
        placeholder={copy.bodyPlaceholder} spellCheck={false} autoCapitalize="off" autoCorrect="off"
        aria-invalid={over || undefined} aria-describedby={`${field}-body-hint ${field}-body-count`}
        onChange={(event) => setItem({ ...item, body: event.target.value })} />
      <small id={`${field}-body-hint`}>{copy.bodyHint}</small>
      <small id={`${field}-body-count`} className="field-count" data-over={over || undefined}>
        {number.format(length)} / {number.format(bodyLimit)} characters
      </small>
    </div>
    {children}
  </section>;
};
