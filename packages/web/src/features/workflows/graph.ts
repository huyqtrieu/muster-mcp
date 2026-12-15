import { useCallback, useMemo, useReducer } from "react";
import { canonicalize, producedKind, workflowOrder } from "@std/core";
import type { WorkflowItem } from "@std/core";

export type WorkflowStep = WorkflowItem["steps"][number];
export type WorkflowEdge = WorkflowItem["edges"][number];
export type Point = { x: number; y: number };
export type Layout = NonNullable<WorkflowItem["layout"]>;
export type Condition = NonNullable<WorkflowEdge["when"]>;

/** One step, one connection, or (`steps`) two or more steps picked together with a box or Shift-click. */
export type Selection = { step?: string; edge?: string; steps?: string[] };
export type GraphState = { item: WorkflowItem; selected: Selection };
/** The workflow fields the details drawer edits as Workflow details. The ID can't change after the first save. */
export type ItemField = "name" | "description" | "assignment_defaults";

export type GraphAction =
  /** `from` connects the new step after an existing one in the same undo step. */
  | { type: "add-step"; step: WorkflowStep; at: Point; from?: { id: string; when?: Condition; max_rounds?: number } }
  /** `dragging` moves coalesce into one undo step that closes with an "end-drag" action. */
  | { type: "move-step"; id: string; to: Point; dragging?: boolean }
  /** Moves several steps at once, such as the end of a drag, as one undo step. */
  | { type: "move-steps"; to: Record<string, Point> }
  | { type: "remove"; ids: { steps: string[]; edges: string[] } }
  | { type: "connect"; from: string; to: string; when?: Condition; max_rounds?: number }
  /** Adds pasted or duplicated steps, the connections among them and their positions, and selects them. */
  | { type: "insert"; steps: WorkflowStep[]; edges: WorkflowEdge[]; layout: Layout }
  /** `typing` names the text field a keystroke edits; consecutive keystrokes in one field coalesce into one undo step. */
  | { type: "update-step"; id: string; patch: Partial<WorkflowStep>; typing?: string }
  | { type: "update-edge"; id: string; patch: Partial<WorkflowEdge> }
  /** Edits the workflow's own fields; `typing` coalesces keystrokes in one field the way update-step does. */
  | { type: "update-item"; patch: Partial<Pick<WorkflowItem, ItemField>>; typing?: string }
  | { type: "auto-layout" }
  | { type: "select"; step?: string; edge?: string; steps?: string[] };

/** Core treats edges as duplicates only when from, to and when all match. */
export const edgeId = (edge: Pick<WorkflowEdge, "from" | "to" | "when">) => `${edge.from}->${edge.to}:${edge.when ?? "always"}`;

/** The first free step ID: `base`, then `base-2`, `base-3` and so on. */
export function nextStepId(item: WorkflowItem, base: string): string {
  const taken = new Set(item.steps.map((step) => step.id));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export const COLUMN_STEP = 240;
export const ROW_STEP = 120;

/** Columns follow the longest forward path from a start step; rows count the steps already in that column. */
export function autoLayout(item: WorkflowItem): Layout {
  const order = workflowOrder(item);
  const position = new Map(order.map((id, i) => [id, i]));
  const depth = new Map<string, number>();
  for (const id of order) {
    // Back edges point from a later step to an earlier one in this order, so only forward edges set a depth.
    const parents = item.edges.filter((edge) => edge.to === id && (position.get(edge.from) ?? Infinity) < position.get(id)!);
    depth.set(id, Math.max(0, ...parents.map((edge) => depth.get(edge.from)! + 1)));
  }
  const rows = new Map<number, number>();
  const layout: Layout = {};
  // Steps workflowOrder could not place (a malformed draft) stay in the first column below the rest.
  const ids = [...order, ...item.steps.map((step) => step.id).filter((id) => !position.has(id))];
  for (const id of new Set(ids)) {
    const column = depth.get(id) ?? 0;
    const row = rows.get(column) ?? 0;
    rows.set(column, row + 1);
    layout[id] = { x: column * COLUMN_STEP, y: row * ROW_STEP };
  }
  return layout;
}

/** A step card's footprint in flow coordinates, used to keep new steps from landing on others. */
export const NODE_SIZE = { width: 208, height: 64 };
export const GRID = 20;

export const snapPoint = ({ x, y }: Point): Point => ({ x: Math.round(x / GRID) * GRID, y: Math.round(y / GRID) * GRID });

/** `point` snapped to the grid, moved down a row at a time until no step sits there. */
export function freeSpot(item: WorkflowItem, point: Point): Point {
  const taken = Object.values(item.layout ?? {});
  let spot = snapPoint(point);
  for (let tries = 0; tries < 50 && taken.some((other) =>
    Math.abs(other.x - spot.x) < NODE_SIZE.width && Math.abs(other.y - spot.y) < NODE_SIZE.height + GRID); tries++) {
    spot = { x: spot.x, y: spot.y + ROW_STEP };
  }
  return spot;
}

/** True when `to` already leads to `from`, so a connection from `from` to `to` would close a loop. */
function reaches(item: WorkflowItem, start: string, goal: string): boolean {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length) {
    const current = stack.pop()!;
    if (current === goal) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const edge of item.edges) if (edge.from === current) stack.push(edge.to);
  }
  return false;
}

