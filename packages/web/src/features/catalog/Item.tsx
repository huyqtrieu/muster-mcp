import { Collapsible } from "@base-ui/react/collapsible";
import { ArrowLeft, ChevronDown, History, PencilLine, Radio } from "lucide-react";
import { useState, type ReactNode } from "react";
import { canAuthor, isActor, itemPath, kindNames } from "../../shared/api/authoring.ts";
import type { Draft, Identity, ItemDetail, ItemVersion, SavedDraft } from "../../shared/api/authoring.ts";
import { Diagnostics } from "../../shared/standards/diagnostics.tsx";
import { ItemRecord, itemTitle } from "../../shared/standards/item-record.tsx";
import { kindIcons } from "../../shared/standards/kind-icons.ts";
import { DraftEditor } from "./editor/DraftEditor.tsx";
import { Badge, Button } from "../../shared/ui/primitives.tsx";
import { SmoothTab, SmoothTabList, SmoothTabPanel, SmoothTabPanels, SmoothTabs } from "../../shared/ui/smooth-tabs.tsx";
import { links } from "../../app/routes.ts";
import type { CatalogFilters } from "../../app/routes.ts";
import { SubmitDraft } from "./SubmitDraft.tsx";
import { displayDate, visibleText } from "../../shared/text.ts";
import { DetailHeading } from "../../shared/ui/page-heading.tsx";
import { Empty, Failure, isNotFound, Loading, NotFound } from "../../shared/ui/feedback.tsx";
import { JsonSource, SourceDisclosure } from "../../shared/ui/source.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { VersionHistory } from "./VersionHistory.tsx";

type OnSaved = (result: SavedDraft, previous: Draft) => void;
type OnApproved = (key: string, version: number) => void;

export const Item = ({ itemKey, identity, mcpConnect, filters, onSaved, onApproved }: {
  itemKey: string; identity: Identity; mcpConnect: boolean; filters: CatalogFilters; onSaved: OnSaved; onApproved: OnApproved;
}) => {
  const { state, reload } = useResource<ItemDetail>(itemPath(itemKey));
  return <>
    <div><a className="detail-link" href={links.catalog(filters)}><ArrowLeft size={15} aria-hidden="true" />Back to standards</a></div>
    {"loading" in state ? <Loading what="item" /> : "error" in state
      ? isNotFound(state.error)
        ? <NotFound what={<>No standard has the key <code>{visibleText(itemKey)}</code>.</>}>
          <p><a href={links.catalog(filters)}>Browse standards</a> or check the link you followed.</p>
        </NotFound>
        : <Failure error={state.error} retry={reload} />
      : <ItemWorkspace item={state.data} identity={identity} mcpConnect={mcpConnect} filters={filters} reload={reload}
        onSaved={onSaved} onApproved={onApproved} />}
  </>;
};

/** The draft source and version history for someone who can read but not edit this item. */
const ReadOnlyWorkspace = ({ history, children }: { history: ReactNode; children: ReactNode }) => {
  const [tab, setTab] = useState<"editor" | "history">("editor");
  return <div className="panel flex min-w-0 flex-col">
    <SmoothTabs value={tab} onValueChange={setTab}>
      <SmoothTabList aria-label="Configuration workspace">
        <SmoothTab value="editor"><PencilLine aria-hidden="true" />Editor</SmoothTab>
        <SmoothTab value="history"><History aria-hidden="true" />History</SmoothTab>
      </SmoothTabList>
      <SmoothTabPanels>
        <SmoothTabPanel value="editor" className="editor-tab">{children}</SmoothTabPanel>
        <SmoothTabPanel value="history" className="editor-tab">{history}</SmoothTabPanel>
      </SmoothTabPanels>
    </SmoothTabs>
  </div>;
};

/** What agents receive today, folded to one line above the editor so the draft stays the primary area. */
const ApprovedView = ({ approved }: { approved: ItemVersion }) => {
  const summary = itemTitle(approved.item);
  return <section className="approved-view" aria-labelledby="approved-heading">
    <Collapsible.Root className="approved-view-fold">
      <div className="approved-view-head">
        <h2 id="approved-heading">Approved v{approved.version}<span className="heading-aside">What agents receive today</span></h2>
        {summary && <p className="approved-view-preview" title={visibleText(summary)}>{visibleText(summary)}</p>}
        <Collapsible.Trigger render={<Button type="button" variant="ghost" />}>
          View approved text<ChevronDown className="disclosure-arrow" aria-hidden="true" />
        </Collapsible.Trigger>
      </div>
      <Collapsible.Panel className="approved-view-panel"><ItemRecord item={approved.item} /></Collapsible.Panel>
    </Collapsible.Root>
  </section>;
};

