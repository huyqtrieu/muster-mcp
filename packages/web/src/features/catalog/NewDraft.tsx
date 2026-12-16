import { AlertDialog } from "@base-ui/react/alert-dialog";
import type { AuthoredItem } from "@std/core";
import { ArrowLeft } from "lucide-react";
import { useId, useRef, useState } from "react";
import { newDraftKindOptions, type Identity, type Kind, type SavedDraft } from "../../shared/api/authoring.ts";
import { Diagnostics } from "../../shared/standards/diagnostics.tsx";
import { DraftEditor, type DraftEditorHandle } from "./editor/DraftEditor.tsx";
import { blankStarterKinds, starterItem } from "./examples.ts";
import { links } from "../../app/routes.ts";
import { Button, buttonVariants, ChoiceSelect } from "../../shared/ui/primitives.tsx";
import { SmoothTab, SmoothTabList, SmoothTabs } from "../../shared/ui/smooth-tabs.tsx";
import { kindIcons } from "../../shared/standards/kind-icons.ts";
import { visibleText } from "../../shared/text.ts";
import { DetailHeading } from "../../shared/ui/page-heading.tsx";

const kindDescriptions: Record<Kind, string> = {
  rule: "Guidance an agent follows when the scope matches.",
  agent: "Standing instructions and definition of done for a Role.",
  project: "Identifies a repository and records its commands.",
  stack: "Detects a technology from files in a repository.",
  kit: "Files that travel with guidance, such as templates or checklists.",
  settings: "Workspace-wide settings, such as the task vocabulary.",
  fixture: "An expected Rule selection used to test the standards.",
  workflow: "Ordered agent steps across clients, with bounded review loops.",
  skill: "Teaches agents how to do a kind of work.",
  template: "The format of what an agent writes.",
  command: "A prompt an agent runs by name, like /review-pr.",
};

// The kinds people draft most get a segment each; the rest sit behind "More kinds", the tray's last segment.
const trayKinds = ["rule", "project", "agent"] as const satisfies readonly Kind[];
type TrayKind = (typeof trayKinds)[number];
const isTrayKind = (kind: Kind): kind is TrayKind => (trayKinds as readonly Kind[]).includes(kind);
const kindLabel = (kind: Kind) => newDraftKindOptions.find((option) => option.value === kind)?.label ?? kind;
const moreDraftKinds = newDraftKindOptions.filter((option) => !isTrayKind(option.value));

export const NewDraft = ({ identity }: { identity: Identity }) => {
  const [{ starter, saved }, setDraft] = useState<{ starter: AuthoredItem; saved?: SavedDraft }>(() => ({
    starter: starterItem("rule", identity.email),
  }));
  const [pendingKind, setPendingKind] = useState<Kind>();
  const editor = useRef<DraftEditorHandle>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  const trayLabel = useId();
  const more = isTrayKind(starter.kind) ? null : starter.kind;

  const replaceEditor = (kind: Kind) => setDraft({ starter: starterItem(kind, identity.email) });
  const chooseKind = (kind: Kind) => {
    if (kind === starter.kind) return;
    if (editor.current?.hasUnsavedChanges()) setPendingKind(kind);
    else replaceEditor(kind);
  };
  const discardAndSwitch = () => {
    if (!pendingKind) return;
    replaceEditor(pendingKind);
    setPendingKind(undefined);
  };

  return <div className="new-draft-workspace flow">
    <div><a className="detail-link back-link" href={links.library}><ArrowLeft size={15} aria-hidden="true" />Back to the Library</a></div>
    <DetailHeading title="New draft" icon={kindIcons[starter.kind]} />
    {!saved && <div className="kind-picker" ref={tray}>
      <p id={trayLabel} className="kind-picker-label">What are you drafting?</p>
      <div className="kind-tray">
        <SmoothTabs kind="radio" value={more ? null : starter.kind} onValueChange={chooseKind}>
          <SmoothTabList variant="segments" aria-labelledby={trayLabel} aria-describedby="draft-kind-hint">
            {trayKinds.map((kind) => <SmoothTab key={kind} value={kind}>{kindLabel(kind)}</SmoothTab>)}
          </SmoothTabList>
        </SmoothTabs>
        <div className="kind-more" data-selected={more ? "" : undefined}>
          <ChoiceSelect label="More kinds" placeholder="More kinds" value={more} options={moreDraftKinds}
            descriptionId="draft-kind-hint" onValueChange={chooseKind} />
        </div>
      </div>
      <p className="kind-hint">
        {kindDescriptions[starter.kind]}{!blankStarterKinds.has(starter.kind) && " The fields start with example values; replace them before saving."}
      </p>
      <span id="draft-kind-hint" className="sr-only">Switching kind loads a new starter. You’ll be asked before discarding unsaved changes.</span>
    </div>}
    {saved ? <section className="panel flow" aria-labelledby="saved-heading">
      <p className="notice" role="status">Draft v{saved.draft.version} saved.</p>
      <h2 id="saved-heading">Next: submit <code>{visibleText(saved.key)}</code> for review</h2>
      <p className="muted">Nothing reaches agents until another maintainer or admin approves it. Open the draft to keep editing or to submit it.</p>
      <Diagnostics entries={saved.warnings} title="Save warnings" />
      <div className="actions">
        <a className={buttonVariants()} href={links.item(saved.key)}>Open draft</a>
        <a className={buttonVariants({ variant: "ghost" })} href={links.newDraft}
          onClick={() => setDraft({ starter: starterItem("rule", identity.email) })}>Start another draft</a>
      </div>
    </section> : <DraftEditor key={starter.kind} ref={editor} initial={starter}
      onSaved={(result) => setDraft((current) => current.starter === starter ? { starter, saved: result } : current)} />}
    <AlertDialog.Root open={!saved && pendingKind !== undefined} onOpenChange={(open) => {
      if (!open) setPendingKind(undefined);
    }}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="draft-switch-backdrop" />
        <AlertDialog.Popup className="panel flow draft-switch-dialog" initialFocus={keepEditing}
          finalFocus={() => tray.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"], .kind-more[data-selected] [role="combobox"]') ?? null}>
          <AlertDialog.Title>Discard unsaved changes?</AlertDialog.Title>
          <AlertDialog.Description className="muted">
            Switching kind replaces your draft with the new kind’s starter example.
          </AlertDialog.Description>
          <div className="actions">
            <AlertDialog.Close render={<Button ref={keepEditing} type="button" variant="outline" />}>Keep editing</AlertDialog.Close>
            <Button type="button" variant="danger" onClick={discardAndSwitch}>Discard and switch</Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  </div>;
};