/**
 * What a new connection needs so it isn't an error the moment it's drawn: a gate or a review decides with approved or
 * changes requested, a check with passed or failed (the first outcome not already used), and a loop back needs a limit.
 */
export function newConnection(item: WorkflowItem, from: string, to: string): { when?: Condition; max_rounds?: number } {
  const source = item.steps.find((step) => step.id === from);
  if (!source) return {};
  const outcomes: [Condition, Condition] | undefined = source.type === "check" ? ["passed", "failed"]
    : source.type === "gate" || producedKind(source) === "review" ? ["approved", "changes_requested"] : undefined;
  const used = new Set(item.edges.filter((edge) => edge.from === from).map((edge) => edge.when));
  const loop = from === to || reaches(item, to, from);
  // A loop back runs on the second outcome (changes requested, failed); a forward path on the first unless it's taken.
  const when = outcomes && (loop || (used.has(outcomes[0]) && !used.has(outcomes[1])) ? outcomes[1] : outcomes[0]);
  return { ...(when ? { when } : {}), ...(loop ? { max_rounds: 3 } : {}) };
}

/** Steps copied for pasting: the steps, the connections among them, and where they sat. */
export type Clip = { steps: WorkflowStep[]; edges: WorkflowEdge[]; layout: Layout };

export function copySteps(item: WorkflowItem, ids: readonly string[]): Clip | undefined {
  const chosen = new Set(ids);
  const steps = item.steps.filter((step) => chosen.has(step.id));
  if (!steps.length) return undefined;
  return {
    steps: structuredClone(steps),
    edges: structuredClone(item.edges.filter((edge) => chosen.has(edge.from) && chosen.has(edge.to))),
    layout: Object.fromEntries(steps.map((step) => [step.id, item.layout?.[step.id] ?? { x: 0, y: 0 }])),
  };
}

/**
 * Copies of a clip's steps under free IDs, ready to insert: `offset` shifts them from where they were copied, `at` puts
 * the copy's top left corner there. References among the copied steps follow the new IDs; labels gain "copy" when taken.
 */
export function pasteClip(item: WorkflowItem, clip: Clip, place: { offset: Point } | { at: Point }): Extract<GraphAction, { type: "insert" }> {
  const ids = new Map<string, string>();
  let working = item;
  for (const step of clip.steps) {
    const id = nextStepId(working, step.id.replace(/-\d+$/u, ""));
    ids.set(step.id, id);
    working = { ...working, steps: [...working.steps, { ...step, id }] };
  }
  const rename = (id: string) => ids.get(id) ?? id;
  const labels = new Set(item.steps.map((step) => step.label));
  const steps = clip.steps.map((step) => without({
    ...structuredClone(step), id: rename(step.id), label: labels.has(step.label) ? `${step.label} copy` : step.label,
    inputs: step.inputs?.map(rename), independent_of: step.independent_of === undefined ? undefined : rename(step.independent_of),
  }));
  const edges = clip.edges.map((edge) => ({ ...edge, from: rename(edge.from), to: rename(edge.to) }));
  const points = Object.values(clip.layout);
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  const shift = "at" in place ? { x: place.at.x - left, y: place.at.y - top } : place.offset;
  const layout = Object.fromEntries(Object.entries(clip.layout).map(([id, point]) =>
    [rename(id), snapPoint({ x: point.x + shift.x, y: point.y + shift.y })]));
  return { type: "insert", steps, edges, layout };
}

