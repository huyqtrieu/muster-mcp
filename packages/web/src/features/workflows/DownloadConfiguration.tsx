import { Dialog } from "@base-ui/react/dialog";
import type { WorkflowItem } from "@std/core";
import { toWorkflowConfiguration, workflowConfigurationV2, workflowTargetPath, type WorkflowConfigurationV2 } from "@std/core/workflow";
import { Download } from "lucide-react";
import { useId, useRef, useState, type RefObject } from "react";
import { itemPath, type ItemDetail, type ItemVersion } from "../../shared/api/authoring.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { visibleText } from "../../shared/text.ts";
import { Failure } from "../../shared/ui/feedback.tsx";
import { ButtonSkeleton, FieldSkeleton, Line, SkeletonRegion } from "../../shared/ui/skeletons.tsx";
import { TextField } from "../../shared/ui/fields.tsx";
import { Button } from "../../shared/ui/primitives.tsx";
import { SmoothTab, SmoothTabList, SmoothTabs } from "../../shared/ui/smooth-tabs.tsx";

/** The saved versions a configuration can be made from: never unsaved canvas edits. */
export type DownloadSource = { key: string; approved: ItemVersion | null; draft: ItemVersion | null };

type Choice = { id: "approved" | "draft"; label: string; version: ItemVersion; item: WorkflowItem };
type Field = "role" | "task" | "paths";
export const configurationFile = "muster-workflow.json";

const choicesOf = ({ approved, draft }: DownloadSource): Choice[] => [
  ...(approved?.item.kind === "workflow"
    ? [{ id: "approved" as const, label: `Approved v${approved.version}`, version: approved, item: approved.item }] : []),
  ...(draft && draft.version !== approved?.version && draft.item.kind === "workflow"
    ? [{ id: "draft" as const, label: `Draft v${draft.version}, not approved`, version: draft, item: draft.item }] : []),
];

const defaultRole = (choice: Choice | undefined) => choice?.item.assignment_defaults?.role ?? "";

