import { resolveInput, workflowOrder } from "@std/core";
import type { ArtifactKind, WorkflowItem } from "@std/core";
import { Collapsible } from "@base-ui/react/collapsible";
import { ChevronDown, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { request, type ItemPage } from "../../shared/api/authoring.ts";
import { plural, visibleText } from "../../shared/text.ts";
import { TextField } from "../../shared/ui/fields.tsx";
import { Button, ChoiceSelect } from "../../shared/ui/primitives.tsx";
import { AgentChoice } from "./AgentChoice.tsx";
import { ItemChoice, type ApprovedItems, type StepItemKind } from "./ItemChoice.tsx";
import { edgeId, type EditorAction, type WorkflowEdge, type WorkflowStep } from "./graph.ts";
import { artifactKinds, kindNotes, stepTypes, type StepType } from "./StepNode.tsx";

type Dispatch = (action: EditorAction) => void;
type StepAgent = NonNullable<WorkflowStep["agent"]>;
type Profiles = string[] | "failed" | null;
type Approved = Record<StepItemKind, ApprovedItems>;

/** The reviewed asset inventory a step can ask for. */
const assetKeys = ["planning", "tdd", "verification", "review"] as const;
const limits = { label: 60, name: 120, instructions: 2000 } as const;
const conditions: { value: "" | NonNullable<WorkflowEdge["when"]>; label: string }[] = [
  { value: "", label: "Always" },
  { value: "approved", label: "Approved" },
  { value: "changes_requested", label: "Changes requested" },
  { value: "passed", label: "Passed" },
  { value: "failed", label: "Failed" },
];
const rounds = Array.from({ length: 10 }, (_, i) => String(i + 1));
const kinds = (Object.keys(artifactKinds) as ArtifactKind[]).map((kind) => ({ value: kind, label: artifactKinds[kind] }));

const compact = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
const count = (text: string, limit: number) => `${text.length} / ${limit} characters`;

/** The step drawer's two folds: what the agent is given, and what the step takes and hands on. */
type Fold = "items" | "io";
/** The fold holding a finding's field (a path relative to its step, such as agent.produces), if it is in one. */
const foldOf = (field: string): Fold | undefined => {
  const [head = "", next = ""] = field.split(".");
  const key = head === "agent" ? `agent.${next}` : head;
  if (["agent.assets", "agent.skills", "agent.templates"].includes(key)) return "items";
  if (["inputs", "agent.output", "agent.produces", "independent_of"].includes(key)) return "io";
  return undefined;
};

/** A request to show one step field, from a validation finding; `at` tells a repeat of the same finding apart. */
export type FieldRequest = { step: string; field: string; at: number };

/** Matches the canvas: workflowOrder leaves loops out, so an edge into an earlier (or the same) step loops back. */
const backEdges = (item: WorkflowItem) => {
  const order = new Map(workflowOrder(item).map((id, i) => [id, i]));
  return (edge: Pick<WorkflowEdge, "from" | "to">) => (order.get(edge.from) ?? 0) >= (order.get(edge.to) ?? 0);
};

/** Steps that run before `id`: every step that reaches it along forward edges. */
const upstreamOf = (item: WorkflowItem, id: string) => {
  const isBack = backEdges(item);
  const forward = item.edges.filter((edge) => !isBack(edge));
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const current = stack.pop()!;
    for (const edge of forward) {
      if (edge.to === current && !seen.has(edge.from)) {
        seen.add(edge.from);
        stack.push(edge.from);
      }
    }
  }
  return item.steps.filter((step) => seen.has(step.id) && step.id !== id);
};

/**
 * What a step can take as input: each output an upstream step names, labelled with the step that produces it, then every
 * stored input that isn't one, so a draft written elsewhere still reads true and editing here never drops it silently.
 * `opened` holds the inputs the step had when it was selected, so unticking one keeps it listed to tick again.
 */
const inputChoices = (item: WorkflowItem, step: WorkflowStep, upstream: WorkflowStep[], opened: string[]) => {
  const label = (id: string) => visibleText(item.steps.find((entry) => entry.id === id)?.label ?? id);
  const choices = new Map<string, string>();
  for (const output of upstream.flatMap((entry) => entry.agent?.output ?? [])) {
    // The nearest producer is the one a reused name means, as validation and the runner read it.
    const source = resolveInput(item, step.id, output);
    if (!choices.has(output) && source) choices.set(output, `from ${label(source.step)}`);
  }
  const offered = choices.size;
  for (const input of new Set([...opened, ...step.inputs ?? []])) {
    if (choices.has(input)) continue;
    // Validation also accepts an upstream step's ID as an input, so one already set stays listed as what it is.
    const source = resolveInput(item, step.id, input);
    choices.set(input, source ? `step ID of ${label(source.step)}` : "not produced upstream");
  }
  return { choices: [...choices].map(([value, note]) => ({ value, note })), offered };
};