const without = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;

/** Drops what no longer exists; a group of one is a single step, and a group of steps leaves no connection selected. */
const prune = (selected: Selection, item: WorkflowItem): Selection => {
  const has = (id: string) => item.steps.some((step) => step.id === id);
  const group = [...new Set(selected.steps ?? [])].filter(has);
  if (group.length > 1) return { steps: group };
  const step = selected.step !== undefined && has(selected.step) ? selected.step : group[0];
  return {
    ...(step !== undefined ? { step } : {}),
    ...(selected.edge !== undefined && item.edges.some((edge) => edgeId(edge) === selected.edge) ? { edge: selected.edge } : {}),
  };
};

/** Every step the selection covers. */
export const selectedSteps = (selected: Selection): string[] => selected.steps ?? (selected.step !== undefined ? [selected.step] : []);

const sameItem = (a: WorkflowItem, b: WorkflowItem) => JSON.stringify(a) === JSON.stringify(b);

/** Pure: an action that would change nothing, or would reuse a taken step or edge ID, returns `state` itself. */
export function reduceGraph(state: GraphState, action: GraphAction): GraphState {
  const { item } = state;
  switch (action.type) {
    case "add-step": {
      if (item.steps.some((step) => step.id === action.step.id)) return state;
      const { from } = action;
      const linked = from !== undefined && item.steps.some((step) => step.id === from.id);
      const edge: WorkflowEdge | undefined = linked
        ? without({ from: from.id, to: action.step.id, when: from.when, max_rounds: from.max_rounds }) : undefined;
      return {
        item: {
          ...item, steps: [...item.steps, action.step], ...(edge ? { edges: [...item.edges, edge] } : {}),
          layout: { ...item.layout, [action.step.id]: action.at },
        },
        selected: { step: action.step.id },
      };
    }
    case "move-steps": {
      const moves = Object.entries(action.to).filter(([id, to]) => {
        const current = item.layout?.[id];
        return item.steps.some((step) => step.id === id) && (current?.x !== to.x || current.y !== to.y);
      });
      if (!moves.length) return state;
      return { ...state, item: { ...item, layout: { ...item.layout, ...Object.fromEntries(moves) } } };
    }
    case "insert": {
      const taken = new Set(item.steps.map((step) => step.id));
      if (!action.steps.length || action.steps.some((step) => taken.has(step.id))) return state;
      const ids = action.steps.map((step) => step.id);
      return {
        item: { ...item, steps: [...item.steps, ...action.steps], edges: [...item.edges, ...action.edges], layout: { ...item.layout, ...action.layout } },
        selected: ids.length === 1 ? { step: ids[0] } : { steps: ids },
      };
    }
    case "move-step": {
      const current = item.layout?.[action.id];
      if (!item.steps.some((step) => step.id === action.id) || (current?.x === action.to.x && current.y === action.to.y)) return state;
      return { ...state, item: { ...item, layout: { ...item.layout, [action.id]: action.to } } };
    }
    case "remove": {
      const steps = new Set(action.ids.steps);
      const edges = new Set(action.ids.edges);
      const layout = Object.fromEntries(Object.entries(item.layout ?? {}).filter(([id]) => !steps.has(id)));
      const next: WorkflowItem = {
        ...item,
        steps: item.steps.filter((step) => !steps.has(step.id)),
        edges: item.edges.filter((edge) => !steps.has(edge.from) && !steps.has(edge.to) && !edges.has(edgeId(edge))),
        ...(item.layout ? { layout } : {}),
      };
      if (next.steps.length === item.steps.length && next.edges.length === item.edges.length) return state;
      return { item: next, selected: prune(state.selected, next) };
    }
    case "connect": {
      const known = (id: string) => item.steps.some((step) => step.id === id);
      const edge: WorkflowEdge = without({ from: action.from, to: action.to, when: action.when, max_rounds: action.max_rounds });
      if (action.from === action.to || !known(action.from) || !known(action.to)) return state;
      if (item.edges.some((existing) => edgeId(existing) === edgeId(edge))) return state;
      return { item: { ...item, edges: [...item.edges, edge] }, selected: { edge: edgeId(edge) } };
    }
    case "update-step": {
      if (!item.steps.some((step) => step.id === action.id)) return state;
      const to = action.patch.id ?? action.id;
      if (to !== action.id && item.steps.some((step) => step.id === to)) return state;
      const rename = (id: string) => (id === action.id ? to : id);
      const updated = without({ ...item.steps.find((step) => step.id === action.id)!, ...action.patch });
      // Only an agent step can be independent of another, or be what another is independent of; a step that stops
      // being one drops both, so no hidden setting is left behind to fail validation.
      const demoted = updated.type !== "agent";
      const next: WorkflowItem = {
        ...item,
        steps: item.steps.map((step) => step.id === action.id
          ? (demoted ? without({ ...updated, independent_of: undefined }) : updated)
          : demoted && step.independent_of === action.id ? without({ ...step, independent_of: undefined }) : step),
        edges: to === action.id ? item.edges : item.edges.map((edge) => ({ ...edge, from: rename(edge.from), to: rename(edge.to) })),
        ...(item.layout && to !== action.id
          ? { layout: Object.fromEntries(Object.entries(item.layout).map(([id, point]) => [rename(id), point])) }
          : {}),
      };
      if (sameItem(next, item)) return state;
      const edge = state.selected.edge === undefined ? undefined
        : item.edges.findIndex((existing) => edgeId(existing) === state.selected.edge);
      return {
        item: next,
        selected: {
          ...(state.selected.step === undefined ? {} : { step: rename(state.selected.step) }),
          ...(state.selected.steps === undefined ? {} : { steps: state.selected.steps.map(rename) }),
          ...(edge === undefined || edge < 0 ? {} : { edge: edgeId(next.edges[edge]!) }),
        },
      };
    }
    case "update-edge": {
      const index = item.edges.findIndex((edge) => edgeId(edge) === action.id);
      if (index < 0) return state;
      const updated = without({ ...item.edges[index]!, ...action.patch });
      if (JSON.stringify(updated) === JSON.stringify(item.edges[index])) return state;
      if (item.edges.some((edge, i) => i !== index && edgeId(edge) === edgeId(updated))) return state;
      const edges = item.edges.map((edge, i) => (i === index ? updated : edge));
      return { item: { ...item, edges }, selected: { ...state.selected, ...(state.selected.edge === action.id ? { edge: edgeId(updated) } : {}) } };
    }
    case "update-item": {
      const next = without({ ...item, ...action.patch });
      return sameItem(next, item) ? state : { ...state, item: next };
    }
    case "auto-layout": {
      const next = { ...item, layout: autoLayout(item) };
      return layoutKey(next) === layoutKey(item) ? state : { ...state, item: next };
    }
    case "select":
      return { ...state, selected: prune({ step: action.step, edge: action.edge, steps: action.steps }, item) };
  }
}