const saveFile = (config: WorkflowConfigurationV2) => {
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(config, null, 2)}\n`], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = configurationFile;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/**
 * Asks for the task and target paths, then downloads the runtime configuration (format 2) for a saved version.
 * `source` is the item's saved versions, or its key when they still have to be loaded.
 */
export const DownloadDialog = ({ open, onOpenChange, source, unsaved = false, finalFocus }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: DownloadSource | string;
  /** The editor has edits that aren't saved, so they won't be in the file. */
  unsaved?: boolean;
  finalFocus?: RefObject<HTMLElement | null>;
}) => <Dialog.Root open={open} onOpenChange={onOpenChange}>
  <Dialog.Portal>
    <Dialog.Backdrop className="review-backdrop" />
    <Dialog.Popup className="panel flow review-dialog workflow-download-dialog" finalFocus={finalFocus}>
      <Dialog.Title>Download configuration</Dialog.Title>
      <Dialog.Description className="muted">
        Downloads <code>{configurationFile}</code> with this workflow’s steps and an assignment for one task. In your
        enrolled repository, <code>std workflow prepare --config {configurationFile}</code> prepares a bundle from it. This
        doesn’t start agent sessions, and format 2 runs are not yet release-verified.
      </Dialog.Description>
      {typeof source === "string" ? <LoadedForm itemKey={source} /> : <DownloadForm source={source} unsaved={unsaved} />}
    </Dialog.Popup>
  </Dialog.Portal>
</Dialog.Root>;

const LoadedForm = ({ itemKey }: { itemKey: string }) => {
  const { state, reload } = useResource<ItemDetail>(itemPath(itemKey));
  if ("loading" in state) return <DownloadFormSkeleton />;
  if ("error" in state) return <Failure error={state.error} retry={reload} fallback="Couldn't load this workflow." />;
  return <DownloadForm source={{ key: state.data.key, approved: state.data.approved, draft: state.data.draft }} />;
};

/** The form's shape while the workflow loads: its facts, the three fields and the dialog's actions. */
const DownloadFormSkeleton = () => (
  <SkeletonRegion name="download-configuration" what="workflow">
    <div className="flow" aria-hidden="true">
      <dl className="workflow-facts">{["Version", "Key", "Digest"].map((fact) => <div key={fact}>
        <dt>{fact}</dt><dd><Line size={fact === "Version" ? "6rem" : "12rem"} /></dd>
      </div>)}</dl>
      <FieldSkeleton label="9rem" hint="16rem" />
      <FieldSkeleton label="5rem" rows={3} />
      <FieldSkeleton label="7rem" rows={3} hint="20rem" />
      <div className="actions review-dialog-actions"><ButtonSkeleton size="4.5rem" /><ButtonSkeleton size="7.5rem" /></div>
    </div>
  </SkeletonRegion>
);

const DownloadForm = ({ source, unsaved = false }: { source: DownloadSource; unsaved?: boolean }) => {
  const choices = choicesOf(source);
  const [chosen, setChosen] = useState(choices[0]?.id);
  const choice = choices.find((entry) => entry.id === chosen) ?? choices[0];
  const [role, setRole] = useState(() => defaultRole(choice));
  const [task, setTask] = useState("");
  const [paths, setPaths] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Field, string>> & { form?: string }>({});
  const [downloaded, setDownloaded] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const versionLabel = useId();

  if (!choice) return <p className="notice">Save a draft of this workflow before downloading its configuration.</p>;

  const change = (field: Field, set: (value: string) => void) => (value: string) => {
    set(value);
    setDownloaded(false);
    if (errors[field] || errors.form) setErrors(({ [field]: _, form: __, ...rest }) => rest);
  };

  const choose = (next: Choice) => {
    // A Role still at the old version's default follows the new version's default.
    if (role === defaultRole(choice)) setRole(defaultRole(next));
    setChosen(next.id);
    setDownloaded(false);
  };

  const submit = () => {
    const rows = paths.split(/\r?\n/u).map((line) => line.trim());
    const listed = [...new Set(rows.filter(Boolean))];
    const invalidLine = rows.findIndex((path) => path !== "" && !workflowTargetPath(path));
    const found: Partial<Record<Field, string>> = {};
    if (!role.trim()) found.role = "Enter an assignment Role.";
    if (!task.trim()) found.task = "Enter a task for the workflow.";
    if (!listed.length) found.paths = "Enter at least one repository-relative file path.";
    else if (invalidLine !== -1) found.paths = `Line ${invalidLine + 1}: enter a repository-relative path with forward slashes and no parent segments.`;
    const first = (["role", "task", "paths"] as const).find((field) => found[field]);
    if (first) {
      setErrors(found);
      form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    const { version, digest } = choice.version;
    const result = workflowConfigurationV2.safeParse(toWorkflowConfiguration(choice.item, { key: source.key, version, digest },
      { role, task, paths: listed }));
    if (!result.success) {
      setErrors({ form: "This version can’t be written as a configuration. Check its steps for errors in the editor." });
      return;
    }
    setErrors({});
    saveFile(result.data);
    setDownloaded(true);
  };

  return <form ref={form} className="flow" noValidate onSubmit={(event) => {
    event.preventDefault();
    submit();
  }}>
    {choices.length > 1 ? <div className="flow">
      <p id={versionLabel} className="workflow-download-legend">Version</p>
      <SmoothTabs kind="radio" value={choice.id} onValueChange={(id) => {
        const next = choices.find((entry) => entry.id === id);
        if (next) choose(next);
      }}>
        <SmoothTabList variant="segments" aria-labelledby={versionLabel}>
          {choices.map((entry) => <SmoothTab key={entry.id} value={entry.id}>{entry.label}</SmoothTab>)}
        </SmoothTabList>
      </SmoothTabs>
    </div> : null}
    <dl className="workflow-facts">
      {choices.length === 1 && <div><dt>Version</dt><dd>{choice.label}</dd></div>}
      <div><dt>Key</dt><dd><code>{visibleText(source.key)}</code></dd></div>
      <div><dt>Digest</dt><dd><code>{visibleText(choice.version.digest)}</code></dd></div>
    </dl>
    {unsaved && <p className="notice warning">Unsaved edits on the canvas aren’t in this file. Save a draft to include them.</p>}
    <TextField label="Assignment Role" name="role" required value={role} onChange={change("role", setRole)} error={errors.role}
      hint={defaultRole(choice) ? "Prefilled from the workflow’s default Role." : "Use a Role from your local standards, such as coder."} />
    <TextField label="Task" name="task" required rows={3} value={task} onChange={change("task", setTask)} error={errors.task} />
    <TextField label="Target paths" name="paths" required rows={3} value={paths} onChange={change("paths", setPaths)} error={errors.paths}
      hint="One exact repository-relative file path per line, using forward slashes." />
    {errors.form && <p className="notice error" role="alert">{errors.form}</p>}
    {downloaded && <p className="notice" role="status">Configuration downloaded. Use it to prepare a bundle in your enrolled repository.</p>}
    <div className="actions review-dialog-actions">
      <Dialog.Close render={<Button type="button" variant="outline" />}>Close</Dialog.Close>
      <Button type="submit"><Download aria-hidden="true" />Download</Button>
    </div>
  </form>;
};