/** The team's Agent Profile IDs, every page of them. */
const useAgentProfiles = (): Profiles => {
  const [profiles, setProfiles] = useState<Profiles>(null);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const ids: string[] = [];
      let after: string | null = null;
      // A bounded walk, so a server that keeps returning a cursor can't hold the drawer forever.
      for (let pages = 0; pages < 50; pages++) {
        const params = new URLSearchParams({ kind: "agent" });
        if (after !== null) params.set("after", after);
        const page: ItemPage = await request<ItemPage>(`/items?${params}`, { signal: controller.signal });
        ids.push(...page.items.map((entry) => entry.id));
        after = page.next;
        if (after === null) break;
      }
      return ids;
    };
    load().then(
      (ids) => { if (!controller.signal.aborted) setProfiles(ids); },
      () => { if (!controller.signal.aborted) setProfiles("failed"); },
    );
    return () => controller.abort();
  }, []);
  return profiles;
};

/** A labelled ChoiceSelect with its hint and error, the select counterpart of TextField. */
const SelectField = <Value extends string,>({ id: givenId, label, required, hint, error, ...select }: {
  id?: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  value: Value | null;
  options: { value: Value; label: string }[];
  onValueChange: (value: Value) => void;
  placeholder?: string;
}) => {
  const generatedId = useId();
  const id = givenId ?? generatedId;
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  return <div className="field">
    <label htmlFor={id}>{label}{required && <small aria-hidden="true"> (required)</small>}</label>
    <ChoiceSelect id={id} label={label} descriptionId={described || undefined} required={required} {...select} />
    {hint && <small id={`${id}-hint`}>{hint}</small>}
    {error && <small id={`${id}-error`} className="field-error">{error}</small>}
  </div>;
};

/** Keeps a value the list doesn't offer visible, so a draft written elsewhere still reads true. */
const withCurrent = <Value extends string,>(options: { value: Value; label: string }[], current: Value | undefined, note: string) =>
  current === undefined || options.some((option) => option.value === current)
    ? options : [...options, { value: current, label: `${current} (${note})` }];

/**
 * A quiet fold in the SourceDisclosure style. Its trigger says what is set inside, so a folded field is never hidden
 * silently; the summary is the trigger's description, so its name stays the fold's label.
 */
const StepFold = ({ label, summary, open, onOpenChange, panelId, children }: {
  label: string; summary: string; open: boolean; onOpenChange: (open: boolean) => void; panelId: string; children: ReactNode;
}) => {
  const summaryId = useId();
  return <Collapsible.Root className="source-disclosure workflow-fold" open={open} onOpenChange={onOpenChange}>
    <Collapsible.Trigger render={<Button type="button" variant="ghost" />} aria-label={label} aria-describedby={summaryId}>
      {label}<span id={summaryId} className="workflow-fold-summary">{summary}</span>
      <ChevronDown className="disclosure-arrow" aria-hidden="true" />
    </Collapsible.Trigger>
    <Collapsible.Panel id={panelId} className="flow">{children}</Collapsible.Panel>
  </Collapsible.Root>;
};

// React Flow deletes the selected step on Delete or Backspace anywhere outside a text field, which includes a select here.
const keepDeleteKeys = (event: KeyboardEvent) => {
  if (event.key === "Delete" || event.key === "Backspace") event.stopPropagation();
};

/** The details drawer's width in pixels: the default, the limits, and how far one arrow key press moves its edge. */
export const drawerWidth = { initial: 420, min: 320, max: 720, step: 16 } as const;
export const clampWidth = (width: number) => Math.round(Math.min(drawerWidth.max, Math.max(drawerWidth.min, width)));

/**
 * The drawer's left edge: dragging it, or the arrow keys while it has focus, change the width. Left widens and Right
 * narrows, as the edge moves; Home and End go to the limits. A drag sets the width on the drawer directly and reports it
 * once, on release, so the editor doesn't re-render on every pointer move.
 */