// History

export const HISTORY_LIMIT = 100;

export type History = {
  past: GraphState[];
  present: GraphState;
  future: GraphState[];
  /** The state a drag started from, while moves are being coalesced. */
  drag?: GraphState;
  /** The step and text field the latest entry was typed into, while keystrokes there are being coalesced. */
  typing?: string;
  /** The item as last saved (or loaded), which `dirty` compares against. */
  saved: WorkflowItem;
};
/** "mark-saved" records the item a save sent as the new baseline; it is not an undo step. */
export type EditorAction = GraphAction | { type: "end-drag" } | { type: "mark-saved"; item: WorkflowItem };
export type HistoryAction = EditorAction | { type: "undo" } | { type: "redo" };

/** `saved` is the baseline `dirty` compares against; it differs from `item` when the history opens over unsaved edits. */
export const createHistory = (item: WorkflowItem, saved: WorkflowItem = item): History =>
  ({ past: [], present: { item, selected: {} }, future: [], saved });

const record = (past: GraphState[], state: GraphState) => [...past, state].slice(-HISTORY_LIMIT);

function endDrag(history: History): History {
  if (!history.drag) return history;
  const { drag, ...rest } = history;
  // A drag that ended where it began leaves no entry behind.
  if (drag.item === history.present.item || JSON.stringify(drag.item.layout) === JSON.stringify(history.present.item.layout)) return rest;
  return { ...rest, past: record(rest.past, drag), future: [] };
}

