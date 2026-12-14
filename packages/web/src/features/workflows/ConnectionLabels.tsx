import {
  BaseEdge, getSmoothStepPath, Position, useStore, type EdgeProps, type InternalNode,
} from "@xyflow/react";
import { createContext, memo, useContext, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { NODE_SIZE } from "./graph.ts";
import { midpoint, pathPoints, placeLabels, type Box, type LabelRequest, type PlacedLabel, type Point } from "./labels.ts";
import type { StepNodeType } from "./StepNode.tsx";
import { recordExtent } from "./view.ts";

/** A connection that shows a label: its condition, and for a loop its limit. */
export type LabelSpec = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  /** How far the route runs out from a handle before it turns (React Flow's step offset). */
  offset?: number;
  text: string;
  back: boolean;
};

/** The label's padding inside its background, and its height: one line of meta text (12px). */
const padding: [number, number] = [6, 3];
const labelHeight = 22;
/** The "Editing" tag above the step the details drawer is open on. */
const editingTag = 26;
/** The "Add a step after" button beside a card's bottom right corner: 8px out, 24px square. */
const addButton = { gap: 8, size: 24 };

const widths = new Map<string, number>();
let measure: CanvasRenderingContext2D | null | undefined;
/** A label's width, measured in the canvas's font with a little to spare, so a label never ends up wider than its spot. */
const labelWidth = (text: string) => {
  const known = widths.get(text);
  if (known !== undefined) return known;
  measure ??= document.createElement("canvas").getContext("2d");
  let width = text.length * 7;
  if (measure) {
    measure.font = `400 12px ${getComputedStyle(document.body).fontFamily}`;
    width = measure.measureText(text).width;
  }
  const total = Math.ceil(width * 1.06) + padding[0] * 2 + 2;
  widths.set(text, total);
  return total;
};

/** Where React Flow draws a connection's end: the handle's edge facing out, as in its own edge positioning. */
const handleAt = (node: InternalNode<StepNodeType>, kind: "source" | "target", id: string | undefined) => {
  const bounds = node.internals.handleBounds?.[kind] ?? [];
  const handle = id ? bounds.find((entry) => entry.id === id) : bounds[0];
  if (!handle) return null;
  const x = node.internals.positionAbsolute.x + handle.x;
  const y = node.internals.positionAbsolute.y + handle.y;
  const { width, height, position } = handle;
  const point = position === Position.Top ? { x: x + width / 2, y } : position === Position.Right ? { x: x + width, y: y + height / 2 }
    : position === Position.Bottom ? { x: x + width / 2, y: y + height } : { x, y: y + height / 2 };
  return { ...point, position };
};

const Placements = createContext<ReadonlyMap<string, PlacedLabel>>(new Map());

/**
 * Works out where every connection label goes, from the same step positions React Flow draws the connections from, and
 * hands the answer to the connections below it. While a step is dragged, labels keep their spot relative to their
 * connection where they can.
 */
export const LabelLayout = ({ specs, dragging, editing, canvasRef, children }: {
  specs: LabelSpec[];
  dragging: boolean;
  editing?: string;
  canvasRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) => {
  // The lookup is updated in place, so the node list (a new array on every move or resize) says when to look again.
  const nodes = useStore((store) => store.nodes);
  const lookup = useStore((store) => store.nodeLookup) as Map<string, InternalNode<StepNodeType>>;
  const settled = useRef<ReadonlyMap<string, Point>>(new Map());
  const layout = useMemo(() => {
    void nodes;
    const cards: Box[] = [];
    for (const node of lookup.values()) {
      const { x, y } = node.internals.positionAbsolute;
      const right = x + (node.measured.width ?? NODE_SIZE.width);
      const bottom = y + (node.measured.height ?? NODE_SIZE.height);
      cards.push({ left: x, top: y - (node.id === editing ? editingTag : 0), right, bottom });
      // It shows on hover and always on touch screens, so a label under it couldn't be clicked.
      cards.push({ left: right, top: bottom - addButton.size, right: right + addButton.gap + addButton.size, bottom });
    }
    const requests: LabelRequest[] = [];
    for (const spec of specs) {
      const source = lookup.get(spec.source);
      const target = lookup.get(spec.target);
      const from = source && handleAt(source, "source", spec.sourceHandle);
      const to = target && handleAt(target, "target", spec.targetHandle);
      if (!from || !to) continue;
      const [path] = getSmoothStepPath({
        sourceX: from.x, sourceY: from.y, sourcePosition: from.position, targetX: to.x, targetY: to.y, targetPosition: to.position,
        ...(spec.offset === undefined ? {} : { offset: spec.offset }),
      });
      requests.push({ id: spec.id, points: pathPoints(path), width: labelWidth(spec.text), height: labelHeight, back: spec.back });
    }
    // Forward connections first: a loop's outer run under the cards has room to spare.
    requests.sort((a, b) => Number(a.back) - Number(b.back));
    return { requests, placed: placeLabels(requests, cards, dragging ? settled.current : undefined) };
  }, [nodes, lookup, specs, dragging, editing]);

  useLayoutEffect(() => {
    const { requests, placed } = layout;
    if (!dragging) {
      settled.current = new Map(requests.flatMap((request) => {
        const label = placed.get(request.id);
        const mid = midpoint(request.points);
        return label ? [[request.id, { x: label.x - mid.x, y: label.y - mid.y }]] : [];
      }));
    }
    // The opening view and Fit view keep labels and loops in view as well as the steps.
    const canvas = canvasRef.current;
    if (!canvas) return;
    let box: Box | null = null;
    const take = (next: Box) => {
      box = box ? { left: Math.min(box.left, next.left), top: Math.min(box.top, next.top), right: Math.max(box.right, next.right),
        bottom: Math.max(box.bottom, next.bottom) } : next;
    };
    for (const request of requests) for (const point of request.points) take({ left: point.x, top: point.y, right: point.x, bottom: point.y });
    for (const label of placed.values()) {
      take({ left: label.x - label.width / 2, top: label.y - label.height / 2, right: label.x + label.width / 2, bottom: label.y + label.height / 2 });
    }
    recordExtent(canvas, box);
  }, [layout, dragging, canvasRef]);

  return <Placements.Provider value={layout.placed}>{children}</Placements.Provider>;
};

/** A step connection with its label where LabelLayout put it, and a leader when the label had to sit away from the line. */
const LabelledEdge = memo(({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, label, style, markerEnd,
  interactionWidth, pathOptions }: EdgeProps) => {
  const placed = useContext(Placements).get(id);
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition,
    ...(pathOptions?.offset === undefined ? {} : { offset: pathOptions.offset as number }),
  });
  const leader = placed?.leader;
  return <>
    {leader && <path className="workflow-edge-leader" d={`M${leader[0].x} ${leader[0].y}L${leader[1].x} ${leader[1].y}`} />}
    <BaseEdge id={id} path={path} label={label} labelX={placed?.x ?? labelX} labelY={placed?.y ?? labelY}
      labelBgPadding={padding} labelBgBorderRadius={4} style={style} markerEnd={markerEnd} interactionWidth={interactionWidth} />
  </>;
});

export const edgeTypes = { labelled: LabelledEdge };