const ResizeHandle = ({ width, onResize }: { width: number; onResize: (width: number) => void }) => {
  const drag = useRef<{ right: number; width: number } | null>(null);
  const drawerOf = (element: Element) => element.closest<HTMLElement>(".workflow-drawer");
  return <div className="workflow-drawer-resize" role="separator" aria-orientation="vertical" aria-label="Resize details" tabIndex={0}
    aria-valuenow={width} aria-valuemin={drawerWidth.min} aria-valuemax={drawerWidth.max} aria-valuetext={`${width} pixels wide`}
    title="Drag, or use the arrow keys, to resize"
    onKeyDown={(event) => {
      const by = event.shiftKey ? drawerWidth.step * 4 : drawerWidth.step;
      const next = event.key === "ArrowLeft" ? width + by : event.key === "ArrowRight" ? width - by
        : event.key === "Home" ? drawerWidth.min : event.key === "End" ? drawerWidth.max : undefined;
      if (next === undefined) return;
      event.preventDefault();
      onResize(clampWidth(next));
    }}
    onPointerDown={(event) => {
      const drawer = drawerOf(event.currentTarget);
      if (event.button !== 0 || !drawer) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { right: drawer.getBoundingClientRect().right, width };
      drawer.dataset.resizing = "";
    }}
    onPointerMove={(event) => {
      const drawer = drawerOf(event.currentTarget);
      if (!drag.current || !drawer) return;
      drag.current.width = clampWidth(drag.current.right - event.clientX);
      drawer.style.setProperty("--workflow-drawer-width", `${drag.current.width}px`);
    }}
    onPointerUp={(event) => {
      const drawer = drawerOf(event.currentTarget);
      if (drawer) delete drawer.dataset.resizing;
      // Moves can be coalesced into the next frame, so the release has the last word on where the edge ends.
      if (drag.current) onResize(clampWidth(drag.current.right - event.clientX));
      drag.current = null;
    }}
    onPointerCancel={(event) => {
      const drawer = drawerOf(event.currentTarget);
      if (drawer) delete drawer.dataset.resizing;
      drag.current = null;
    }} />;
};

/**
 * A drawer over the canvas's right edge that edits one step or connection, or the workflow's own details when it has no
 * target. It is not modal: the canvas stays in reach while it is open. It stays mounted while closed, inert and hidden,
 * so it can slide out and keeps its scroll position for the next opening.
 */
export const Inspector = ({ item, target, dispatch, open, onClose, width, onResize, approved, fieldRequest }: {
  item: WorkflowItem;
  /** The step or connection to edit, chosen with "Edit details" or a validation finding; otherwise the workflow's details. */
  target?: { step: string } | { edgeIndex: number };
  dispatch: Dispatch;
  open: boolean;
  onClose: () => void;
  /** The drawer's width in pixels, and a change to it from its resize handle. */
  width: number;
  onResize: (width: number) => void;
  /** The approved Skills and Templates an agent step can use. */
  approved: Approved;
  /** A step field a validation finding points at, to bring into view and focus. */
  fieldRequest?: FieldRequest;
}) => {
  const profiles = useAgentProfiles();
  const step = target && "step" in target ? item.steps.find((entry) => entry.id === target.step) : undefined;
  const edge = target && "edgeIndex" in target ? item.edges[target.edgeIndex] : undefined;
  return <div className="workflow-drawer-track">
    <section className="workflow-drawer" aria-label={step ? "Step details" : edge ? "Connection details" : "Workflow details"}
      data-open={open ? "" : undefined} inert={!open} onKeyDown={keepDeleteKeys}
      style={{ "--workflow-drawer-width": `${width}px` } as CSSProperties}>
      <ResizeHandle width={width} onResize={onResize} />
      <div className="workflow-drawer-head">
        <h2 tabIndex={-1}>{step ? visibleText(step.label || step.id) : edge ? "Connection" : "Workflow details"}</h2>
        <Button type="button" variant="ghost" size="icon" aria-label="Close details" title="Close (Escape)" aria-keyshortcuts="Escape"
          onClick={onClose}><X aria-hidden="true" /></Button>
      </div>
      <div className="workflow-drawer-body">
        {step ? <StepFields key={step.id} item={item} step={step} dispatch={dispatch} profiles={profiles} approved={approved}
          fieldRequest={fieldRequest?.step === step.id ? fieldRequest : undefined} />
          // Keyed by position, not ID: changing the condition changes the edge ID, and the fields should keep focus.
          : edge ? <EdgeFields key={item.edges.indexOf(edge)} item={item} edge={edge} dispatch={dispatch} />
          : <WorkflowFields item={item} dispatch={dispatch} profiles={profiles} />}
      </div>
    </section>
  </div>;
};

