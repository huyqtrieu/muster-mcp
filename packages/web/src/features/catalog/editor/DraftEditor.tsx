import { useContext, useMemo, useState, type ReactNode } from "react";
import { isClassifiable, type AuthoredItem } from "@std/core";
import { Braces, FileText, History, Save, SlidersHorizontal, Tags, Target, TextCursorInput } from "lucide-react";
import { AgentFields } from "./AgentFields.tsx";
import { ApiError, itemPath, kindNames, request } from "../../../shared/api/authoring.ts";
import type { SavedDraft } from "../../../shared/api/authoring.ts";
import { checkItem, Diagnostics, errorDiagnostics } from "../../../shared/standards/diagnostics.tsx";
import { refreshKitMetadata } from "./kit.ts";
import { Button, Tabs, TabsList, TabsPanel, TabsTrigger } from "../../../shared/ui/primitives.tsx";
import { ProjectFields } from "./ProjectFields.tsx";
import { RuleFields, ruleSections, type RuleSection } from "./RuleFields.tsx";
import { jsonSource, parseJson, visibleText } from "../../../shared/text.ts";
import { Failure } from "../../../shared/ui/feedback.tsx";
import { SourceDisclosure } from "../../../shared/ui/source.tsx";
import { ClassificationEnabled } from "../../classification/classification.ts";
import { ClassificationControls } from "../../classification/ClassificationControls.tsx";

type Mode = RuleSection | "fields" | "json";
const tabClass = "min-w-(--control-height) px-1 text-xs sm:min-w-0 sm:px-2.5 sm:text-sm";
const ruleTabs = {
  content: { title: "Content", icon: FileText },
  details: { title: "Details", icon: SlidersHorizontal },
  scope: { title: "Scope", icon: Target },
};

