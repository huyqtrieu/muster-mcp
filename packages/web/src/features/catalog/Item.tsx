import { useState } from "react";
import { ArrowLeft, BookOpen, FileText, FolderKanban, History, PencilLine, Send, ShieldCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { canAuthor, isActor, itemPath, kindNames } from "../../shared/api/authoring.ts";
import type { Draft, Identity, ItemDetail, ItemVersion, Kind, SavedDraft } from "../../shared/api/authoring.ts";
import { Diagnostics } from "../../shared/standards/diagnostics.tsx";
import { DraftEditor } from "./editor/DraftEditor.tsx";
import { Badge, Tabs, TabsList, TabsPanel, TabsTrigger } from "../../shared/ui/primitives.tsx";
import { links } from "../../app/routes.ts";
import type { CatalogFilters } from "../../app/routes.ts";
import { SubmitDraft } from "./SubmitDraft.tsx";
import { visibleText } from "../../shared/text.ts";
import { DetailHeading } from "../../shared/ui/page-heading.tsx";
import { Empty, Failure, Loading } from "../../shared/ui/feedback.tsx";
import { JsonSource, SourceDisclosure, VersionMeta } from "../../shared/ui/source.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { VersionHistory } from "./VersionHistory.tsx";

const itemIcons: Partial<Record<Kind, LucideIcon>> = { rule: BookOpen, agent: ShieldCheck, project: FolderKanban };
type OnSaved = (result: SavedDraft, previous: Draft) => void;

export const Item = ({ itemKey, identity, filters, onSaved }: {
  itemKey: string; identity: Identity; filters: CatalogFilters; onSaved: OnSaved;
}) => {
  const { state, reload } = useResource<ItemDetail>(itemPath(itemKey));
  const catalog = filters.kind === "settings" ? "Settings" : filters.kind ? `${kindNames[filters.kind]}s` : "Standards";
  return <>
    <div><a className="detail-link" href={links.catalog(filters)}><ArrowLeft size={15} aria-hidden="true" />Back to {catalog}</a></div>
    {"loading" in state ? <Loading what="item" /> : "error" in state
      ? <Failure error={state.error} retry={reload} />
      : <ItemWorkspace item={state.data} identity={identity} filters={filters} reload={reload} onSaved={onSaved} />}
  </>;
};

const ItemWorkspace = ({ item, identity, filters, reload, onSaved }: {
  item: ItemDetail; identity: Identity; filters: CatalogFilters; reload: () => void; onSaved: OnSaved;
}) => {
  const [saved, setSaved] = useState<SavedDraft>();
  const [versions, setVersions] = useState(item.versions);
  const draft = saved?.draft ?? item.draft;
  const approved = item.approved;
  const pending = draft !== null && draft.version !== approved?.version ? draft : null;
  const editable = canAuthor(identity);
  const canSubmit = pending !== null && editable && isActor(identity, pending.author);
  const Icon = itemIcons[item.kind] ?? FileText;
  const history = <VersionHistory itemKey={item.key} filters={filters}
    versions={[...versions].sort((a, b) => b.version - a.version)}
    approved={approved?.version} pending={pending?.version} />;
  const savedContent = draft?.item ?? approved?.item;
  const summary = savedContent?.kind === "rule" ? savedContent.summary.trim() : "";
  return <>
    <DetailHeading title={visibleText(summary || item.id)} label={kindNames[item.kind]} icon={Icon} compact
      identity={summary && summary !== item.id ? visibleText(item.id) : undefined} badges={<>
        {pending && <Badge variant="draft">Draft v{pending.version}</Badge>}
        <Badge variant={approved ? "approved" : "secondary"}>{approved ? `Approved v${approved.version}` : "Not approved"}</Badge>
      </>}>
      {pending && editable && !canSubmit && <p className="muted text-sm">Only the author of the saved draft can submit it for review.</p>}
    </DetailHeading>
    {saved && <div className="notice" role="status">Draft v{saved.draft.version} saved.</div>}
    {saved && <Diagnostics entries={saved.warnings} title="Save warnings" />}
    {draft && editable
      ? <DraftEditor key={draft.etag} initial={draft.item} existing={{ key: item.key, etag: draft.etag }}
        history={history} afterEditor={canSubmit && <SubmitDraft itemKey={item.key} draft={pending} />}
        onReload={reload} onSaved={(result) => {
          setSaved(result);
          setVersions((current) => [result.draft, ...current.filter((entry) => entry.version !== result.draft.version)]);
          onSaved(result, draft);
        }} />
      : <Tabs defaultValue="editor" className="panel">
        <TabsList aria-label="Configuration workspace">
          <TabsTrigger value="editor"><PencilLine aria-hidden="true" />Editor</TabsTrigger>
          <TabsTrigger value="history"><History aria-hidden="true" />History</TabsTrigger>
        </TabsList>
        <TabsPanel value="editor" className="editor-tab">
          {draft ? <JsonSource value={draft.item} label="Draft source" /> : <Empty>No saved draft is available to edit.</Empty>}
        </TabsPanel>
        <TabsPanel value="history" className="editor-tab">{history}</TabsPanel>
      </Tabs>}
  </>;
};

export const Version = ({ itemKey, version, filters }: { itemKey: string; version: number; filters: CatalogFilters }) => {
  const { state, reload } = useResource<ItemVersion>(`${itemPath(itemKey)}/versions/${version}`);
  return <>
    <div><a className="detail-link" href={links.item(itemKey, filters)}><ArrowLeft size={15} aria-hidden="true" />Back to item</a></div>
    <DetailHeading title={`Version ${version}`} label={visibleText(itemKey)} icon={History} />
    {"loading" in state ? <Loading what="version" /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
      <section className="panel flow" aria-label="Saved version">
        {state.data.item.kind === "rule" && <div className="form-section-title">
          <h2>{visibleText(state.data.item.summary)}</h2>
          <p>{visibleText(state.data.item.body, true)}</p>
        </div>}
        <VersionMeta value={state.data} />
        <SourceDisclosure label="View JSON"><JsonSource value={state.data.item} label="Saved version source" /></SourceDisclosure>
      </section>}
  </>;
};