/** The workflow's name, description and default Role. The ID is fixed once saved, so it only shows. */
const WorkflowFields = ({ item, dispatch, profiles }: { item: WorkflowItem; dispatch: Dispatch; profiles: Profiles }) => {
  const update = (patch: Extract<EditorAction, { type: "update-item" }>["patch"], typing?: string) =>
    dispatch({ type: "update-item", patch, ...(typing !== undefined ? { typing } : {}) });
  const description = item.description ?? "";
  const role = item.assignment_defaults?.role;
  const profileIds = Array.isArray(profiles) ? profiles : [];
  return <div className="workflow-step-fields flow">
    <TextField label="Name" name="workflow-name" value={item.name} onChange={(name) => update({ name }, "name")}
      hint={count(item.name, limits.name)} hintOver={item.name.length > limits.name}
      error={item.name.trim() === "" ? "Enter a name so this workflow reads clearly in the list." : undefined} />
    <dl className="workflow-facts"><div><dt>ID</dt><dd><code>{visibleText(item.id)}</code></dd></div></dl>
    <TextField label="Description" value={description} rows={3} grow
      onChange={(text) => update({ description: text.trim() ? text : undefined }, "description")} />
    <SelectField label="Default Role" value={role ?? ""}
      options={withCurrent([{ value: "", label: "None" }, ...profileIds.map((id) => ({ value: id, label: id }))], role,
        profiles === null ? "loading" : "no Agent Profile")}
      hint={profiles === "failed"
        ? "Agent Profiles couldn’t load, so only the current choice is listed."
        : "Prefills the Role when someone downloads this workflow’s configuration. Each Role comes from an Agent Profile."}
      onValueChange={(next) => update({ assignment_defaults: next ? { ...item.assignment_defaults, role: next } : undefined })} />
  </div>;
};