const ItemWorkspace = ({ item, identity, mcpConnect, filters, reload, onSaved, onApproved }: {
  item: ItemDetail; identity: Identity; mcpConnect: boolean; filters: CatalogFilters; reload: () => void;
  onSaved: OnSaved; onApproved: OnApproved;
}) => {
  const [saved, setSaved] = useState<SavedDraft>();
  const [versions, setVersions] = useState(item.versions);
  const [review, setReview] = useState(item.review);
  const [approved, setApproved] = useState(item.approved);
  const draft = saved?.draft ?? item.draft;
  const pending = draft !== null && draft.version !== approved?.version ? draft : null;
  const editable = canAuthor(identity);
  const activeReview = pending && review?.version === pending.version ? review : null;
  const ownsDraft = pending !== null && isActor(identity, pending.author);
  const canSubmit = editable && ownsDraft && !activeReview;
  const history = <VersionHistory itemKey={item.key} filters={filters}
    versions={[...versions].sort((a, b) => b.version - a.version)}
    approved={approved?.version} pending={pending?.version} />;
  const savedContent = draft?.item ?? approved?.item;
  const summary = savedContent && itemTitle(savedContent);
  return <>
    <DetailHeading title={visibleText(summary || item.id)} label={kindNames[item.kind]} icon={kindIcons[item.kind]}
      identity={summary && summary !== item.id ? visibleText(item.id) : undefined} badges={<>
        {pending && <Badge variant="draft">Draft v{pending.version}</Badge>}
        <span role="status"><Badge variant={approved ? "approved" : "secondary"}>
          {approved ? `Approved v${approved.version}` : "Not approved"}
        </Badge></span>
        <span className={activeReview ? "inline-flex" : "sr-only"} role="status">
          {activeReview && <a className="detail-link" href={links.change(activeReview.changeId)}>In review</a>}
        </span>
      </>} />
    <div className="item-layout">
    <section className="item-status" aria-labelledby="item-status-heading">
      <h2 id="item-status-heading" className="section-heading"><Radio size={16} aria-hidden="true" />Status</h2>
      <dl className="item-facts">
        <div><dt>Reaches agents</dt><dd>{approved
          ? mcpConnect ? `Approved v${approved.version}, through MCP for members with a token` : `Approved v${approved.version}; this server doesn’t serve MCP`
          : "Nothing yet. A review must approve a version first."}</dd></div>
        {pending && <div><dt>Draft by</dt><dd>{visibleText(pending.author)}</dd></div>}      </dl>
      {pending && editable && !activeReview && !ownsDraft && <p className="muted">Only the author of the saved draft can submit it for review.</p>}
    </section>
    <div className="item-main">
    {activeReview && pending && <div className="notice warning" role="note">
      Draft v{pending.version} is in review. <a href={links.change(activeReview.changeId)}>Open the Change</a>.
      {editable && <> Saving edits here creates v{pending.version + 1}, which isn’t part of that review.</>}
    </div>}
    {pending && approved && <ApprovedView approved={approved} />}
    {saved && <div className="notice" role="status">Draft v{saved.draft.version} saved.</div>}
    {saved && <Diagnostics entries={saved.warnings} title="Save warnings" />}
    {draft && editable
      ? <DraftEditor key={draft.etag} initial={draft.item} existing={{ key: item.key, etag: draft.etag }}
        justSaved={saved?.draft.etag === draft.etag}
        history={history}
        saveNote={pending
          ? ownsDraft ? `You’re editing draft v${pending.version}. Saving creates v${pending.version + 1}.`
            : `Draft v${pending.version} is by ${visibleText(pending.author)}. If you save, you author v${pending.version + 1} and can submit it yourself.`
          : `You’re editing approved v${draft.version}. Saving creates draft v${draft.version + 1} for review.`}
        onReload={reload} onSaved={(result) => {
          setSaved(result);
          setVersions((current) => [result.draft, ...current.filter((entry) => entry.version !== result.draft.version)]);
          onSaved(result, draft);
        }} />
      : <ReadOnlyWorkspace history={history}>
        {draft ? <JsonSource value={draft.item} label="Draft source" /> : <Empty>No saved draft is available to edit.</Empty>}
      </ReadOnlyWorkspace>}
    </div>
    {canSubmit && <div className="item-submit"><SubmitDraft itemKey={item.key} draft={pending}
      onReviewFound={(found) => setReview((current) => current && current.version > found.version ? current : found)}
      onApproved={(found) => {
        setApproved((current) => current && current.version > found.version ? current : found);
        onApproved(item.key, found.version);
      }} /></div>}
    </div>
  </>;
};

export const Version = ({ itemKey, version, filters }: { itemKey: string; version: number; filters: CatalogFilters }) => {
  const { state, reload } = useResource<ItemVersion>(`${itemPath(itemKey)}/versions/${version}`);
  const saved = "data" in state ? state.data : undefined;
  return <>
    <div><a className="detail-link" href={links.item(itemKey, filters)}><ArrowLeft size={15} aria-hidden="true" />Back to {visibleText(itemKey.slice(itemKey.indexOf(":") + 1))}</a></div>
    <DetailHeading title={`Version ${version}`} identity={visibleText(itemKey)} icon={History}
      label={saved ? kindNames[saved.item.kind] : undefined} />
    {"loading" in state ? <Loading what="version" /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
      <section className="panel version-card" aria-label="Saved version">
        <dl className="version-strip">
          <div><dt>Author</dt><dd>{visibleText(state.data.author)}</dd></div>
          <div><dt>Saved</dt><dd><time dateTime={state.data.createdAt}>{displayDate(state.data.createdAt)}</time></dd></div>
          <div><dt>Digest</dt><dd><code>{visibleText(state.data.digest)}</code></dd></div>
        </dl>
        <ItemRecord item={state.data.item} heading="h2" />
        <SourceDisclosure label="View JSON"><JsonSource value={state.data.item} label="Saved version source" /></SourceDisclosure>
      </section>}
  </>;
};
