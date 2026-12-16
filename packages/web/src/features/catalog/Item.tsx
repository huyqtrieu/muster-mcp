import { ArrowLeft, ChevronLeft, ChevronRight, History } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { canAuthor, isActor, itemPath } from "../../shared/api/authoring.ts";
import type { Draft, Identity, ItemDetail, ItemVersion, SavedDraft } from "../../shared/api/authoring.ts";
import { Diagnostics } from "../../shared/standards/diagnostics.tsx";
import { ItemRecord, itemTitle } from "../../shared/standards/item-record.tsx";
import { changeTitleFor } from "../../shared/standards/change-title.ts";
import { kindIcons } from "../../shared/standards/kind-icons.ts";
import { HistorySwitch, StateStrip } from "../../shared/standards/version-state.tsx";
import { versionCopy } from "../../shared/standards/version-copy.ts";
import { DraftEditor } from "./editor/DraftEditor.tsx";
import { Badge } from "../../shared/ui/primitives.tsx";
import { links } from "../../app/routes.ts";
import type { CatalogFilters } from "../../app/routes.ts";
import { ProjectUsage } from "./ProjectUsage.tsx";
import { DeliveredWith, hasLinks, isLinkable, UsedBy } from "./LinkedStandards.tsx";
import { SubmitDraft } from "./SubmitDraft.tsx";
import { displayDate, visibleText } from "../../shared/text.ts";
import { DetailHeading } from "../../shared/ui/page-heading.tsx";
import { Empty, Failure, isNotFound, NotFound } from "../../shared/ui/feedback.tsx";
import { ItemSkeleton, VersionSkeleton } from "../../shared/ui/skeletons.tsx";
import { JsonSource, SourceDisclosure } from "../../shared/ui/source.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { VersionHistory } from "./VersionHistory.tsx";

type OnSaved = (result: SavedDraft, previous: Draft) => void;
type OnApproved = (key: string, version: number) => void;

/** Where the list, as filtered, goes before and after this item. */
export type Neighbors = { previous?: string; next?: string };

export const Item = ({ itemKey, identity, mcpConnect, filters, neighbors, onSaved, onApproved }: {
  itemKey: string; identity: Identity; mcpConnect: boolean; filters: CatalogFilters; neighbors: Neighbors;
  onSaved: OnSaved; onApproved: OnApproved;
}) => {
  const { state, reload } = useResource<ItemDetail>(itemPath(itemKey));
  return <>
    <div className="detail-nav">
      <a className="detail-link back-link" href={links.catalog(filters)}><ArrowLeft size={15} aria-hidden="true" />Back to the Library</a>
      {(neighbors.previous || neighbors.next) && <nav className="detail-pager" aria-label="Library items in this list">
        {neighbors.previous && <a className="detail-link" href={neighbors.previous}><ChevronLeft size={15} aria-hidden="true" />Previous</a>}
        {neighbors.next && <a className="detail-link" href={neighbors.next}>Next<ChevronRight size={15} aria-hidden="true" /></a>}
      </nav>}
    </div>
    {"loading" in state ? <ItemSkeleton /> : "error" in state
      ? isNotFound(state.error)
        ? <NotFound what={<>No standard has the key <code>{visibleText(itemKey)}</code>.</>}>
          <p><a href={links.catalog(filters)}>Browse library</a> or check the link you followed.</p>
        </NotFound>
        : <Failure error={state.error} retry={reload} />
      : <ItemWorkspace item={state.data} identity={identity} mcpConnect={mcpConnect} filters={filters} reload={reload}
        onSaved={onSaved} onApproved={onApproved} />}
  </>;
};

/** The draft source for someone who can read but not edit this item, or the version history in its place. */
const ReadOnlyWorkspace = ({ history, showHistory, historySwitch, children }: {
  history: ReactNode; showHistory: boolean; historySwitch: ReactNode; children: ReactNode;
}) =>
  <div className="panel flex min-w-0 flex-col">
    <div className="history-row">{historySwitch}</div>
    {showHistory ? history : children}
  </div>;