export const DraftEditor = ({ initial, existing, history, afterEditor, onSaved, onReload }: {
  initial: AuthoredItem;
  existing?: { key: string; etag: string };
  history?: ReactNode;
  afterEditor?: ReactNode;
  onSaved: (result: SavedDraft) => void;
  onReload?: () => void;
}) => {
  const [value, setValue] = useState(initial);
  const classificationEnabled = useContext(ClassificationEnabled);
  const [source, setSource] = useState(() => jsonSource(initial));
  const isRule = initial.kind === "rule";
  const hasFields = isRule || initial.kind === "project" || initial.kind === "agent";
  const [mode, setMode] = useState<Mode>(isRule ? "content" : hasFields ? "fields" : "json");
  const [showHistory, setShowHistory] = useState(false);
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
  const diagnostics = parsed.error
    ? [{ severity: "error" as const, field: "JSON", message: parsed.error }]
    : [...(identityError ? [{ severity: "error" as const, field: "kind / id", message: identityError }] : []), ...check.diagnostics];
  const blocked = !check.item || diagnostics.some((entry) => entry.severity === "error");
  const stale = error instanceof ApiError && error.status === 412;
  const escaped = parsed.value !== undefined ? jsonSource(parsed.value) : visibleText(source, true);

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
    if (next === "history") {
      setShowHistory(true);
      return;
    }
    setShowHistory(false);
    if (next === mode) return;
    if (next === "json") {
      setSource(jsonSource(value));
      setMode("json");
      setModeHint("");
    } else if (next === "fields" || next === "content" || next === "details" || next === "scope") {
      if (mode === "json") toFields(next);
      else setMode(next);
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
      onSaved(await request<SavedDraft>(`${itemPath(key)}/draft`, {
        method: "PUT", ifMatch: existing?.etag ?? "*", body: check.item,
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
      <h2 className="section-heading"><Tags size={16} aria-hidden="true" />Classification</h2>
      <p>Labels help people and agents find this item. They do not change which Rules apply.</p>
    </div>
    <ClassificationControls value={value.classification} disabled={busy || hashing}
      onChange={(classification) => setValue({ ...value, classification })} />
  </section>;

  return <div className="flow">
    <form className="panel flow draft-editor" aria-label={`${kindNames[initial.kind]} editor`}
      onSubmit={(event) => { event.preventDefault(); void save(); }}>
      {(hasFields || history) ? <Tabs value={showHistory ? "history" : mode} onValueChange={changeMode}>
        <TabsList aria-label="Editor mode" className="configuration-tabs w-full sm:w-fit">
          {isRule ? ruleSections.map((section) => {
            const { title, icon: Icon } = ruleTabs[section];
            return <TabsTrigger key={section} value={section} className={tabClass} disabled={busy || hashing}><Icon aria-hidden="true" />{title}</TabsTrigger>;
          }) : hasFields && <TabsTrigger value="fields" className={tabClass} disabled={busy || hashing}><TextCursorInput aria-hidden="true" />Fields</TabsTrigger>}
          <TabsTrigger value="json" className={tabClass} disabled={busy || hashing}><Braces aria-hidden="true" />JSON</TabsTrigger>
          {history && <TabsTrigger value="history" className={tabClass} disabled={busy || hashing}><History aria-hidden="true" />History</TabsTrigger>}
        </TabsList>
        {!showHistory && modeHint && <p className="notice" role="status">{modeHint}</p>}
        {value.kind === "rule" && ruleSections.map((section) => <TabsPanel key={section} value={section} className="editor-tab">
          <fieldset className="flow" disabled={busy || hashing} aria-label="Draft contents">
            <RuleFields rule={value} setRule={setValue} locked={!!existing} section={section} />
            {section === "details" && classification}
          </fieldset>
        </TabsPanel>)}
        {hasFields && !isRule && <TabsPanel value="fields" className="editor-tab">
          <fieldset className="flow" disabled={busy || hashing} aria-label="Draft contents">
            {value.kind === "project" && <ProjectFields project={value} setProject={setValue} locked={!!existing} />}
            {value.kind === "agent" && <AgentFields agent={value} setAgent={setValue} locked={!!existing} />}
            {classification}
          </fieldset>
        </TabsPanel>}
        <TabsPanel value="json" className="editor-tab">{jsonEditor}</TabsPanel>
        {history && <TabsPanel value="history" className="editor-tab">{history}</TabsPanel>}
      </Tabs> : jsonEditor}
      {!showHistory && <>
        {initial.kind === "kit" && <div className="actions">
          <button className="secondary" type="button" disabled={busy || hashing} onClick={() => void refreshKit()}>
            {hashing ? "Refreshing metadata…" : "Refresh Kit file metadata"}
          </button>
          <small className="muted">After changing a Kit file body, refresh its byte count and hash.</small>
        </div>}
        {kitMessage && <p className={kitMessage.ok ? "notice" : "notice error"}
          role={kitMessage.ok ? "status" : "alert"}>{visibleText(kitMessage.message)}</p>}
        <SourceDisclosure variant="ghost" label="Escaped source preview">
          <pre className="source" tabIndex={0} aria-label="Escaped draft source">{escaped}</pre>
        </SourceDisclosure>
        <Diagnostics entries={diagnostics} title="Editor diagnostics" />
        {stale ? <div className="notice error flow" role="alert">
          {existing ? <>
            <p>This draft changed since you opened it. Your edits are still here.</p>
            <p>Copy anything you want to keep before replacing this editor with the latest saved draft.</p>
            <div><button className="secondary" type="button" onClick={onReload}>Discard edits and load latest draft</button></div>
          </> : <p>An item with this kind and ID already exists. Choose a different ID or open the existing item from Standards.</p>}
        </div> : error !== undefined && <>
          <Failure error={error} />
          <Diagnostics entries={errorDiagnostics(error)} title="Server diagnostics" />
        </>}
        <div id="draft-actions" tabIndex={-1} className="actions editor-actions" role="group" aria-label="Draft actions">
          <small className="muted">{blocked ? "Fix the errors above to save." : "Saving a draft does not publish it."}</small>
          <Button type="submit" disabled={busy || hashing || blocked}><Save aria-hidden="true" />
            {busy ? "Saving…" : "Save draft"}
          </Button>
        </div>
      </>}
    </form>
    {afterEditor && <div hidden={showHistory}>{afterEditor}</div>}
  </div>;
};
