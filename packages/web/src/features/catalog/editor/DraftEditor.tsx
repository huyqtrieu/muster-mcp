import { useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { isClassifiable, type AuthoredItem } from "@std/core";
import { Braces, Save } from "lucide-react";
import { AgentFields } from "./AgentFields.tsx";
import { ApiError, itemPath, kindNames, request } from "../../../shared/api/authoring.ts";
import type { SavedDraft } from "../../../shared/api/authoring.ts";
import { changedFieldPaths } from "../../../shared/standards/changed-fields.ts";
import { fieldLabel } from "../../../shared/standards/item-record.tsx";
import { checkItem, Diagnostics, errorDiagnostics } from "../../../shared/standards/diagnostics.tsx";
import { refreshKitMetadata } from "./kit.ts";
import { Button } from "../../../shared/ui/primitives.tsx";
import { SmoothTab, SmoothTabList, SmoothTabPanel, SmoothTabPanels, SmoothTabs } from "../../../shared/ui/smooth-tabs.tsx";
import { ProjectFields, projectSectionOf, projectSections, projectTabs, type ProjectSection } from "./ProjectFields.tsx";
import { RuleFields, ruleSectionOf, ruleSections, type RuleSection } from "./RuleFields.tsx";
import { SkillFields } from "./SkillFields.tsx";
import { CommandFields } from "./CommandFields.tsx";
import { TemplateFields } from "./TemplateFields.tsx";
import { jsonSource, parseJson, visibleText } from "../../../shared/text.ts";
import { Failure } from "../../../shared/ui/feedback.tsx";
import { SaveStatus, useSaveStatus } from "../../../shared/ui/kokonut/save-status.tsx";
import { useToast } from "../../../shared/ui/kokonut/promise-toast.tsx";
import { SourceBlock, SourceDisclosure } from "../../../shared/ui/source.tsx";
import { ClassificationEnabled } from "../../classification/classification.ts";
import { ClassificationControls } from "../../classification/ClassificationControls.tsx";

type Mode = RuleSection | ProjectSection | "fields" | "json";
const tabClass = "editor-mode-tab";
const ruleTabs: Record<RuleSection, string> = {
  content: "Content",
  details: "Details",
  scope: "Scope",
};

const withoutEmptyLabels = (item: AuthoredItem): AuthoredItem => {
  if (!("classification" in item) || !item.classification) return item;
  const kept = Object.entries(item.classification).filter(([, values]) => Array.isArray(values) && values.length);
  return { ...item, classification: kept.length ? Object.fromEntries(kept) : undefined } as AuthoredItem;
};

// Choosing and clearing a label, or clearing the optional Project list, leaves the same draft as never touching it.
const withoutEmptyFields = (input: AuthoredItem): AuthoredItem => {
  const item = withoutEmptyLabels(input);
  return item.kind === "project" && item.config?.do_not_touch?.length === 0
    ? { ...item, config: { ...item.config, do_not_touch: undefined } }
    : item;
};

const fieldSnapshot = (input: AuthoredItem) => JSON.stringify(withoutEmptyFields(input));

/** A tab's label, with a dot at its top right when the tab holds fields that differ from the approved version. */
const TabLabel = ({ children, changed }: { children: ReactNode; changed?: boolean }) =>
  <span className="tab-label">{children}{changed && <span className="tab-change-dot" aria-hidden="true" />}</span>;

export type DraftEditorHandle = { hasUnsavedChanges: () => boolean };

export const DraftEditor = ({ ref, approved, initial, existing, justSaved, history, historySwitch, showHistory: historyShown = false,
  onShowHistory, onChangedFields, saveWarnings, afterEditor, onSaved, onReload }: {
  ref?: Ref<DraftEditorHandle>;
  /** This editor opened on the draft it was just saved as, so its save status starts at Saved. */
  justSaved?: boolean;
  /** The approved version this draft is compared with, so the editor can say what differs. */
  approved?: { version: number; item: AuthoredItem };
  initial: AuthoredItem;
  existing?: { key: string; etag: string };
  /** The version history, shown in place of the fields while `showHistory` is set (the item page's strip toggles it). */
  history?: ReactNode;
  /** The switch for that history, at the end of the tab row it replaces the fields beneath. */
  historySwitch?: ReactNode;
  showHistory?: boolean;
  /** Choosing a tab closes the history. */
  onShowHistory?: (open: boolean) => void;
  /** The labels of the fields that differ from `approved` as the author types; undefined when they can't be compared. */
  onChangedFields?: (labels: string[] | undefined) => void;
  /** What the last save warned about, shown directly above the draft actions it follows. */
  saveWarnings?: ReactNode;
  afterEditor?: ReactNode;
  onSaved: (result: SavedDraft) => void;
  onReload?: () => void;
}) => {
  const [value, setValue] = useState(initial);
  const classificationEnabled = useContext(ClassificationEnabled);
  const [source, setSource] = useState(() => jsonSource(initial));
  const isRule = initial.kind === "rule";
  const isProject = initial.kind === "project";
  const hasFields = isRule || isProject || initial.kind === "agent" || initial.kind === "skill" || initial.kind === "template" || initial.kind === "command";
  const [mode, setMode] = useState<Mode>(isRule ? "content" : isProject ? "identity" : hasFields ? "fields" : "json");
  const showHistory = !!history && historyShown;
  const [busy, setBusy] = useState(false);
  const [hashing, setHashing] = useState(false);
  const [kitMessage, setKitMessage] = useState<{ ok: boolean; message: string }>();
  const [error, setError] = useState<unknown>();
  const [modeHint, setModeHint] = useState("");
  const parsed = useMemo(() => mode === "json" ? parseJson(source) : { value }, [mode, value, source]);
  const check = useMemo(() => checkItem(parsed.value), [parsed.value]);
  const key = check.item ? `${check.item.kind}:${check.item.id}` : "";
  const identityError = check.item && (check.item.kind !== initial.kind || (existing && key !== existing.key))
    ? existing ? "Keep the original kind and ID when editing an existing item."
      : `Keep kind set to ${initial.kind} for this ${kindNames[initial.kind]} draft.`
    : undefined;
  const blankSummary = check.item?.kind === "rule" && check.item.summary.trim() === "";
  const diagnostics = parsed.error
    ? [{ severity: "error" as const, field: "JSON", message: parsed.error }]
    : [...(identityError ? [{ severity: "error" as const, field: "kind / id", message: identityError }] : []),
      ...(blankSummary ? [{ severity: "error" as const, field: "summary", message: "Add a summary on the Content tab." }] : []),
      ...check.diagnostics];
  const blocked = !check.item || diagnostics.some((entry) => entry.severity === "error");
  const stale = error instanceof ApiError && error.status === 412;
  const changedPaths = useMemo(() => {
    const current = parsed.error ? undefined : parsed.value;
    return approved && current && typeof current === "object" && !Array.isArray(current)
      ? changedFieldPaths(withoutEmptyFields(approved.item), withoutEmptyFields(current as AuthoredItem)) : undefined;
  }, [approved, parsed]);
  const changedLabels = changedPaths ? [...new Set(changedPaths.map((path) => fieldLabel(path, initial.kind)))] : undefined;
  const changedSections = new Set<Mode>(changedPaths?.map(isProject ? projectSectionOf : ruleSectionOf));
  // The item page shows what differs in its state strip, outside the editor.
  // At an editor 70rem wide the source preview sits beside the fields instead of in a fold (spec L5).
  const formRef = useRef<HTMLFormElement>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const measure = () => {
      const style = getComputedStyle(form);
      const content = form.clientWidth - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd);
      setWide(content >= 70 * parseFloat(getComputedStyle(document.documentElement).fontSize));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(form);
    return () => observer.disconnect();
  }, []);
  const reportChanges = useRef(onChangedFields);
  useEffect(() => { reportChanges.current = onChangedFields; });
  const changedKey = changedLabels?.join("\n");
  useEffect(() => { reportChanges.current?.(changedKey === undefined ? undefined : changedKey ? changedKey.split("\n") : []); }, [changedKey]);
  const escaped = parsed.value !== undefined ? jsonSource(parsed.value) : visibleText(source, true);

  const hasUnsavedChanges = mode === "json"
    ? source !== jsonSource(initial)
    : fieldSnapshot(check.item ?? value) !== fieldSnapshot(initial);
  useImperativeHandle(ref, () => ({ hasUnsavedChanges: () => hasUnsavedChanges }), [hasUnsavedChanges]);
  const saveState = useSaveStatus({ dirty: hasUnsavedChanges, saving: busy, edits: mode === "json" ? source : value, saved: justSaved });
  const toast = useToast();

  const toFields = (next: Exclude<Mode, "json">) => {
    if (!check.item || identityError) {
      setModeHint("Fix the JSON and its schema errors before switching to fields.");
      return;
    }
    setValue(check.item);
    setMode(next);
    setModeHint("");
  };

  const changeMode = (next: unknown) => {
    if (busy || hashing) return;
    onShowHistory?.(false);
    if (next === mode) return;
    if (next === "json") {
      setSource(jsonSource(value));
      setMode("json");
      setModeHint("");
    } else if (next === "fields" || (ruleSections as readonly unknown[]).includes(next) ||
      (projectSections as readonly unknown[]).includes(next)) {
      const section = next as Exclude<Mode, "json">;
      if (mode === "json") toFields(section);
      else setMode(section);
    }
  };

  const refreshKit = async () => {
    if (busy || hashing) return;
    setHashing(true);
    setKitMessage(undefined);
    try {
      setSource(jsonSource(await refreshKitMetadata(parsed.value)));
      setKitMessage({ ok: true, message: "Refreshed Kit file metadata." });
    } catch (error) {
      setKitMessage({ ok: false, message: error instanceof Error ? error.message : "Could not refresh Kit file metadata." });
    } finally {
      setHashing(false);
    }
  };

  const save = async () => {
    if (showHistory || !check.item || blocked || busy || hashing) return;
    setBusy(true);
    setError(undefined);
    try {
      onSaved(await toast.promise(request<SavedDraft>(`${itemPath(key)}/draft`, {
        method: "PUT", ifMatch: existing?.etag ?? "*", body: check.item,
      }), {
        loading: "Saving draft", waiting: visibleText(key),
        success: (saved) => [`Draft v${saved.draft.version} saved`, visibleText(saved.key)],
        // The editor reports a failure in place, with the server's diagnostics.
        error: false,
      }));
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  };

  const jsonEditor = <fieldset className="flow" disabled={busy || hashing} aria-label="Draft contents">
    <label className="field code-field">
      <span><Braces size={15} aria-hidden="true" />Authored JSON</span>
      <textarea className="source-input" value={source} onChange={(event) => {
        setSource(event.target.value);
        setKitMessage(undefined);
      }} rows={8} spellCheck={false} autoCapitalize="off" autoCorrect="off" />
    </label>
  </fieldset>;
  const classification = classificationEnabled && isClassifiable(value) && <section className="flow editor-section" aria-label="Classification">
    <div className="form-section-title">
      <h2 className="section-heading">Classification</h2>
      <p>Labels help people and agents find this item. They do not change which Rules apply.</p>
    </div>
    <ClassificationControls value={value.classification} disabled={busy || hashing}
      onChange={(classification) => setValue({ ...value, classification })} />
  </section>;

  return <div className="flow">
    <form ref={formRef} className="panel flow draft-editor" aria-label={`${kindNames[initial.kind]} editor`}
      aria-keyshortcuts="Control+S Meta+S"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "s") {
          event.preventDefault();
          void save();
        }
      }}
      onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <div className="editor-body" data-wide={wide && !showHistory ? "" : undefined}>
      {(hasFields || history) ? <div className="flex min-w-0 flex-col"><SmoothTabs value={showHistory ? null : mode} onValueChange={changeMode}>
        <div className="editor-tab-row">
        <SmoothTabList aria-label="Editor mode" className="configuration-tabs">
          {[...(isRule ? ruleSections.map((section) => [section, ruleTabs[section]] as const)
            : isProject ? projectSections.map((section) => [section, projectTabs[section]] as const)
            : hasFields ? [["fields", "Fields"] as const] : []),
          ].map(([section, title]) => {
            const changed = section === "fields" ? !!changedPaths?.length : changedSections.has(section);
            return <SmoothTab key={section} value={section} className={tabClass} aria-label={changed ? `${title}, has changes` : undefined}
              disabled={busy || hashing}><TabLabel changed={changed}>{title}</TabLabel></SmoothTab>;
          })}
          <SmoothTab value="json" className={tabClass} disabled={busy || hashing}>JSON</SmoothTab>
        </SmoothTabList>
        {historySwitch}
        </div>
        {!showHistory && modeHint && <p className="notice" role="status">{modeHint}</p>}
        {showHistory ? <div className="editor-tab">{history}</div> : <SmoothTabPanels>
        {value.kind === "rule" && ruleSections.map((section) => <SmoothTabPanel key={section} value={section} className={section === "content" ? "editor-tab editor-reading" : "editor-tab"}>
          <fieldset className="flow" disabled={busy || hashing} aria-label="Draft contents">
            <RuleFields rule={value} setRule={setValue} locked={!!existing} section={section} />
            {section === "details" && classification}
          </fieldset>
        </SmoothTabPanel>)}
        {value.kind === "project" && projectSections.map((section) => <SmoothTabPanel key={section} value={section} className="editor-tab">
          <fieldset className="flow project-fields" disabled={busy || hashing} aria-label="Draft contents">
            <ProjectFields project={value} setProject={setValue} locked={!!existing} diagnostics={diagnostics} section={section} />
            {section === "identity" && classification}
          </fieldset>
        </SmoothTabPanel>)}
        {hasFields && !isRule && !isProject && <SmoothTabPanel value="fields" className="editor-tab">
          <fieldset className="flow" disabled={busy || hashing} aria-label="Draft contents">
            {value.kind === "agent" && <AgentFields agent={value} setAgent={setValue} locked={!!existing} />}
            {value.kind === "skill" && <SkillFields skill={value} setSkill={setValue} locked={!!existing} />}
            {value.kind === "command" && <CommandFields command={value} setCommand={setValue} locked={!!existing} />}
            {value.kind === "template" && <TemplateFields template={value} setTemplate={setValue} locked={!!existing} />}
            {classification}
          </fieldset>
        </SmoothTabPanel>}
        <SmoothTabPanel value="json" className="editor-tab">{jsonEditor}</SmoothTabPanel>
      </SmoothTabPanels>}
      </SmoothTabs></div> : jsonEditor}
      {wide && !showHistory && <aside className="editor-source" aria-label="Source preview">
        <p className="editor-source-title"><Braces aria-hidden="true" />Preview source</p>
        <SourceBlock label="Escaped draft source">{escaped}</SourceBlock>
      </aside>}
      </div>
      {!showHistory && <>
        {initial.kind === "kit" && <div className="actions">
          <Button variant="outline" type="button" disabled={busy || hashing} onClick={() => void refreshKit()}>
            {hashing ? "Refreshing metadata…" : "Refresh Kit file metadata"}
          </Button>
          <small className="muted">After changing a Kit file body, refresh its byte count and hash.</small>
        </div>}
        {kitMessage && <p className={kitMessage.ok ? "notice" : "notice error"}
          role={kitMessage.ok ? "status" : "alert"}>{visibleText(kitMessage.message)}</p>}
        {!wide && <SourceDisclosure label="Preview source">
          <SourceBlock label="Escaped draft source">{escaped}</SourceBlock>
        </SourceDisclosure>}
        {/* An untouched starter has nothing wrong yet; it just isn't finished. */}
        {(existing || hasUnsavedChanges) && <Diagnostics entries={diagnostics} title="Editor diagnostics" />}
        {stale ? <div className="notice error flow" role="alert">
          {existing ? <>
            <p>This draft changed since you opened it. Your edits are still here.</p>
            <p>Copy anything you want to keep before replacing this editor with the latest saved draft.</p>
            <div><Button variant="outline" type="button" onClick={onReload}>Discard edits and load latest draft</Button></div>
          </> : <p>An item with this kind and ID already exists. Choose a different ID or open the existing item from the Library.</p>}
        </div> : error !== undefined && <>
          <Failure error={error} />
          <Diagnostics entries={errorDiagnostics(error)} title="Server diagnostics" />
        </>}
        {saveWarnings}
        <div id="draft-actions" tabIndex={-1} className="actions editor-actions" role="group" aria-label="Draft actions">
          <small className="muted editor-actions-note">
            {blocked ? existing || hasUnsavedChanges ? "Fix the errors above to save." : "Fill in the fields above to save."
              : <><span>Saving doesn’t publish.</span><span className="save-keys"> <kbd>⌘S</kbd> or <kbd>Ctrl+S</kbd> saves.</span></>}
          </small>
          <SaveStatus state={saveState} className="editor-save-status" />
          <Button type="submit" variant={!existing || hasUnsavedChanges ? "default" : "outline"}
            disabled={busy || hashing || blocked}><Save aria-hidden="true" />
            {busy ? "Saving…" : "Save draft"}
          </Button>
        </div>
      </>}
    </form>
    {afterEditor && <div hidden={showHistory}>{afterEditor}</div>}
  </div>;
};
