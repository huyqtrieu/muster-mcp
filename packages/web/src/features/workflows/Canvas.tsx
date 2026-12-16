import { Menu } from "@base-ui/react/menu";
import { Popover } from "@base-ui/react/popover";
import { workflowOrder } from "@std/core";
import {
  Background, MarkerType, MiniMap, Panel, ReactFlow, useNodesInitialized, useReactFlow, useStore, ViewportPortal,
  SelectionMode, type AriaLabelConfig, type Edge, type EdgeChange, type FinalConnectionState, type NodeChange,
} from "@xyflow/react";
import { ChevronDown, Map as MapIcon, Maximize, Minus, Plus, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { visibleText } from "../../shared/text.ts";
import { Button, buttonVariants, cn } from "../../shared/ui/primitives.tsx";
import {
  edgeId, GRID, NODE_SIZE, selectedSteps, snapPoint, type EditorAction, type GraphState, type Point, type Selection, type WorkflowEdge,
} from "./graph.ts";
import { edgeTypes, LabelLayout, type LabelSpec } from "./ConnectionLabels.tsx";
import { EdgeFields } from "./Inspector.tsx";
import { isStepType, stepDragType } from "./Palette.tsx";
import {
  loopHandles, nodeTypes, StepActions, StepMenuItems, stepTypes, StepTypeItems,
  type StepCommands, type StepIssues, type StepNodeType, type StepType,
} from "./StepNode.tsx";
import { fitAll, MAX_ZOOM, MIN_ZOOM, panIntoView, viewArea, zoomIn, zoomOut, zoomTo } from "./view.ts";
import "./editor.css";

/** True while a dialog (Submit for review, Download, the departure prompt) is open; editor keys then leave the canvas alone. */
export const dialogOpen = () => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;

const conditionNames: Record<NonNullable<WorkflowEdge["when"]>, string> = {
  approved: "approved", changes_requested: "changes requested", passed: "passed", failed: "failed",
};

const ariaLabels: Partial<AriaLabelConfig> = {
  // React Flow reads "keyboardDisabled" while keyboard moves are on, and "default" when they are off.
  "node.a11yDescription.keyboardDisabled": "Press Space to select the step, then the arrow keys to move it. Press Enter to edit its details, F2 to rename it, or Delete to remove it.",
  "node.a11yDescription.default": "Press Space to select the step, Enter to edit its details, F2 to rename it, or Delete to remove it.",
  "node.a11yDescription.ariaLiveMessage": ({ direction, x, y }) => `Moved the step ${direction}. New position: x ${x}, y ${y}.`,
  "edge.a11yDescription.default": "Press Enter to set the connection's condition, or Delete to remove it.",
  "handle.ariaLabel": "Connection handle",
  "minimap.ariaLabel": "Minimap",
};

/** Commands the canvas runs through the editor, so each edit lands in the undo history and is announced. */
export type CanvasCommands = StepCommands & {
  addStep: (type: StepType, at?: Point, from?: string) => void;
  removeIds: (ids: { steps: string[]; edges: string[] }) => void;
  paste: (at?: Point) => void;
  canPaste: () => boolean;
  copy: (ids: string[]) => void;
  duplicateSteps: (ids: string[]) => void;
  selectAll: () => void;
  autoLayout: () => void;
};

type Measured = ReadonlyMap<string, { width: number; height: number }>;
type Anchor = { x: number; y: number };
/** What a right-click (or the context menu key) opened a menu on. */
type CanvasMenu = ({ kind: "step"; id: string } | { kind: "edge"; id: string } | { kind: "group" } | { kind: "pane"; at: Point }) & Anchor;

const pointAnchor = ({ x, y }: Anchor) => ({ getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }) });
const sameSelection = (a: Selection, b: Selection) =>
  a.step === b.step && a.edge === b.edge && (a.steps ?? []).join("\n") === (b.steps ?? []).join("\n");
const keepKeys = (event: { stopPropagation: () => void }) => event.stopPropagation();

