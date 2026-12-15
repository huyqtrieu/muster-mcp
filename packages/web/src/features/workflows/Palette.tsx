import { Menu } from "@base-ui/react/menu";
import { Plus } from "lucide-react";
import { buttonVariants } from "../../shared/ui/primitives.tsx";
import { DockButton, ToolDock } from "../../shared/ui/kokonut/tool-dock.tsx";
import { nextStepId, type WorkflowStep } from "./graph.ts";
import type { WorkflowItem } from "@std/core";
import { stepTypes, type StepType } from "./StepNode.tsx";

/** The drag data type a palette item carries onto the canvas. */
export const stepDragType = "application/x-muster-workflow-step";
const order: StepType[] = ["agent", "gate", "check"];

export const isStepType = (value: string): value is StepType => Object.hasOwn(stepTypes, value);

/** A new step whose ID is its type (then `-2`, `-3`…); the label repeats the number so steps stay tellable apart. */
export const newStep = (item: WorkflowItem, type: StepType): WorkflowStep => {
  const id = nextStepId(item, type);
  const label = id === type ? stepTypes[type].name : `${stepTypes[type].name} ${id.slice(type.length + 1)}`;
  return type === "agent" ? { id, label, type, agent: { provider: "claude-code" } } : { id, label, type };
};

/**
 * The step palette: a dock of step types over the canvas's top left, to drag onto the canvas or add with Enter. It lies
 * over the canvas rather than beside it, so a wide workflow keeps the full width; the opening view keeps steps below it.
 */
export const Palette = ({ onAdd }: { onAdd: (type: StepType) => void }) => (
  <section className="workflow-palette" aria-labelledby="workflow-palette-heading">
    <h2 id="workflow-palette-heading" className="sr-only">Step palette</h2>
    <p id="workflow-palette-hint" className="sr-only">Drag a step onto the canvas, or press Enter to add it.</p>
    <ToolDock aria-label="Step types" className="workflow-palette-dock">
      {order.map((type) => {
        const { name, icon: Icon } = stepTypes[type];
        return <DockButton key={type} type="button" className="workflow-palette-item" draggable
          aria-describedby="workflow-palette-hint" tip="Drag onto the canvas, or press Enter to add"
          onDragStart={(event) => {
            event.dataTransfer.setData(stepDragType, type);
            event.dataTransfer.effectAllowed = "copy";
          }}
          onClick={() => onAdd(type)}>
          <Icon aria-hidden="true" />{name}
        </DockButton>;
      })}
    </ToolDock>
  </section>
);

/** Narrow screens have no room for the palette, so the same steps come from a menu. */
export const AddStepMenu = ({ onAdd }: { onAdd: (type: StepType) => void }) => (
  <span className="workflow-add-step"><Menu.Root modal={false}>
    <Menu.Trigger className={buttonVariants({ variant: "outline" })} data-dock-item="">
      <Plus aria-hidden="true" /><span className="workflow-action-label">Add step</span>
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner className="choice-positioner" positionMethod="fixed" align="start" side="bottom" sideOffset={6} collisionPadding={8}>
        <Menu.Popup className="choice-popup">
          {order.map((type) => {
            const { name, icon: Icon } = stepTypes[type];
            return <Menu.Item key={type} className="choice-option workflow-menu-item" onClick={() => onAdd(type)}>
              <Icon size={15} aria-hidden="true" />{name}
            </Menu.Item>;
          })}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root></span>
);