const StepFields = ({ item, step, dispatch, profiles, approved, fieldRequest }: {
  item: WorkflowItem; step: WorkflowStep; dispatch: Dispatch; profiles: Profiles; approved: Approved; fieldRequest?: FieldRequest;
}) => {
  /** `typing` names the text field being typed into, so its keystrokes make one undo step. */
  const update = (patch: Partial<WorkflowStep>, typing?: string) =>
    dispatch({ type: "update-step", id: step.id, patch, ...(typing !== undefined ? { typing } : {}) });
  const { agent } = step;
  const updateAgent = (patch: Partial<StepAgent>, typing?: string) => agent && update({ agent: compact({ ...agent, ...patch }) }, typing);
  const upstream = upstreamOf(item, step.id);
  const label = (id: string) => visibleText(item.steps.find((entry) => entry.id === id)?.label ?? id);
  const [opened] = useState(() => step.inputs ?? []);
  const inputs = inputChoices(item, step, upstream, opened);
  const inputsHint = useId();
  // Ticking adds to the end, so the stored order of the other inputs never changes.
  const toggleInput = (value: string, on: boolean) => {
    const current = step.inputs ?? [];
    const next = on ? [...current.filter((input) => input !== value), value] : current.filter((input) => input !== value);
    update({ inputs: next.length ? next : undefined });
  };
  const independent = upstream.filter((entry) => entry.type === "agent").map((entry) => ({ value: entry.id, label: visibleText(entry.label) }));
  const profileIds = Array.isArray(profiles) ? profiles : [];
  const instructions = agent?.instructions ?? "";

  // The basics lead; what the agent is given and what the step takes and hands on wait in two folds.
  const [folds, setFolds] = useState<Record<Fold, boolean>>({ items: false, io: false });
  const setFold = (fold: Fold, open: boolean) => setFolds((current) => ({ ...current, [fold]: open }));
  const base = useId();
  const ids = { items: `${base}-items`, io: `${base}-io`, inputs: `${base}-inputs`, assets: `${base}-assets`,
    output: `${base}-output`, produces: `${base}-produces`, independent: `${base}-independent` };
  /** Where focus goes for a finding's field: the control itself, or the first control of its group or fold. */
  const targetOf = (field: string) => {
    const [head = "", next = ""] = field.split(".");
    const key = head === "agent" ? `agent.${next}` : head;
    return ({ "inputs": ids.inputs, "agent.assets": ids.assets, "agent.output": ids.output, "agent.produces": ids.produces,
      "independent_of": ids.independent } as Record<string, string>)[key] ?? (foldOf(field) === "items" ? ids.items : undefined);
  };

  // A finding about a folded field opens its fold, then focuses the field once the fold has rendered it.
  const pendingFocus = useRef<string>(undefined);
  useEffect(() => {
    if (!fieldRequest) return;
    const fold = foldOf(fieldRequest.field);
    if (!fold) return;
    pendingFocus.current = targetOf(fieldRequest.field);
    setFold(fold, true);
  }, [fieldRequest]);
  useEffect(() => {
    const id = pendingFocus.current;
    const element = id === undefined ? null : document.getElementById(id);
    if (!element) return;
    pendingFocus.current = undefined;
    const control = element.matches("input, textarea, button") ? element
      : element.querySelector<HTMLElement>("input, textarea, button, [tabindex]");
    control?.focus({ preventScroll: true });
    control?.scrollIntoView({ block: "nearest" });
  });

  const assetsField = agent && <fieldset id={ids.assets} className="workflow-choices">
    <legend>Assets</legend>
    <div className="workflow-choices-options">{assetKeys.map((key) => <label key={key} className="checkbox">
      <input type="checkbox" checked={agent.assets?.includes(key) ?? false} onChange={(event) => {
        const chosen = new Set(agent.assets ?? []);
        if (event.target.checked) chosen.add(key);
        else chosen.delete(key);
        const assets = assetKeys.filter((asset) => chosen.has(asset));
        // Keep any asset this list doesn't offer, so editing here never drops it silently.
        const others = (agent.assets ?? []).filter((asset) => !(assetKeys as readonly string[]).includes(asset));
        updateAgent({ assets: assets.length + others.length ? [...assets, ...others] : undefined });
      }} />
      <code>{key}</code>
    </label>)}</div>
  </fieldset>;
  const inputsField = <fieldset id={ids.inputs} className="workflow-choices" aria-describedby={inputs.offered ? undefined : inputsHint}>
    <legend>Inputs</legend>
    {inputs.choices.length > 0 && <div className="workflow-choices-list">{inputs.choices.map(({ value, note }) =>
      <label key={value} className="checkbox">
        <input type="checkbox" checked={step.inputs?.includes(value) ?? false} onChange={(event) => toggleInput(value, event.target.checked)} />
        <span><code>{visibleText(value)}</code> ({note})</span>
      </label>)}</div>}
    {!inputs.offered && <small id={inputsHint}>No upstream step names an output yet.</small>}
  </fieldset>;
  const given = agent ? ([[agent.skills, "Skill"], [agent.templates, "Template"], [agent.assets, "asset"]] as const)
    .filter(([list]) => list?.length).map(([list, noun]) => plural(list!.length, noun)).join(" · ") : "";
  const taken = (step.inputs ?? []).map((input) => visibleText(input)).join(", ");
  const handedOn = agent?.output ? visibleText(agent.output) : "";

  return <div className="workflow-step-fields flow">
    <TextField label="Label" value={step.label} onChange={(next) => update({ label: next }, "label")}
      hint={count(step.label, limits.label)} hintOver={step.label.length > limits.label}
      error={step.label.trim() === "" ? "Enter a label so this step reads clearly on the canvas." : undefined} />
    <dl className="workflow-facts"><div><dt>ID</dt><dd><code>{visibleText(step.id)}</code></dd></div></dl>
    <SelectField<StepType> label="Type" value={step.type}
      options={(Object.keys(stepTypes) as StepType[]).map((type) => ({ value: type, label: stepTypes[type].name }))}
      onValueChange={(type) => type !== step.type && update(type === "agent"
        ? { type, agent: { provider: "claude-code" } }
        : { type, agent: undefined })} />
    {agent ? <>
      <AgentChoice value={agent}
        onChange={(choice, typing) => updateAgent({ provider: choice.provider, model: choice.model, effort: choice.effort }, typing)} />
      <TextField label="Instructions" value={instructions} rows={4} grow
        hint={count(instructions, limits.instructions)} hintOver={instructions.length > limits.instructions}
        onChange={(text) => updateAgent({ instructions: text || undefined }, "instructions")} />
      <SelectField label="Agent Profile" value={agent.profile ?? ""}
        options={withCurrent([{ value: "", label: "None" }, ...profileIds.map((id) => ({ value: id, label: id }))], agent.profile,
          profiles === null ? "loading" : "not found")}
        hint={profiles === "failed" ? "Agent Profiles couldn’t load, so only the current choice is listed." : undefined}
        onValueChange={(profile) => updateAgent({ profile: profile || undefined })} />
      <StepFold label="Skills, Templates and assets" summary={given || "None"} open={folds.items}
        onOpenChange={(open) => setFold("items", open)} panelId={ids.items}>
        <ItemChoice kind="skill" value={agent.skills} approved={approved.skill} onChange={(skills) => updateAgent({ skills })} />
        <ItemChoice kind="template" value={agent.templates} approved={approved.template} onChange={(templates) => updateAgent({ templates })} />
        {assetsField}
      </StepFold>
      <StepFold label="Inputs and outputs" summary={taken || handedOn ? `${taken || "none"} → ${handedOn || "none"}` : "None"}
        open={folds.io} onOpenChange={(open) => setFold("io", open)} panelId={ids.io}>
        {inputsField}
        <TextField id={ids.output} label="Output" value={agent.output ?? ""} hint="A name later steps can take as input, such as plan."
          onChange={(output) => updateAgent({ output: output.trim() ? output : undefined }, "output")} />
        <SelectField<ArtifactKind> id={ids.produces} label="Produces" value={agent.produces ?? "notes"}
          options={withCurrent(kinds, agent.produces, "unknown kind")}
          hint={agent.produces === "pull-request"
            ? `${kindNotes["pull-request"]} It needs the accepted patch among its inputs.`
            : "What the output is. A patch needs a plan among its inputs; a review or a check needs a patch."}
          onValueChange={(produces) => updateAgent({ produces })} />
        <SelectField id={ids.independent} label="Independent of" value={step.independent_of ?? ""}
          options={withCurrent([{ value: "", label: "None" }, ...independent], step.independent_of, "not an upstream agent step")}
          hint={`Run this step in a session that hasn’t seen ${step.independent_of ? label(step.independent_of) : "the chosen step"}’s work.`}
          onValueChange={(other) => update({ independent_of: other || undefined })} />
      </StepFold>
    </> : inputsField /* A gate or check has nothing else to fold away. */}
  </div>;
};