/** Phones get a smaller minimap, so it fits above the view controls. */
const narrowQuery = "(max-width: 40rem)";
const subscribeNarrow = (onChange: () => void) => {
  const query = window.matchMedia(narrowQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const isNarrow = () => window.matchMedia(narrowQuery).matches;
const minimapSize = (narrow: boolean) => (narrow ? { width: 128, height: 80 } : { width: 160, height: 100 });

/** Zoom out, the zoom level (a menu of levels), zoom in, fit and the minimap switch, along the canvas's bottom left. */
const ViewControls = ({ minimap, onToggleMinimap, onFit }: { minimap: boolean; onToggleMinimap: () => void; onFit: () => void }) => {
  const flow = useReactFlow<StepNodeType, Edge>();
  const zoom = useStore((store) => store.transform[2]);
  const percent = `${Math.round(zoom * 100)}%`;
  const mod = /Mac|iPhone|iPad/u.test(navigator.platform) ? "⌘" : "Ctrl+";
  const levels = [0.5, 0.75, 1, 1.5];
  return <Panel position="bottom-left" className="workflow-view-controls" aria-label="View controls" role="group">
    <Button type="button" variant="ghost" size="icon" aria-label="Zoom out" title={`Zoom out (${mod}−)`}
      aria-keyshortcuts="Meta+Minus Control+Minus" disabled={zoom <= MIN_ZOOM + 0.001} onClick={() => zoomOut(flow)}><Minus aria-hidden="true" /></Button>
    <Menu.Root modal={false}>
      <Menu.Trigger className={cn(buttonVariants({ variant: "ghost" }), "workflow-zoom-level")} aria-label={`Zoom ${percent}`}>
        <span aria-hidden="true">{percent}</span><ChevronDown aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="choice-positioner" positionMethod="fixed" align="start" side="top" sideOffset={6} collisionPadding={8}>
          <Menu.Popup className="choice-popup">
            <Menu.Item className="choice-option workflow-menu-item" onClick={onFit}>
              Fit view<kbd className="workflow-menu-key" aria-hidden="true">{mod}0</kbd>
            </Menu.Item>
            <Menu.Item className="choice-option workflow-menu-item" onClick={() => fitAll(flow)}>Fit all steps</Menu.Item>
            {levels.map((level) => <Menu.Item key={level} className="choice-option workflow-menu-item" onClick={() => zoomTo(flow, level)}>
              Zoom to {level * 100}%{level === 1 && <kbd className="workflow-menu-key" aria-hidden="true">{mod}1</kbd>}
            </Menu.Item>)}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
    <Button type="button" variant="ghost" size="icon" aria-label="Zoom in" title={`Zoom in (${mod}+)`}
      aria-keyshortcuts="Meta+Equal Control+Equal" disabled={zoom >= MAX_ZOOM - 0.001} onClick={() => zoomIn(flow)}><Plus aria-hidden="true" /></Button>
    <Button type="button" variant="ghost" size="icon" aria-label="Fit view" title={`Fit view (${mod}0)`}
      aria-keyshortcuts="Meta+0 Control+0" onClick={onFit}><Maximize aria-hidden="true" /></Button>
    <Button type="button" variant="ghost" size="icon" aria-label="Minimap" title="Minimap" aria-pressed={minimap}
      onClick={onToggleMinimap}><MapIcon aria-hidden="true" /></Button>
  </Panel>;
};

export const Canvas = ({ state, dispatch, issues, canvasRef, commands, renaming, editing, minimap, onToggleMinimap, onFit, onEdit }: {
  state: GraphState;
  dispatch: (action: EditorAction) => void;
  issues: ReadonlyMap<string, StepIssues>;
  canvasRef: RefObject<HTMLDivElement | null>;
  commands: CanvasCommands;
  /** The step whose label is being edited on its card. */
  renaming?: string;
  /** The step the details drawer is open on, marked on its card. */
  editing?: string;
  minimap: boolean;
  onToggleMinimap: () => void;
  /** The opening view, and Fit view (see fitWorkflow); it shows the minimap when the workflow doesn't fit. */
  onFit: (animate?: boolean) => void;
  /** Opens a step in the details drawer: Enter on a step, or Edit details in its menu. */
  onEdit: (id: string) => void;
}) => {
  const { item, selected } = state;
  const flow = useReactFlow<StepNodeType, Edge>();
  const { screenToFlowPosition } = flow;
  // The first view is set once React Flow has measured every step, and the connections and their labels are laid out.
  const initialized = useNodesInitialized();
  const shown = useRef(false);
  const fit = useRef(onFit);
  useLayoutEffect(() => { fit.current = onFit; }, [onFit]);
  useEffect(() => {
    if (!initialized || shown.current) return;
    shown.current = true;
    const frame = requestAnimationFrame(() => fit.current(false));
    return () => cancelAnimationFrame(frame);
  }, [initialized]);
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow);
  // Steps past the right edge of the view, which the edge fade then marks.
  const overflowEnd = useStore((store) => {
    const [x, , zoom] = store.transform;
    let right = -Infinity;
    for (const node of store.nodeLookup.values()) right = Math.max(right, node.internals.positionAbsolute.x + (node.measured.width ?? 0));
    return right * zoom + x > store.width + 1;
  });
  // React Flow measures nodes and reports their size as changes; a controlled flow has to hand the sizes back.
  const [measured, setMeasured] = useState<Measured>(() => new Map());
  // Selection changes arrive as several callbacks in a row (select one, then unselect the rest), so track the latest here.
  const selection = useRef(selected);
  useLayoutEffect(() => { selection.current = selected; }, [selected]);
  /**
   * Where dragged steps are while a drag runs. Only the canvas re-renders until the drop, which snaps them to the grid
   * and records one undo step, so the rest of the editor does no work per frame.
   */
  const [dragging, setDragging] = useState<ReadonlyMap<string, Point> | null>(null);
  const dragRef = useRef<ReadonlyMap<string, Point> | null>(null);
  const [menu, setMenu] = useState<CanvasMenu | null>(null);
  const [chooser, setChooser] = useState<{ from: string; at: Point } & Anchor | null>(null);
  /** The connection being edited in place, by position, since setting its condition changes its ID. */
  const [edgeEditor, setEdgeEditor] = useState<{ index: number } & Anchor | null>(null);
  const editEdge = (id: string, anchor: Anchor) => {
    const index = item.edges.findIndex((entry) => edgeId(entry) === id);
    if (index >= 0) setEdgeEditor({ index, ...anchor });
  };
  const [panning, setPanning] = useState(false);
  const hovering = useRef(false);

  const chosen = useMemo(() => new Set(selectedSteps(selected)), [selected]);
  const hasSelected = chosen.size > 0 || selected.edge !== undefined;
  const cache = useRef(new Map<string, StepNodeType>());
  /** Steps nothing follows: the end of the flow, where the next step is most likely to be added. */
  const lastSteps = useMemo(() => {
    const from = new Set(item.edges.map((edge) => edge.from));
    return new Set(item.steps.filter((step) => !from.has(step.id)).map((step) => step.id));
  }, [item.steps, item.edges]);
  const nodes = useMemo<StepNodeType[]>(() => {
    const next = new Map<string, StepNodeType>();
    const list = item.steps.map((step) => {
      const position = dragging?.get(step.id) ?? item.layout?.[step.id] ?? { x: 0, y: 0 };
      const isSelected = chosen.has(step.id);
      const size = measured.get(step.id);
      const stepIssues = issues.get(step.id);
      const isRenaming = renaming === step.id;
      const isEditing = editing === step.id;
      const isLast = lastSteps.has(step.id);
      const before = cache.current.get(step.id);
      const sameData = before?.data.step === step && before.data.issues === stepIssues && Boolean(before.data.renaming) === isRenaming
        && Boolean(before.data.editing) === isEditing && Boolean(before.data.last) === isLast;
      // Unchanged steps keep their node object, so React Flow and the memoised card skip them while another step moves.
      const node: StepNodeType = before && sameData && before.position === position && before.selected === isSelected && before.measured === size
        ? before
        : {
          id: step.id, type: "step", position, selected: isSelected, measured: size,
          ariaLabel: `${visibleText(step.label)} (${stepTypes[step.type].name})`,
          // The step the drawer edits is the current one of the set, for assistive technology as well as on its card.
          ...(isEditing ? { domAttributes: { "aria-current": "true" as const } } : {}),
          data: sameData && before ? before.data
            : { step, issues: stepIssues, ...(isRenaming ? { renaming: true } : {}), ...(isEditing ? { editing: true } : {}), ...(isLast ? { last: true } : {}) },
        };
      next.set(step.id, node);
      return node;
    });
    cache.current = next;
    return list;
  }, [item, chosen, measured, issues, renaming, editing, dragging, lastSteps]);

  /** The connections, and for those that show a label, what LabelLayout needs to place it clear of the steps. */
  const { edges, labelSpecs } = useMemo(() => {
    const order = new Map(workflowOrder(item).map((id, i) => [id, i]));
    const labels = new Map(item.steps.map((step) => [step.id, visibleText(step.label)]));
    const specs: LabelSpec[] = [];
    const list = item.edges.filter((edge) => labels.has(edge.from) && labels.has(edge.to)).map((edge): Edge => {
      const id = edgeId(edge);
      // workflowOrder leaves back edges out, so an edge that points at an earlier step closes a loop.
      const back = (order.get(edge.from) ?? 0) >= (order.get(edge.to) ?? 0);
      const condition = edge.when && conditionNames[edge.when];
      const label = back ? `${condition ?? "always"} · max ${edge.max_rounds ?? "?"}` : condition;
      const base = {
        id, source: edge.from, target: edge.to, selected: selected.edge === id, interactionWidth: 24,
        ariaLabel: `Connection from ${labels.get(edge.from)} to ${labels.get(edge.to)}`,
      };
      if (!label) return base;
      const loop = back ? { sourceHandle: loopHandles.out, targetHandle: loopHandles.in, offset: 40 } : {};
      specs.push({ id, source: edge.from, target: edge.to, text: label, back, ...loop });
      return {
        ...base, type: "labelled", label,
        ...(back ? { className: "workflow-edge-back", sourceHandle: loopHandles.out, targetHandle: loopHandles.in, pathOptions: { offset: 40 } } : {}),
      };
    });
    return { edges: list, labelSpecs: specs };
  }, [item, selected.edge]);

  // Select changes from one gesture arrive across onNodesChange and onEdgesChange calls, so they settle together.
  const pending = useRef<{ nodes: Map<string, boolean>; edges: Map<string, boolean> } | null>(null);
  /** Set when a drag starts: pressing a step to move it leaves the selection (and the details drawer) as it was. */
  const keepSelection = useRef(false);
  const settleSelection = () => {
    const changes = pending.current;
    pending.current = null;
    if (!changes) return;
    const picked = [...changes.nodes.values(), ...changes.edges.values()].some(Boolean);
    if (keepSelection.current && !picked) return;
    const current = selection.current;
    const steps = new Set(selectedSteps(current));
    for (const [id, on] of changes.nodes) if (on) steps.add(id); else steps.delete(id);
    const edgesOn = new Set(current.edge ? [current.edge] : []);
    for (const [id, on] of changes.edges) if (on) edgesOn.add(id); else edgesOn.delete(id);
    const newEdge = [...changes.edges].find(([, on]) => on)?.[0];
    const newStep = [...changes.nodes.values()].some(Boolean);
    const next: Selection = newEdge !== undefined && !newStep ? { edge: newEdge }
      : steps.size > 1 ? { steps: [...steps] }
      : steps.size === 1 ? { step: [...steps][0]! }
      : edgesOn.size ? { edge: [...edgesOn].at(-1)! } : {};
    if (sameSelection(next, current)) return;
    selection.current = next;
    dispatch({ type: "select", ...next });
  };
  const queueSelect = (kind: "nodes" | "edges", id: string, on: boolean) => {
    if (!pending.current) {
      pending.current = { nodes: new Map(), edges: new Map() };
      queueMicrotask(settleSelection);
    }
    pending.current[kind].set(id, on);
  };

  const onNodesChange = (changes: NodeChange<StepNodeType>[]) => {
    let sizes: Map<string, { width: number; height: number }> | undefined;
    const live = new Map(dragRef.current ?? []);
    let moved = false;
    let dropped = false;
    const keyed: Record<string, Point> = {};
    for (const change of changes) {
      if (change.type === "dimensions" && change.dimensions) {
        const before = measured.get(change.id);
        if (before?.width !== change.dimensions.width || before.height !== change.dimensions.height) {
          sizes ??= new Map(measured);
          sizes.set(change.id, change.dimensions);
        }
      } else if (change.type === "position") {
        if (change.dragging) {
          if (change.position) live.set(change.id, change.position);
          moved = true;
        } else if (dragRef.current?.has(change.id)) {
          if (change.position) live.set(change.id, change.position);
          dropped = true;
        } else if (change.position) {
          // An arrow key moves a step one grid square (four with Shift); React Flow moves it 5px per square.
          const from = item.layout?.[change.id] ?? { x: 0, y: 0 };
          const squares = (delta: number) => Math.round(delta / 5);
          const base = snapPoint(from);
          keyed[change.id] = { x: base.x + squares(change.position.x - from.x) * GRID, y: base.y + squares(change.position.y - from.y) * GRID };
        }
      } else if (change.type === "select") {
        queueSelect("nodes", change.id, change.selected);
      }
    }
    if (sizes) setMeasured(sizes);
    if (dropped) {
      dragRef.current = null;
      setDragging(null);
      dispatch({ type: "move-steps", to: Object.fromEntries([...live].map(([id, point]) => [id, snapPoint(point)])) });
    } else if (moved) {
      dragRef.current = live;
      setDragging(live);
    }
    if (Object.keys(keyed).length) dispatch({ type: "move-steps", to: keyed });
  };

  const onEdgesChange = (changes: EdgeChange[]) => {
    for (const change of changes) if (change.type === "select") queueSelect("edges", change.id, change.selected);
  };

  /** A connection dropped on empty canvas offers a new step there; dropped on a step's card, it connects to that step. */
  const onConnectEnd = (event: MouseEvent | TouchEvent, connection: FinalConnectionState) => {
    if (connection.isValid || !connection.fromNode || connection.fromHandle?.type !== "source") return;
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    if (!point) return;
    const from = connection.fromNode.id;
    const over = document.elementFromPoint(point.clientX, point.clientY);
    const card = over?.closest<HTMLElement>(".react-flow__node");
    if (card) {
      if (card.dataset.id && card.dataset.id !== from) commands.connect(from, card.dataset.id);
      return;
    }
    if (!over?.closest(".react-flow__pane")) return;
    const at = screenToFlowPosition({ x: point.clientX, y: point.clientY });
    returnTo.current = canvasRef.current;
    setChooser({ from, at: { x: at.x, y: at.y - NODE_SIZE.height / 2 }, x: point.clientX, y: point.clientY });
  };

  const openMenu = (event: React.MouseEvent) => {
    const target = event.target as Element;
    if (target.closest("input, textarea, .react-flow__panel, .react-flow__minimap")) return;
    event.preventDefault();
    remember(target);
    // The context menu key fires without a pointer position, so the menu opens at the step or connection instead.
    const box = (target.closest(".react-flow__node, .react-flow__edge") ?? target).getBoundingClientRect();
    const anchor = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const node = target.closest<HTMLElement>(".react-flow__node")?.dataset.id;
    const edge = target.closest<SVGElement>(".react-flow__edge")?.dataset.id;
    const group = selectedSteps(selection.current);
    if (target.closest(".react-flow__nodesselection") || (node !== undefined && group.length > 1 && group.includes(node))) {
      setMenu({ kind: "group", ...anchor });
    } else if (node !== undefined) {
      if (!group.includes(node)) {
        selection.current = { step: node };
        dispatch({ type: "select", step: node });
      }
      setMenu({ kind: "step", id: node, ...anchor });
    } else if (edge !== undefined) {
      dispatch({ type: "select", edge });
      setMenu({ kind: "edge", id: edge, ...anchor });
    } else {
      setMenu({ kind: "pane", at: screenToFlowPosition(anchor), ...anchor });
    }
  };

  // Space held over the canvas pans with a drag, from anywhere, steps included.
  useEffect(() => {
    const plain = (event: KeyboardEvent) => event.target instanceof Element
      && !event.target.closest("input, textarea, select, button, a, [contenteditable], [role='button'], [role='menuitem'], [role='option'], .react-flow__node, .react-flow__edge");
    const down = (event: KeyboardEvent) => {
      if (event.key !== " " || event.repeat || !hovering.current || !plain(event) || dialogOpen()) return;
      event.preventDefault();
      setPanning(true);
    };
    const up = (event: KeyboardEvent) => { if (event.key === " ") setPanning(false); };
    const stop = () => setPanning(false);
    document.addEventListener("keydown", down);
    document.addEventListener("keyup", up);
    window.addEventListener("blur", stop);
    return () => {
      document.removeEventListener("keydown", down);
      document.removeEventListener("keyup", up);
      window.removeEventListener("blur", stop);
    };
  }, []);

  const edge = edgeEditor ? item.edges[edgeEditor.index] : undefined;
  const labelOf = (id: string) => visibleText(item.steps.find((step) => step.id === id)?.label ?? id);
  const menuStep = menu?.kind === "step" ? item.steps.find((step) => step.id === menu.id) : undefined;
  const group = selectedSteps(selected);
  const menuAnchor = useMemo(() => menu && pointAnchor(menu), [menu]);
  const chooserAnchor = useMemo(() => chooser && pointAnchor(chooser), [chooser]);
  const edgeAnchor = useMemo(() => edgeEditor && pointAnchor(edgeEditor), [edgeEditor]);
  const edgePopup = useRef<HTMLDivElement>(null);
  // Focus goes back to what a menu or popover was opened on (a step or connection), or else to the canvas.
  const returnTo = useRef<HTMLElement | null>(null);
  const remember = (target: EventTarget | null) => {
    const element = target instanceof Element ? target.closest<HTMLElement>(".react-flow__node, .react-flow__edge") : null;
    returnTo.current = element ?? canvasRef.current;
  };
  const returnFocus = () => (returnTo.current?.isConnected ? returnTo.current : canvasRef.current);

  return <div ref={canvasRef} className="workflow-canvas" role="region" aria-label="Workflow canvas" tabIndex={-1}
    data-panning={panning ? "" : undefined} data-dragging={dragging ? "" : undefined} data-overflow-end={overflowEnd ? "" : undefined}
    onPointerEnter={() => { hovering.current = true; }} onPointerLeave={() => { hovering.current = false; }}
    onContextMenu={openMenu}
    // A step that takes focus (Tab, or after it's added) is brought fully into view, so its card and menu can be reached.
    onFocus={(event) => {
      const id = (event.target as Element).closest<HTMLElement>(".react-flow__node")?.dataset.id;
      if (id !== undefined && canvasRef.current && !dragRef.current) panIntoView(flow, id, viewArea(canvasRef.current));
    }}
    onKeyDown={(event) => {
      const target = event.target as Element;
      if (event.target !== event.currentTarget && target.closest("input, textarea, button, [role='menu']")) return;
      const node = target.closest<HTMLElement>(".react-flow__node")?.dataset.id;
      const edgeTarget = target.closest<SVGElement>(".react-flow__edge");
      if (node !== undefined && event.key === "Enter" && !event.shiftKey) {
        // React Flow selects the step on Enter; the editor also opens it, so a keyboard user lands in its fields.
        onEdit(node);
      } else if (node !== undefined && event.key === "F2") {
        event.preventDefault();
        commands.startRename(node);
      } else if (edgeTarget?.dataset.id && event.key === "Enter") {
        const box = edgeTarget.getBoundingClientRect();
        remember(edgeTarget);
        editEdge(edgeTarget.dataset.id, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
      }
    }}
    onDragOver={(event) => {
      if (!event.dataTransfer.types.includes(stepDragType)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }}
    onDrop={(event) => {
      const type = event.dataTransfer.getData(stepDragType);
      if (!isStepType(type)) return;
      event.preventDefault();
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      commands.addStep(type, { x: point.x - NODE_SIZE.width / 2, y: point.y - NODE_SIZE.height / 2 });
    }}>
    <StepActions value={commands}><LabelLayout specs={labelSpecs} dragging={dragging !== null} editing={editing} canvasRef={canvasRef}>
      <ReactFlow<StepNodeType, Edge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
        onConnect={({ source, target }) => commands.connect(source, target)}
        onConnectEnd={onConnectEnd}
        // A click on the body of a step that was already the only selection opens its details; its menus and title keep their own clicks.
        onNodeClick={(event, clicked) => {
          if (clicked.selected && chosen.size === 1 && !event.shiftKey && !event.metaKey && !event.ctrlKey
            && !(event.target as Element).closest("button, input, a, .workflow-node-title, [role='menu']")) onEdit(clicked.id);
        }}
        onNodeDragStart={() => { keepSelection.current = true; }}
        onNodeDragStop={() => { keepSelection.current = false; }}
        onEdgeClick={(event, clicked) => {
          remember(event.target);
          editEdge(clicked.id, { x: event.clientX, y: event.clientY });
        }}
        // React Flow listens for Delete and Backspace on the whole page, so a dialog button with focus would delete the selection.
        onBeforeDelete={async () => !dialogOpen()}
        onDelete={({ nodes: removed, edges: cut }) => commands.removeIds({ steps: removed.map((node) => node.id), edges: cut.map((entry) => entry.id) })}
        nodesDraggable nodesConnectable nodesFocusable edgesFocusable elementsSelectable selectNodesOnDrag={false}
        snapGrid={[GRID, GRID]} minZoom={MIN_ZOOM} maxZoom={MAX_ZOOM}
        deleteKeyCode={["Delete", "Backspace"]} multiSelectionKeyCode={["Shift", "Meta", "Control"]} selectionKeyCode="Shift"
        selectionMode={SelectionMode.Partial} panActivationKeyCode={null}
        panOnDrag={[0, 1]} panOnScroll zoomOnScroll={false} zoomOnPinch zoomActivationKeyCode={["Meta", "Control"]}
        zoomOnDoubleClick={false} preventScrolling autoPanOnNodeDrag autoPanOnConnect autoPanOnNodeFocus={false}
        defaultEdgeOptions={{ type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed, color: "var(--field-border)" } }}
        ariaLabelConfig={ariaLabels} attributionPosition="bottom-right">
        <Background gap={GRID} />
        <ViewControls minimap={minimap} onToggleMinimap={onToggleMinimap} onFit={() => onFit()} />
        {minimap ? <MiniMap pannable zoomable position="bottom-right" className="workflow-minimap" ariaLabel="Minimap"
          nodeBorderRadius={8} nodeStrokeWidth={0} style={minimapSize(narrow)} />
          // The minimap's room while it's off, so the opening fit can keep steps clear of it before it shows.
          : <Panel position="bottom-right" className="workflow-minimap workflow-minimap-slot" aria-hidden="true" style={minimapSize(narrow)} />}
        {/* Where each dragged step will land: the step follows the pointer, and snaps to this outline on release. */}
        {dragging && <ViewportPortal>
          {[...dragging].map(([id, point]) => {
            const spot = snapPoint(point);
            const size = measured.get(id) ?? NODE_SIZE;
            return <div key={id} className="workflow-snap-ghost" aria-hidden="true"
              style={{ transform: `translate(${spot.x}px, ${spot.y}px)`, inlineSize: size.width, blockSize: size.height }} />;
          })}
        </ViewportPortal>}
      </ReactFlow>
    </LabelLayout></StepActions>
    {item.steps.length > 0 && !hasSelected && !editing && <p className="workflow-canvas-hint muted" aria-hidden="true">Select a step to edit it</p>}
    {item.steps.length === 0 && <div className="workflow-canvas-empty">
      <div className="workflow-canvas-empty-card">
        <p><strong>No steps yet.</strong></p>
        <p className="muted">Drag a step from the palette, right-click the canvas, or press <kbd>{/Mac|iPhone|iPad/u.test(navigator.platform) ? "⌘K" : "Ctrl+K"}</kbd> to add one.</p>
        <Button type="button" onClick={() => commands.addStep("agent")}><Plus aria-hidden="true" />Add an agent step</Button>
      </div>
    </div>}

    {/* The right-click menu: a step, a group of steps, a connection, or empty canvas. */}
    <Menu.Root key={menu ? `${menu.kind}:${"id" in menu ? menu.id : ""}:${menu.x}:${menu.y}` : "menu"} open={menu !== null} modal={false}
      onOpenChange={(open) => { if (!open) setMenu(null); }}>
      <Menu.Portal>
        <Menu.Positioner className="choice-positioner" positionMethod="fixed" anchor={menuAnchor ?? undefined} side="bottom" align="start"
          sideOffset={2} collisionPadding={8}>
          <Menu.Popup className="choice-popup workflow-context-menu" finalFocus={returnFocus} onKeyDown={keepKeys}
            aria-label={menu?.kind === "pane" ? "Canvas actions" : menu?.kind === "edge" ? "Connection actions" : menu?.kind === "group" ? "Selected steps actions" : "Step actions"}>
            {menu?.kind === "step" && menuStep && <StepMenuItems step={menuStep} commands={commands} />}
            {menu?.kind === "group" && <>
              <Menu.Item className="choice-option workflow-menu-item" onClick={() => commands.duplicateSteps(group)}>Duplicate {group.length} steps</Menu.Item>
              <Menu.Item className="choice-option workflow-menu-item" onClick={() => commands.copy(group)}>Copy {group.length} steps</Menu.Item>
              <Menu.Separator className="workflow-menu-separator" />
              <Menu.Item className="choice-option workflow-menu-item" data-danger="" onClick={() => commands.removeIds({ steps: group, edges: [] })}>
                Delete {group.length} steps
              </Menu.Item>
            </>}
            {menu?.kind === "edge" && <>
              <Menu.Item className="choice-option workflow-menu-item" onClick={() => editEdge(menu.id, menu)}>
                Set condition…
              </Menu.Item>
              <Menu.Item className="choice-option workflow-menu-item" data-danger="" onClick={() => commands.removeIds({ steps: [], edges: [menu.id] })}>
                Delete connection
              </Menu.Item>
            </>}
            {menu?.kind === "pane" && <>
              {(["agent", "gate", "check"] as const).map((type) => <Menu.Item key={type} className="choice-option workflow-menu-item"
                onClick={() => commands.addStep(type, { x: menu.at.x - NODE_SIZE.width / 2, y: menu.at.y - NODE_SIZE.height / 2 })}>
                Add {stepTypes[type].name.toLowerCase()} here
              </Menu.Item>)}
              <Menu.Item className="choice-option workflow-menu-item" disabled={!commands.canPaste()} onClick={() => commands.paste(menu.at)}>
                Paste here
              </Menu.Item>
              <Menu.Separator className="workflow-menu-separator" />
              <Menu.Item className="choice-option workflow-menu-item" disabled={item.steps.length === 0} onClick={commands.selectAll}>Select all steps</Menu.Item>
              <Menu.Item className="choice-option workflow-menu-item" disabled={item.steps.length === 0} onClick={commands.autoLayout}>Auto-layout</Menu.Item>
              <Menu.Item className="choice-option workflow-menu-item" disabled={item.steps.length === 0} onClick={() => onFit()}>Fit view</Menu.Item>
            </>}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>

    {/* A connection dropped on empty canvas asks what step to add there. */}
    <Menu.Root key={chooser ? `${chooser.x}:${chooser.y}` : "chooser"} open={chooser !== null} modal={false}
      onOpenChange={(open) => { if (!open) setChooser(null); }}>
      <Menu.Portal>
        <Menu.Positioner className="choice-positioner" positionMethod="fixed" anchor={chooserAnchor ?? undefined} side="bottom" align="start"
          sideOffset={4} collisionPadding={8}>
          <Menu.Popup className="choice-popup" aria-label={chooser ? `Add a step after ${labelOf(chooser.from)}` : undefined}
            finalFocus={returnFocus} onKeyDown={keepKeys}>
            {chooser && <StepTypeItems onPick={(type) => commands.addStep(type, chooser.at, chooser.from)} />}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>

    {/* Clicking a connection, or Enter on one, sets its condition and limit in place. */}
    <Popover.Root open={edge !== undefined}
      onOpenChange={(open) => {
        if (open) return;
        setEdgeEditor(null);
        // Focus goes back to the connection (or the canvas) once the popover has gone.
        setTimeout(() => {
          const active = document.activeElement;
          if (!active || active === document.body) returnFocus()?.focus({ preventScroll: true });
        }, 0);
      }}>
      <Popover.Portal>
        <Popover.Positioner className="filter-positioner" positionMethod="fixed" anchor={edgeAnchor ?? undefined} side="bottom" align="center"
          sideOffset={8} collisionPadding={8}>
          <Popover.Popup ref={edgePopup} className="filter-popup workflow-edge-popover" finalFocus={false}
            initialFocus={() => edgePopup.current?.querySelector<HTMLElement>('[role="combobox"]') ?? true} onKeyDown={(event) => {
            if (event.key === "Delete" || event.key === "Backspace") event.stopPropagation();
          }}>
            {edge && <>
              <div className="workflow-edge-popover-head">
                <Popover.Title className="workflow-edge-popover-title">{labelOf(edge.from)} → {labelOf(edge.to)}</Popover.Title>
                <Popover.Close render={<Button type="button" variant="ghost" size="icon" aria-label="Close" />}><X aria-hidden="true" /></Popover.Close>
              </div>
              <EdgeFields item={item} edge={edge} dispatch={dispatch} compact />
              <div className="workflow-edge-popover-actions">
                <Button type="button" variant="danger" onClick={() => {
                  setEdgeEditor(null);
                  commands.removeIds({ steps: [], edges: [edgeId(edge)] });
                }}>Delete connection</Button>
              </div>
            </>}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  </div>;
};
