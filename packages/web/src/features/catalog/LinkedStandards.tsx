import { useEffect, useId, useState } from "react";
import type { AuthoredItem } from "@std/core";
import { links } from "../../app/routes.ts";
import {
  ApiError, itemPath, kindNames, request, usedByPath, type ItemDetail, type Kind, type UsedByList,
} from "../../shared/api/authoring.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { itemTitle } from "../../shared/standards/item-record.tsx";
import { versionCopy } from "../../shared/standards/version-copy.ts";
import { visibleText } from "../../shared/text.ts";
import { Failure } from "../../shared/ui/feedback.tsx";
import { Badge } from "../../shared/ui/primitives.tsx";

type LinkGroup = { label: string; kind: "rule" | "skill" | "template"; ids: readonly string[] };

/** What a Skill, Command or Agent Profile links, group by group, in the order authored; nothing for other kinds. */
export const linkGroups = (item: AuthoredItem): LinkGroup[] =>
  item.kind === "skill" || item.kind === "command" ? [
    { label: "Rules to follow first", kind: "rule", ids: item.rules ?? [] },
    { label: "Output format", kind: "template", ids: item.templates ?? [] },
  ] : item.kind === "agent" ? [
    { label: "Skills", kind: "skill", ids: item.skills ?? [] },
    { label: "Output format", kind: "template", ids: item.templates ?? [] },
  ] : [];

export const hasLinks = (item: AuthoredItem | undefined) => !!item && linkGroups(item).some(({ ids }) => ids.length > 0);

/** A linked item as the workspace has it: approved at a version, only drafted, absent, or unknown when it didn't load. */
type LinkState = { state: "approved"; version: number; title?: string } | { state: "draft"; title?: string }
  | { state: "missing" } | { state: "failed" };

const titleOf = (item: AuthoredItem | undefined) => item ? itemTitle(item) ?? undefined : undefined;

const useLinkStates = (keys: readonly string[]) => {
  const [states, setStates] = useState<{ for: string; states: Map<string, LinkState> }>();
  const signature = keys.join("\n");
  useEffect(() => {
    const controller = new AbortController();
    const found = new Map<string, LinkState>();
    void Promise.all([...new Set(keys)].map(async (key) => {
      try {
        const detail = await request<ItemDetail>(itemPath(key), { signal: controller.signal });
        found.set(key, detail.approved
          ? { state: "approved", version: detail.approved.version, title: titleOf(detail.approved.item) }
          : { state: "draft", title: titleOf(detail.draft?.item) });
      } catch (error) {
        found.set(key, error instanceof ApiError && error.status === 404 ? { state: "missing" } : { state: "failed" });
      }
    })).then(() => { if (!controller.signal.aborted) setStates({ for: signature, states: found }); });
    return () => controller.abort();
    // The signature stands for the keys, which are a new array on every render.
  }, [signature]);
  return states?.for === signature ? states.states : undefined;
};

const LinkedEntry = ({ itemKey, kind, state }: { itemKey: string; kind: Kind; state: LinkState | undefined }) => {
  const title = state && "title" in state ? state.title : undefined;
  return <li>
    <span className="linked-entry-head">
      {/* A link whose state didn't load still goes to the item, so the author can check it there. */}
      {state?.state === "approved" || state?.state === "draft" || state?.state === "failed"
        ? <a href={links.item(itemKey)}>{visibleText(title ?? itemKey)}</a> : null}
      {state?.state === "approved" && <Badge variant="success">{versionCopy.approvedBadge(state.version)}</Badge>}
      {state?.state === "draft" && <Badge variant="warning">{versionCopy.notApproved}</Badge>}
    </span>
    <span className="linked-entry-meta"><code>{visibleText(itemKey)}</code></span>
    {state?.state === "draft" && <p className="muted">Not approved yet — agents won’t get it until it is.</p>}
    {state?.state === "missing" && <p className="muted">No {kindNames[kind]} has this ID in this workspace, so agents won’t get it.</p>}
    {state?.state === "failed" && <p className="muted">Its approval state couldn’t load.</p>}
  </li>;
};

const keysOf = (item: AuthoredItem | undefined) => item ? linkGroups(item).flatMap(({ kind, ids }) => ids.map((id) => `${kind}:${id}`)) : [];

/** Whether two versions of one item link different items, or the same ones in another order. */
const linksDiffer = (a: AuthoredItem, b: AuthoredItem) =>
  JSON.stringify(linkGroups(a).map(({ ids }) => ids)) !== JSON.stringify(linkGroups(b).map(({ ids }) => ids));

