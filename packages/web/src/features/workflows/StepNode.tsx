import { Menu } from "@base-ui/react/menu";
import { producedKind, type ArtifactKind } from "@std/core";
import { providers } from "@std/core/providers";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { Bot, ChevronRight, CircleAlert, EllipsisVertical, ListChecks, Pencil, Plus, TriangleAlert, UserCheck, type LucideIcon } from "lucide-react";
import { createContext, memo, use, useEffect, useRef, type KeyboardEvent } from "react";
import { visibleText } from "../../shared/text.ts";
import { buttonVariants, cn } from "../../shared/ui/primitives.tsx";
import { effortName } from "./AgentChoice.tsx";
import type { WorkflowStep } from "./graph.ts";

export type StepType = WorkflowStep["type"];
export const stepTypes: Record<StepType, { name: string; icon: LucideIcon }> = {
  agent: { name: "Agent step", icon: Bot },
  gate: { name: "Human gate", icon: UserCheck },
  check: { name: "Check", icon: ListChecks },
};

/** What each kind an agent step produces is called, in the details drawer and on the card. */
export const artifactKinds: Record<ArtifactKind, string> = {
  plan: "Plan", patch: "Patch", review: "Review", notes: "Notes", "pull-request": "Pull request",
};
/** What a kind does beyond handing on an output, said wherever the kind is chosen or shown. */
export const kindNotes: Partial<Record<ArtifactKind, string>> = {
  "pull-request": "Pushes a branch and opens a pull request.",
};

const known = (provider: string): provider is keyof typeof providers => Object.hasOwn(providers, provider);

/** What an agent step runs with: the stored model and effort, or the provider's defaults when they are left out. */
const agentSummary = (agent: NonNullable<WorkflowStep["agent"]>) => {
  if (!known(agent.provider)) return { provider: agent.provider, model: agent.model, effort: agent.effort };
  const provider = providers[agent.provider];
  const model = agent.model ?? provider.defaultModel;
  const effort = agent.effort ?? provider.models.find((entry) => entry.id === model)?.defaultEffort;
  return { provider: provider.label, model, effort: effort && effortName(provider.id, effort) };
};

export const loopHandles = { out: "loop-out", in: "loop-in" };

export type StepIssues = { errors: number; warnings: number; messages: string[] };
/** `renaming` swaps the label for a text field; `editing` marks the step the details drawer is open on. */
/** `last` marks a step nothing follows, which shows its add button at rest. */
export type StepNodeData = { step: WorkflowStep; issues?: StepIssues; renaming?: boolean; editing?: boolean; last?: boolean };
export type StepNodeType = Node<StepNodeData, "step">;

/** Edits a step's menus and card can make; the editor provides them. Every function is stable across renders. */
export type StepCommands = {
  connect: (from: string, to: string) => void;
  /** The steps `id` can still connect to, read when a menu opens. */
  targetsFor: (id: string) => { id: string; label: string }[];
  remove: (id: string) => void;
  edit: (id: string) => void;
  startRename: (id: string) => void;
  /** Ends a rename: a label saves it, null cancels. */
  rename: (id: string, label: string | null) => void;
  duplicate: (id: string) => void;
  addAfter: (id: string, type: StepType) => void;
};
const noop = () => {};
export const StepActions = createContext<StepCommands>({
  connect: noop, targetsFor: () => [], remove: noop, edit: noop, startRename: noop, rename: noop, duplicate: noop, addAfter: noop,
});
export const stepOrder: StepType[] = ["agent", "gate", "check"];

/** The actions on one step, shared by its card menu and the canvas context menu. */
export const StepMenuItems = ({ step, commands }: { step: WorkflowStep; commands: StepCommands }) => {
  const label = visibleText(step.label);
  const targets = commands.targetsFor(step.id);
  return <>
    <Menu.Item className="choice-option workflow-menu-item" onClick={() => commands.edit(step.id)}>
      Edit details<kbd className="workflow-menu-key" aria-hidden="true">Enter</kbd>
    </Menu.Item>
    <Menu.Item className="choice-option workflow-menu-item" onClick={() => commands.startRename(step.id)}>
      Rename<kbd className="workflow-menu-key" aria-hidden="true">F2</kbd>
    </Menu.Item>
    <Menu.Item className="choice-option workflow-menu-item" onClick={() => commands.duplicate(step.id)}>Duplicate step</Menu.Item>
    <Menu.SubmenuRoot>
      <Menu.SubmenuTrigger className="choice-option workflow-menu-item" disabled={targets.length === 0}>
        Connect {label} to…<ChevronRight size={15} aria-hidden="true" />
      </Menu.SubmenuTrigger>
      <Menu.Portal>
        <Menu.Positioner className="choice-positioner" positionMethod="fixed" align="start" side="right" sideOffset={4} collisionPadding={8}>
          <Menu.Popup className="choice-popup" onKeyDown={keepKeys}>
            {targets.map((target) => <Menu.Item key={target.id} className="choice-option workflow-menu-item"
              onClick={() => commands.connect(step.id, target.id)}>{visibleText(target.label)}</Menu.Item>)}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.SubmenuRoot>
    <Menu.Separator className="workflow-menu-separator" />
    <Menu.Item className="choice-option workflow-menu-item" data-danger="" onClick={() => commands.remove(step.id)}>
      Delete step<kbd className="workflow-menu-key" aria-hidden="true">Delete</kbd>
    </Menu.Item>
  </>;
};