const ItemWorkspace = ({ item, identity, mcpConnect, filters, reload, onSaved, onApproved }: {
  item: ItemDetail; identity: Identity; mcpConnect: boolean; filters: CatalogFilters; reload: () => void;
  onSaved: OnSaved; onApproved: OnApproved;
}) => {
  const [saved, setSaved] = useState<SavedDraft>();
  const [versions, setVersions] = useState(item.versions);
  const [review, setReview] = useState(item.review);
  const [approved, setApproved] = useState(item.approved);
  const [showHistory, setShowHistory] = useState(false);
  // What the draft, with unsaved edits, changes from the approved version; the editor reports it as you type.
  const [changedFields, setChangedFields] = useState<string[]>();
  const historyId = useId();
  const draft = saved?.draft ?? item.draft;
  const pending = draft !== null && draft.version !== approved?.version ? draft : null;
  const editable = canAuthor(identity);
  const activeReview = pending && review?.version === pending.version ? review : null;
  const ownsDraft = pending !== null && isActor(identity, pending.author);
  const canSubmit = editable && ownsDraft && !activeReview;
  const historySwitch = <HistorySwitch count={versions.length} open={showHistory} controls={historyId}
    onToggle={() => setShowHistory((open) => !open)} />;
  const history = <div id={historyId}><VersionHistory itemKey={item.key} filters={filters}
    versions={[...versions].sort((a, b) => b.version - a.version)}
    approved={approved?.version} pending={pending?.version} /></div>;
  const savedContent = draft?.item ?? approved?.item;
  const summary = savedContent && itemTitle(savedContent);
  // Skills, Templates, Fixtures and Workflows never affect rule selection, so there is nothing to preview for them.
  const previewable = ["rule", "agent", "stack", "kit", "project", "settings"].includes(item.kind);
  // What agents get with a Skill, Command or Agent Profile: its approved version's links, and a saved draft's when they
  // differ. An item that can be linked always lists what links it, so the rail holds its place while that loads.
  const delivered = hasLinks(approved?.item) || hasLinks(pending?.item);
  const usage = item.kind === "project" || delivered || isLinkable(item.kind);
  const editing = !!draft && editable;
  // What saving does here, said once in the plum cell beside the draft it is about.
  const note = !editing ? pending && <>Draft by {visibleText(pending.author)}.</>
    : !pending ? `You’re editing approved v${draft.version}. Saving creates draft v${draft.version + 1} for review.`
    : activeReview ? `Saving edits here creates v${pending.version + 1}, which isn’t part of that review.`
    : ownsDraft ? `You’re editing draft v${pending.version}. Saving creates v${pending.version + 1}.`
    : <>Draft v{pending.version} is by {visibleText(pending.author)}. If you save, you author v{pending.version + 1} and can submit
      it yourself. Only the author of the saved draft can submit it for review.</>;
  return <>
    <DetailHeading title={visibleText(summary || item.id)} icon={kindIcons[item.kind]}
      identity={summary && summary !== item.id ? visibleText(item.id) : undefined} />
    <div className={["item-layout", usage && "has-usage", (usage || canSubmit) && "has-rail"].filter(Boolean).join(" ")}>
    {/* The two states are live, so an approval or a review found after submitting is announced. */}
    <div className="item-status">
      <StateStrip live
        approved={approved ? {
          version: approved.version, href: links.version(item.key, approved.version, filters),
          summary: mcpConnect ? "Through MCP, for members with a token." : "This server doesn’t serve MCP.",
        } : undefined}
        proposed={pending ? {
          version: pending.version, inReview: !!activeReview,
          changeHref: activeReview ? links.change(activeReview.changeId) : undefined,
        } : undefined}
        changedFields={approved ? changedFields : undefined} note={note}
        actions={previewable && <a className="detail-link" href={links.preview({
          with: item.key,
          ...(item.kind === "agent" ? { role: item.id } : item.kind === "project" ? { project: item.id }
            : savedContent?.kind === "rule" && savedContent.when.projects?.length === 1 ? { project: savedContent.when.projects[0] } : {}),
        })}>Preview where this applies</a>} />
    </div>
    <div className="item-main">
    {editing
      ? <DraftEditor key={draft.etag} approved={approved ?? undefined} initial={draft.item} existing={{ key: item.key, etag: draft.etag }}
        justSaved={saved?.draft.etag === draft.etag}
        history={history} historySwitch={historySwitch} showHistory={showHistory} onShowHistory={setShowHistory}
        onChangedFields={setChangedFields} saveWarnings={saved && <Diagnostics entries={saved.warnings} title="Save warnings" />}
        onReload={reload} onSaved={(result) => {
          setSaved(result);
          setVersions((current) => [result.draft, ...current.filter((entry) => entry.version !== result.draft.version)]);
          onSaved(result, draft);
        }} />
      : <ReadOnlyWorkspace history={history} showHistory={showHistory} historySwitch={historySwitch}>
        {draft ? <JsonSource value={draft.item} label="Draft source" /> : <Empty>No saved draft is available to edit.</Empty>}
      </ReadOnlyWorkspace>}
    </div>
    {usage && <div className="item-usage">
      {item.kind === "project" && <ProjectUsage projectId={item.id} />}
      {delivered && <DeliveredWith kind={item.kind} approved={approved?.item}
        draft={pending ? { item: pending.item, version: pending.version, own: ownsDraft } : undefined} />}
      {isLinkable(item.kind) && <UsedBy itemKey={item.key} kind={item.kind} />}
    </div>}
    {canSubmit && <div className="item-submit"><SubmitDraft key={pending.etag} itemKey={item.key} draft={pending}
      suggestedTitle={changeTitleFor(pending.item, approved !== null)}
      onReviewFound={(found) => setReview((current) => current && current.version > found.version ? current : found)}
      onApproved={(found) => {
        setApproved((current) => current && current.version > found.version ? current : found);
        onApproved(item.key, found.version);
      }} /></div>}
    </div>
  </>;
};