export function historyReducer(history: History, action: HistoryAction): History {
  switch (action.type) {
    case "end-drag":
      return endDrag(history);
    case "mark-saved":
      return { ...history, saved: action.item };
    case "undo":
    case "redo": {
      const { typing: _typing, ...settled } = endDrag(history);
      const source = action.type === "undo" ? settled.past : settled.future;
      const target = source.at(-1);
      if (!target) return settled;
      const kept = source.slice(0, -1);
      const present = { item: target.item, selected: prune(target.selected, target.item) };
      return action.type === "undo"
        ? { ...settled, past: kept, present, future: [settled.present, ...settled.future] }
        : { ...settled, past: record(settled.past, settled.present), present, future: kept };
    }
    case "select": {
      const { typing: _typing, ...rest } = history;
      return { ...rest, present: reduceGraph(history.present, action) };
    }
    case "move-step": {
      const present = reduceGraph(history.present, action);
      if (present === history.present) return history;
      const { typing: _typing, ...rest } = history;
      if (action.dragging) return { ...rest, present, drag: history.drag ?? history.present };
      const settled = endDrag(rest);
      return { ...settled, past: record(settled.past, settled.present), present, future: [] };
    }
    default: {
      const { typing: last, ...settled } = endDrag(history);
      const present = reduceGraph(settled.present, action);
      if (present === settled.present) return history.drag ? endDrag(history) : history;
      // Step IDs can't contain "@", so a workflow field never shares a key with a step's.
      const typing = action.type === "update-step" && action.typing !== undefined ? `${action.id}:${action.typing}`
        : action.type === "update-item" && action.typing !== undefined ? `@workflow:${action.typing}` : undefined;
      // A keystroke in the field the latest entry was typed into extends that entry instead of recording another.
      if (typing !== undefined && typing === last) return { ...settled, present, future: [], typing };
      return { ...settled, past: record(settled.past, settled.present), present, future: [], ...(typing !== undefined ? { typing } : {}) };
    }
  }
}

// Canonical JSON leaves out layout and fails on drafts the schema would reject, so fall back to plain JSON there.
function contentKey(item: WorkflowItem): string {
  try {
    return canonicalize(item);
  } catch {
    const { layout: _layout, ...content } = item;
    return JSON.stringify(content);
  }
}

const layoutKey = (item: WorkflowItem) => JSON.stringify(Object.entries(item.layout ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** True when the item's content or its layout differs from the item the history started with. */
export function isDirty(initial: WorkflowItem, current: WorkflowItem): boolean {
  // The layout is the cheaper check and the one a drag changes, so it runs first.
  return layoutKey(initial) !== layoutKey(current) || contentKey(initial) !== contentKey(current);
}

export function useGraphHistory(initial: WorkflowItem, saved: WorkflowItem = initial) {
  const [history, dispatch] = useReducer(historyReducer, initial, (item) => createHistory(item, saved));
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);
  const dirty = useMemo(() => isDirty(history.saved, history.present.item), [history.saved, history.present.item]);
  return {
    state: history.present,
    dispatch: dispatch as (action: EditorAction) => void,
    undo,
    redo,
    canUndo: history.past.length > 0 || history.drag !== undefined,
    canRedo: history.future.length > 0,
    dirty,
  };
}