/** A step type per item, for the menus that add a step. */
export const StepTypeItems = ({ onPick }: { onPick: (type: StepType) => void }) => <>
  {stepOrder.map((type) => {
    const { name, icon: Icon } = stepTypes[type];
    return <Menu.Item key={type} className="choice-option workflow-menu-item" onClick={() => onPick(type)}>
      <Icon size={15} aria-hidden="true" />{name}
    </Menu.Item>;
  })}
</>;

/** The label as a text field: Enter or leaving the field saves it, Escape cancels. */
const RenameField = ({ id, label, rename }: { id: string; label: string; rename: StepCommands["rename"] }) => {
  const field = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const finish = (value: string | null) => {
    if (done.current) return;
    done.current = true;
    rename(id, value);
  };
  return <input ref={field} className="workflow-node-rename nodrag nopan" defaultValue={label} aria-label="Step label" maxLength={120}
    onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === "Enter") finish(event.currentTarget.value);
      else if (event.key === "Escape") finish(null);
    }}
    onBlur={(event) => finish(event.currentTarget.value)} />;
};

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

// The canvas reacts to keys that bubble out of a node (arrows move it, Enter selects it), so menu keys stop here.
const keepKeys = (event: KeyboardEvent) => event.stopPropagation();

function StepNodeCard({ data: { step, issues, renaming, editing, last } }: NodeProps<StepNodeType>) {
  const commands = use(StepActions);
  const { name, icon: Icon } = stepTypes[step.type];
  const label = visibleText(step.label);
  const agent = step.agent && agentSummary(step.agent);
  const kind = producedKind(step);
  const output = step.agent?.output;
  const uses = [step.agent?.skills?.length && count(step.agent.skills.length, "skill"),
    step.agent?.templates?.length && count(step.agent.templates.length, "template")].filter(Boolean).join(" · ");
  const severity = issues && (issues.errors ? "error" : issues.warnings ? "warning" : undefined);
  const Marker = severity === "error" ? CircleAlert : TriangleAlert;
  return <div className="workflow-node" data-type={step.type} data-editing={editing ? "" : undefined} data-last={last ? "" : undefined}>
    {/* Which step the open details drawer belongs to; selection is shown separately, so the two never read alike. */}
    {editing && <span className="workflow-node-editing"><Pencil size={12} aria-hidden="true" />Editing</span>}
    <Handle type="target" position={Position.Left} />
    <span className="workflow-node-icon"><Icon size={18} aria-hidden="true" /></span>
    {renaming ? <RenameField id={step.id} label={step.label} rename={commands.rename} />
      // Double-clicking the label renames the step in place.
      : <strong className="workflow-node-title" title={`${label} (double-click to rename)`} onDoubleClick={(event) => {
        event.stopPropagation();
        commands.startRename(step.id);
      }}>{label}</strong>}
    {/* The details take the card's full width, so a provider and a model like "account-default" fit untruncated. */}
    <span className="workflow-node-body">
      {agent ? <>
        <span className="workflow-node-meta">{[agent.provider, agent.model, agent.effort].filter(Boolean).map((part) => visibleText(part!)).join(" · ")}</span>
        {kind && <span className="workflow-node-output">
          {/* A draft written elsewhere may name a kind this console doesn't know, so it shows as written. */}
          <span title={kindNotes[kind]}>{artifactKinds[kind] ?? visibleText(kind)}</span>
          {/* The output's name only when it says more than its kind ("plan" for a Plan says nothing new). */}
          {output && output !== kind && <code title={visibleText(output)}>{visibleText(output)}</code>}
        </span>}
        {uses && <span className="workflow-node-uses">{uses}</span>}
      </> : <span>{name}</span>}
    </span>
    <span className="workflow-node-side">
      {issues && severity && <span className="workflow-node-issue" data-severity={severity} role="img"
        aria-label={[issues.errors && count(issues.errors, "error"), issues.warnings && count(issues.warnings, "warning")].filter(Boolean).join(", ")}
        title={issues.messages.join("\n")}><Marker size={14} aria-hidden="true" /></span>}
      <Menu.Root modal={false}>
        <Menu.Trigger className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "workflow-node-menu size-8 nodrag nopan")}
          aria-label={`Actions for ${label}`} onKeyDown={keepKeys}>
          <EllipsisVertical aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="choice-positioner" positionMethod="fixed" align="start" side="bottom" sideOffset={6} collisionPadding={8}>
            <Menu.Popup className="choice-popup" onKeyDown={keepKeys}>
              <StepMenuItems step={step} commands={commands} />
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </span>
    <Handle type="source" position={Position.Right} />
    {/* Adds the next step to the right, already connected. */}
    <Menu.Root modal={false}>
      <Menu.Trigger className={cn(buttonVariants({ variant: "outline", size: "icon" }), "workflow-node-add nodrag nopan")}
        aria-label={`Add a step after ${label}`} title={`Add a step after ${label}`} onKeyDown={keepKeys}>
        <Plus aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="choice-positioner" positionMethod="fixed" align="start" side="right" sideOffset={6} collisionPadding={8}>
          <Menu.Popup className="choice-popup" onKeyDown={keepKeys}>
            <StepTypeItems onPick={(type) => commands.addAfter(step.id, type)} />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
    {/* Loops back to an earlier step run under the cards through these, so they never cross a forward edge. */}
    <Handle type="source" id={loopHandles.out} position={Position.Bottom} isConnectable={false} className="workflow-loop-handle" />
    <Handle type="target" id={loopHandles.in} position={Position.Bottom} isConnectable={false} className="workflow-loop-handle" />
  </div>;
}

export const StepNode = memo(StepNodeCard);
export const nodeTypes = { step: StepNode };
