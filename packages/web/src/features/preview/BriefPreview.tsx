import { Collapsible } from "@base-ui/react/collapsible";
import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { composeBrief, detectStacks, resolveRules } from "@std/core";
import type { Snapshot } from "@std/core";
import { ApiError } from "../../shared/api/authoring.ts";
import { links } from "../../app/routes.ts";
import type { PreviewParams } from "../../app/routes.ts";
import { useApprovedSnapshot } from "../../shared/standards/approved-snapshot.ts";
import type { SnapshotDiagnostic } from "../../shared/standards/approved-snapshot.ts";
import { visibleText } from "../../shared/text.ts";
import { Empty, Failure } from "../../shared/ui/feedback.tsx";
import { PreviewSkeleton } from "../../shared/ui/skeletons.tsx";
import { pageNotes } from "../../shared/page-notes.ts";
import { TextField } from "../../shared/ui/fields.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { levelName } from "../../shared/standards/item-record.tsx";
import { Button, ChoiceMultiSelect, ChoiceSelect } from "../../shared/ui/primitives.tsx";
import { SmoothTab, SmoothTabList, SmoothTabs } from "../../shared/ui/smooth-tabs.tsx";
import { SourceBlock } from "../../shared/ui/source.tsx";

type Rule = Extract<Snapshot["items"][number], { kind: "rule" }>;
type Project = Snapshot["projects"][number];

/** What made a selected Rule apply, in the words an author uses for its scope. */
const appliesParts = ({ when, tasks, keywords }: Rule, roles?: readonly string[]) => [
  roles && `Role ${roles.join(", ")}`,
  when.projects && `project ${when.projects.join(", ")}`,
  when.stacks && `stack ${when.stacks.join(", ")}`,
  when.paths && `path matches ${when.paths.join(", ")}`,
  tasks && `task ${tasks.join(", ")}`,
  keywords && `task mentions ${keywords.join(", ")}`,
].filter((part): part is string => Boolean(part));

/** The File path as std receives it: repository-relative with forward slashes. */
const repositoryPath = (input: string) => input.trim().replaceAll("\\", "/").replace(/^(?:\.?\/)+/u, "");

export const BriefPreview = ({ params }: { params: PreviewParams }) => {
  const state = useApprovedSnapshot(params.with || undefined);
  return <>
    <PageHeading title="Preview a Brief" />
    <p className="page-note">{pageNotes.preview}</p>
    {"loading" in state ? <PreviewSkeleton />
      : "error" in state ? <Failure error={state.error} retry={state.retry}
        fallback={state.error instanceof Error && !(state.error instanceof ApiError) ? state.error.message : undefined} />
      : <>
        {state.data.overlayMissing && <div className="notice warning" role="note">
          No item <code>{visibleText(state.data.overlayMissing)}</code> was found, so this preview has no draft in it.
        </div>}
        {state.data.overlay && <div className="notice warning" role="note">
          Includes unapproved draft v{state.data.overlay.version} of <code>{visibleText(state.data.overlay.key)}</code>. Agents don’t receive it until a review approves it.
        </div>}
        {state.data.snapshot
          ? <Preview snapshot={state.data.snapshot} params={params} />
          : <Uncompiled diagnostics={state.data.diagnostics} overlay={state.data.overlay} />}
      </>}
  </>;
};

const Uncompiled = ({ diagnostics, overlay }: { diagnostics: SnapshotDiagnostic[]; overlay?: { key: string; version: number } }) => (
  <div className="notice error" role="alert">
    <p>{overlay
      ? <>Draft v{overlay.version} of <code>{visibleText(overlay.key)}</code> doesn’t compile with the approved standards, so there is nothing to preview.</>
      : "The approved standards don’t compile yet, so there is nothing to preview."}</p>
    <ul>{diagnostics.filter(({ severity }) => severity === "error").map(({ message, kind, id }, index) =>
      <li key={index}>{kind && id ? <><code>{visibleText(`${kind}:${id}`)}</code> </> : null}{visibleText(message)}</li>)}</ul>
  </div>
);