/** One version's links, group by group; `lead` names the lists when more than one version's links are shown. */
const LinkGroups = ({ item, states, lead }: { item: AuthoredItem; states: Map<string, LinkState> | undefined; lead?: string }) => {
  const id = useId();
  return <>{linkGroups(item).filter(({ ids }) => ids.length > 0).map(({ label, kind, ids }) => <div key={label}>
    <h3 id={`${id}-${kind}`}>{label}</h3>
    <ul aria-labelledby={lead ? `${lead} ${id}-${kind}` : `${id}-${kind}`}>
      {ids.map((linked) => <LinkedEntry key={linked} itemKey={`${kind}:${linked}`} kind={kind} state={states?.get(`${kind}:${linked}`)} />)}
    </ul>
  </div>)}</>;
};

/**
 * What agents get with a Skill, Command or Agent Profile: the items its approved version links, each with its approval
 * state, since that is what agents get now. A pending draft that links other items says what it changes this to. Without
 * an approved version, the draft's links are shown as what agents get once it is approved.
 */
export const DeliveredWith = ({ kind, approved, draft }: {
  kind: Kind;
  approved?: AuthoredItem;
  /** The draft not yet approved; own: the person viewing wrote it. */
  draft?: { item: AuthoredItem; version: number; own: boolean };
}) => {
  const heading = useId();
  const change = useId();
  const changes = draft && approved && linksDiffer(approved, draft.item) ? draft : undefined;
  const current = approved ?? draft?.item;
  const states = useLinkStates([...keysOf(current), ...keysOf(changes?.item)]);
  if (!current) return null;
  const who = changes?.own ? "Your draft" : `Draft v${changes?.version}`;
  return <section className="linked-usage" aria-labelledby={heading}>
    <h2 id={heading} className="section-heading">What agents get with it</h2>
    <p className="muted">{!approved
      ? `Draft v${draft!.version} links these. Agents get them once it is approved.`
      : hasLinks(approved) ? `Agents get the approved version of each with this ${kindNames[kind]}, before they start.`
      : `Agents get nothing more with this ${kindNames[kind]} now.`}</p>
    <LinkGroups item={current} states={states} />
    {changes && <div className="linked-draft">
      <p id={change}><strong>{hasLinks(changes.item) ? `${who} changes this to:` : `${who} removes these links.`}</strong></p>
      <LinkGroups item={changes.item} states={states} lead={change} />
    </div>}
  </section>;
};

/** What an item of each kind can be linked by, as an empty Used by list names it; nothing links other kinds. */
const linkerNames: Partial<Record<Kind, string>> = {
  rule: "Skill or Command", template: "Skill, Command or Agent Profile", skill: "Agent Profile",
};
export const isLinkable = (kind: Kind) => kind in linkerNames;

/**
 * The Skills, Commands and Agent Profiles that deliver this item with them, drafts labelled, read with one request when the
 * page opens. Its place in the rail is held while it loads, and a failure says so with a way to try again.
 */
export const UsedBy = ({ itemKey, kind }: { itemKey: string; kind: Kind }) => {
  const heading = useId();
  const { state, reload } = useResource<UsedByList>(usedByPath(itemKey));
  const found = "data" in state ? state.data.usedBy : [];
  return <section className="linked-usage" aria-labelledby={heading} aria-busy={"loading" in state || undefined}>
    <h2 id={heading} className="section-heading">Used by</h2>
    {"loading" in state ? <p className="muted">Finding what links this {kindNames[kind]}…</p>
      : "error" in state ? <Failure error={state.error} retry={reload} fallback="What links this couldn’t load." />
      : !found.length ? <p className="muted">No {linkerNames[kind]} links this {kindNames[kind]} yet.</p>
      : <>
        <p className="muted">Agents get this {kindNames[kind]} with each of these.</p>
        {found.some((linker) => linker.in === "draft") && <p className="muted">Draft links reach agents once the draft is approved.</p>}
        <ul aria-labelledby={heading}>
          {found.map((linker) => <li key={linker.key}>
            <span className="linked-entry-head">
              <a href={links.item(linker.key)}>{visibleText(linker.title ?? linker.key)}</a>
              {linker.in === "draft"
                ? <Badge variant="warning">{versionCopy.draftBadge(linker.draftVersion!)}</Badge>
                : <Badge variant="success">{versionCopy.approvedBadge(linker.approvedVersion!)}</Badge>}
            </span>
            <span className="linked-entry-meta">{kindNames[linker.kind]} <code>{visibleText(linker.key)}</code></span>
            {linker.in === "approved" && linker.draftVersion !== linker.approvedVersion &&
              <p className="muted">Draft v{linker.draftVersion} removes this link.</p>}
          </li>)}
        </ul>
      </>}
  </section>;
};