/** Which version this is: the approved one reaching agents, the draft proposed, or one either has replaced. */
const VersionKicker = ({ version, approved, draft }: { version: number; approved?: number; draft?: number }) => {
  const isDraft = draft === version && version !== approved;
  return <p className="detail-kicker">
    <span>{versionCopy.version(version)}</span>
    {version === approved ? <><Badge variant="success">{versionCopy.approvedBadge(version)}</Badge><span>{versionCopy.approvedHeading}</span></>
      : isDraft ? <><Badge variant="warning">{versionCopy.draftBadge(version)}</Badge><span>{versionCopy.proposedHeading}</span></>
      : approved !== undefined || draft !== undefined ? <Badge variant="outline">{versionCopy.superseded}</Badge> : null}
  </p>;
};

export const Version = ({ itemKey, version, filters }: { itemKey: string; version: number; filters: CatalogFilters }) => {
  const { state, reload } = useResource<ItemVersion>(`${itemPath(itemKey)}/versions/${version}`);
  // The item says which version is approved and which is the draft; the page still works without it.
  const { state: itemState } = useResource<ItemDetail>(itemPath(itemKey));
  const detail = "data" in itemState ? itemState.data : undefined;
  const id = itemKey.slice(itemKey.indexOf(":") + 1);
  const title = "data" in state ? itemTitle(state.data.item) : null;
  const approved = detail?.approved?.version;
  return <>
    <div><a className="detail-link back-link" href={links.item(itemKey, filters)}><ArrowLeft size={15} aria-hidden="true" />Back to {visibleText(id)}</a></div>
    <DetailHeading title={visibleText(title || id)} identity={visibleText(itemKey)} icon={History}
      kicker={<VersionKicker version={version} approved={approved} draft={detail?.draft?.version} />}
      meta={approved !== undefined && approved !== version &&
        <a className="detail-link" href={links.version(itemKey, approved, filters)}>{versionCopy.viewApprovedVersion(approved)}</a>} />
    {"loading" in state ? <VersionSkeleton /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
      <section className="panel version-card" aria-label="Saved version">
        <dl className="version-strip">
          <div><dt>Author</dt><dd>{visibleText(state.data.author)}</dd></div>
          <div><dt>Saved</dt><dd><time dateTime={state.data.createdAt}>{displayDate(state.data.createdAt)}</time></dd></div>
          <div><dt>Digest</dt><dd><code>{visibleText(state.data.digest)}</code></dd></div>
        </dl>
        <ItemRecord item={state.data.item} heading="h2" titled />
        <SourceDisclosure label="View JSON"><JsonSource value={state.data.item} label="Saved version source" /></SourceDisclosure>
      </section>}
  </>;
};