/** A connection's condition and limit; `compact` leaves out the From and To the popover already names. */
export const EdgeFields = ({ item, edge, dispatch, compact = false }: { item: WorkflowItem; edge: WorkflowEdge; dispatch: Dispatch; compact?: boolean }) => {
  const [refused, setRefused] = useState<string>();
  const label = (id: string) => visibleText(item.steps.find((entry) => entry.id === id)?.label ?? id);
  const back = backEdges(item)(edge);
  const update = (patch: Partial<WorkflowEdge>) => {
    const next = { ...edge, ...patch };
    if (item.edges.some((other) => other !== edge && edgeId(other) === edgeId(next))) {
      setRefused(`${label(edge.from)} already connects to ${label(edge.to)} with that condition.`);
      return;
    }
    setRefused(undefined);
    dispatch({ type: "update-edge", id: edgeId(edge), patch });
  };
  const maxRounds = edge.max_rounds === undefined ? "" : String(edge.max_rounds);
  return <div className="flow">
    {!compact && <dl className="workflow-facts">
      <div><dt>From</dt><dd>{label(edge.from)}</dd></div>
      <div><dt>To</dt><dd>{label(edge.to)}</dd></div>
    </dl>}
    {back && <p className="muted">This connection loops back to an earlier step, so it needs a condition and a limit.</p>}
    <SelectField label="Condition" value={edge.when ?? ""} options={conditions}
      error={refused ?? (back && edge.when === undefined ? "A loop back needs a condition." : undefined)}
      onValueChange={(when) => update({ when: when || undefined })} />
    <SelectField label="Max rounds" required={back} value={maxRounds}
      options={withCurrent([{ value: "", label: "No limit" }, ...rounds.map((n) => ({ value: n, label: n }))], maxRounds || undefined, "out of range")}
      hint={back ? undefined : "Only a connection that loops back to an earlier step uses this."}
      error={back && edge.max_rounds === undefined ? "A loop back needs a limit from 1 to 10." : undefined}
      onValueChange={(value) => update({ max_rounds: value ? Number(value) : undefined })} />
  </div>;
};