const Preview = ({ snapshot, params }: { snapshot: Snapshot; params: PreviewParams }) => {
  const roles = snapshot.items.flatMap((item) => item.kind === "agent" ? [item.id] : []);
  const projects = snapshot.projects.map(({ id }) => id);
  const stacks = snapshot.stacks.map(({ id }) => id);
  const fromParams = (source: PreviewParams) => ({
    role: source.role, project: source.project, path: source.path, task: source.task,
    stacks: source.stacks.filter((id) => stacks.includes(id)),
  });
  const [inputs, setInputs] = useState(() => fromParams(params));
  /** The link this page last wrote, so a link followed from elsewhere (not our own typing) resets the inputs. */
  const written = useRef(links.preview(params));
  useEffect(() => {
    if (links.preview(params) === written.current) return;
    written.current = links.preview(params);
    setInputs(fromParams(params));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  /** Typed input replaces the current history entry, so Back leaves the preview instead of replaying keystrokes. */
  const update = (change: Partial<typeof inputs>) => {
    const next = { ...inputs, ...change };
    setInputs(next);
    const link = links.preview({ ...next, with: params.with });
    written.current = link;
    window.location.replace(link);
  };
  const project = snapshot.projects.find(({ id }) => id === inputs.project) ?? snapshot.projects[0];
  const path = repositoryPath(inputs.path);
  const [pinned, setPinned] = useState<{ stacks: string[]; prefix: string } | null>(null);
  /** A Project's stack_overrides are approved data, and std uses them in place of detection, so the preview does too. */
  useEffect(() => {
    let live = true;
    setPinned(null);
    if (project) {
      void detectStacks(snapshot.stacks, { overrides: project.stack_overrides, ...(path ? { path } : { directory: "" }) }, async () => undefined)
        .then(({ stacks: detected, override }) => { if (live && override !== undefined) setPinned({ stacks: detected, prefix: override }); });
    }
    return () => { live = false; };
  }, [snapshot, project, path]);
  if (!roles.length || !projects.length) return <Empty>
    Approve an Agent Profile and a Project first. The preview reads only approved standards, and needs a Role and a Project to choose from.
  </Empty>;
  const role = roles.includes(inputs.role) ? inputs.role : roles[0]!;
  if (!project) return null;
  return <div className="preview-layout">
    <section className="panel preview-form" aria-label="Assignment">
      <div className="configuration-grid">
        <label className="field"><span>Role</span>
          <ChoiceSelect label="Role" value={role} onValueChange={(next) => update({ role: next })}
            options={roles.map((id) => ({ value: id, label: id }))} />
          <small>An approved Agent Profile.</small>
        </label>
        <label className="field"><span>Project</span>
          <ChoiceSelect label="Project" value={project.id} onValueChange={(next) => update({ project: next })}
            options={projects.map((id) => ({ value: id, label: id }))} />
          <small>An approved Project.</small>
        </label>
      </div>
      <TextField label="File path" value={inputs.path} onChange={(path) => update({ path })} mono
        placeholder="src/api/orders.ts" hint="Relative to the repository root. Leave blank for any file." />
      <TextField label="Task" value={inputs.task} rows={2} onChange={(task) => update({ task })}
        hint="Optional. Rules gated by task or keyword need one to be selected." />
      {stacks.length > 0 && <label className="field"><span>Stacks</span>
        <ChoiceMultiSelect label="Stacks" value={pinned ? pinned.stacks : inputs.stacks} onValueChange={(next) => update({ stacks: next })}
          options={stacks.map((id) => ({ value: id, label: id }))} placeholder="None" disabled={pinned !== null} />
        <small>{pinned
          ? `This Project sets the Stacks for this path (${pinned.prefix}): ${pinned.stacks.join(", ") || "none"}.`
          : "The console can’t read your repository, so it assumes the Stacks you choose here are present."}</small>
      </label>}
    </section>
    <div className="preview-results">
      <Results snapshot={snapshot} role={role} project={project} path={path} task={inputs.task} stacks={pinned ? pinned.stacks : inputs.stacks} />
    </div>
  </div>;
};

const levels = ["must", "should"] as const;

const Results = ({ snapshot, role, project, path, task, stacks }: {
  snapshot: Snapshot; role: string; project: Project; path: string; task: string; stacks: string[];
}) => {
  const [view, setView] = useState<"rules" | "brief">("rules");
  const result = useMemo(() => {
    const targets = [{ ...(path ? { path } : {}), stacks }];
    const assignment = { role, project, task, targets };
    return { resolved: resolveRules(snapshot, assignment), brief: composeBrief(snapshot, assignment) };
  }, [snapshot, role, project, path, task, stacks]);
  const { resolved, brief } = result;
  const notSelected = resolved.entries.filter(({ status }) => status !== "selected");
  const tied = new Set(resolved.entries.filter(({ reason }) => reason.startsWith("tied for slot")).map(({ rule }) => rule.id));
  const parts = new Map(resolved.selected.map((rule) =>
    [rule.id, appliesParts(rule, Object.hasOwn(snapshot.roles, rule.id) ? snapshot.roles[rule.id] : undefined)] as const));
  // A reason every selected Rule shares is said once above the list; each row keeps only what sets it apart.
  const shared = resolved.selected.length > 1
    ? (parts.get(resolved.selected[0]!.id) ?? []).filter((part) => resolved.selected.every((rule) => parts.get(rule.id)?.includes(part)))
    : [];
  const groups = levels.map((level) => ({ level, rules: resolved.selected.filter((rule) => rule.level === level) }))
    .filter(({ rules }) => rules.length > 0);
  const count = resolved.selected.length;
  return <>
    {resolved.problems.length > 0 && <div className="notice error" role="alert">
      <p>These Rules conflict, so the selection may not be what you intend.</p>
      <ul>{resolved.problems.map(({ message }, index) => <li key={index}>{visibleText(message)}</li>)}</ul>
    </div>}
    <section className="panel flow" aria-labelledby="preview-selected">
      <h2 id="preview-selected" className="section-heading">
        {count} {count === 1 ? "Rule" : "Rules"} for {visibleText(role)} in {visibleText(project.id)}, {path ? visibleText(path) : "any file"}
      </h2>
      <SmoothTabs kind="radio" value={view} onValueChange={(next) => setView(next === "brief" ? "brief" : "rules")}>
        <SmoothTabList variant="segments" aria-label="Show">
          <SmoothTab value="rules">Rules</SmoothTab>
          <SmoothTab value="brief">Brief</SmoothTab>
        </SmoothTabList>
      </SmoothTabs>
      {view === "brief" ? <>
        {brief.truncated && <p className="muted">This Brief was shortened to fit its size limit. An agent pulls the rest on demand.</p>}
        <SourceBlock label="Brief">{visibleText(brief.text, true)}</SourceBlock>
      </> : <>
        {resolved.emptyReason && <p className="muted">No Rules apply to this file: {visibleText(resolved.emptyReason)}.</p>}
        {!count && !resolved.emptyReason && <p className="muted">No approved Rule applies to this Role, Project and file.</p>}
        {shared.length > 0 && <p className="muted">Matched through {visibleText(shared.join(" and "))}</p>}
        {groups.map(({ level, rules }) => <div key={level} className="preview-group">
          <h3 className="preview-group-heading">{levelName(level)} ({rules.length})</h3>
          <ul className="preview-rules">
            {rules.map((rule) => {
              const own = (parts.get(rule.id) ?? []).filter((part) => !shared.includes(part));
              const reason = own.length ? `Matches ${own.join(" and ")}` : shared.length ? "" : "No conditions, so it applies to every file";
              const note = [reason, tied.has(rule.id) ? "This Rule ties with another in its slot." : ""].filter(Boolean).join(" ");
              return <li key={rule.id}>
                {rule.summary && <p className="preview-rule-summary">{visibleText(rule.summary)}</p>}
                <code>{visibleText(`rule:${rule.id}`)}</code>
                {note && <p className="muted">{visibleText(note)}</p>}
              </li>;
            })}
          </ul>
        </div>)}
      </>}
    </section>
    {view === "rules" && notSelected.length > 0 && <Fold label={`Not selected (${notSelected.length})`}>
      <ul className="preview-rules">
        {notSelected.map(({ rule, reason }) => <li key={rule.id}>
          <div className="preview-rule-head"><code>{visibleText(`rule:${rule.id}`)}</code></div>
          <p className="muted">{visibleText(reason)}</p>
        </li>)}
      </ul>
    </Fold>}
  </>;
};

const Fold = ({ label, children }: { label: string; children: ReactNode }) => (
  <Collapsible.Root className="source-disclosure">
    <Collapsible.Trigger render={<Button type="button" variant="outline" />}>
      {label}<ChevronDown className="disclosure-arrow" aria-hidden="true" />
    </Collapsible.Trigger>
    <Collapsible.Panel className="panel">{children}</Collapsible.Panel>
  </Collapsible.Root>
);
