import { useMemo } from "react";
import { useStore, type Edge, type ReactFlowInstance } from "@xyflow/react";
import type { WorkflowItem } from "@std/core";
import { NODE_SIZE } from "./graph.ts";
import type { StepNodeType } from "./StepNode.tsx";

type Flow = ReactFlowInstance<StepNodeType, Edge>;
type Area = { top: number; bottom: number; left: number; right: number };
type Box = Area;

/**
 * How tall the laid-out workflow is at 100%, from the saved step positions and each card's measured height, so the canvas
 * can be sized to it. A step being dragged counts where it was, so the canvas doesn't resize under the pointer.
 */
export const useContentHeight = (item: WorkflowItem) => {
  // One string, so the editor re-renders only when a card's height changes, not on every viewport move.
  const heights = useStore((store) => [...store.nodeLookup.values()].map((node) => `${node.id}:${node.measured.height ?? ""}`).join("\n"));
  return useMemo(() => {
    if (!item.steps.length) return 0;
    const measured = new Map(heights.split("\n").map((entry) => {
      const at = entry.lastIndexOf(":");
      return [entry.slice(0, at), Number(entry.slice(at + 1)) || NODE_SIZE.height] as const;
    }));
    let top = Infinity;
    let bottom = -Infinity;
    for (const step of item.steps) {
      const y = item.layout?.[step.id]?.y ?? 0;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + (measured.get(step.id) ?? NODE_SIZE.height));
    }
    return bottom - top;
  }, [item.steps, item.layout, heights]);
};

/** The lowest zoom at which a step card's text stays readable: 14px card text reads at 11.9px. */
export const READABLE_ZOOM = 0.85;
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2;
const padding = 24;

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** How long a viewport move animates: not at all under prefers-reduced-motion. */
export const motion = (ms = 200) => (reducedMotion() ? 0 : ms);

/** What the connections add to the steps' bounds (labels, and loops under the cards), recorded by the label layout. */
const extents = new WeakMap<HTMLElement, Box>();
export const recordExtent = (canvas: HTMLElement, box: Box | null) => {
  if (box) extents.set(canvas, box);
  else extents.delete(canvas);
};

/**
 * The opening view, and Fit view: the whole workflow (steps, labels and loops) fitted into the part of the canvas the
 * palette, the view controls and an open drawer leave clear, at 85% to 100%. A workflow too wide for that even at 85%
 * opens at 85% from its first step, centred top to bottom, and the answer is false so the minimap can show the rest.
 */
export const fitWorkflow = (flow: Flow, canvas: HTMLElement | null, animate = false): boolean => {
  const nodes = flow.getNodes();
  if (!canvas || !nodes.length) return true;
  const steps = flow.getNodesBounds(nodes);
  const extra = extents.get(canvas);
  const box = {
    left: Math.min(steps.x, extra?.left ?? Infinity), top: Math.min(steps.y, extra?.top ?? Infinity),
    right: Math.max(steps.x + steps.width, extra?.right ?? -Infinity), bottom: Math.max(steps.y + steps.height, extra?.bottom ?? -Infinity),
  };
  const area = viewArea(canvas, padding);
  const frame = canvas.getBoundingClientRect();
  const width = Math.max(area.right - area.left, 1);
  const height = Math.max(area.bottom - area.top, 1);
  const contentWidth = Math.max(box.right - box.left, 1);
  const contentHeight = Math.max(box.bottom - box.top, 1);
  const fit = Math.min(width / contentWidth, height / contentHeight);
  const fits = fit >= READABLE_ZOOM;
  const zoom = fits ? Math.min(1, fit) : READABLE_ZOOM;
  const left = area.left - frame.left;
  const top = area.top - frame.top;
  const x = contentWidth * zoom <= width ? left + (width - contentWidth * zoom) / 2 - box.left * zoom : left - box.left * zoom;
  let y = top + (height - contentHeight * zoom) / 2 - box.top * zoom;
  if (contentHeight * zoom > height) {
    // Too tall as well: the first step (the leftmost, then the highest) is centred instead.
    const first = [...nodes].sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)[0]!;
    y = top + height / 2 - (first.position.y + (first.measured?.height ?? 0) / 2) * zoom;
  }
  void flow.setViewport({ x, y, zoom }, { duration: animate ? motion() : 0 });
  return fits;
};

/** Every step in view, zooming out as far as it must. */
export const fitAll = (flow: Flow) => void flow.fitView({ padding: 0.15, minZoom: MIN_ZOOM, maxZoom: 1, duration: motion() });
export const zoomIn = (flow: Flow) => void flow.zoomIn({ duration: motion(160) });
export const zoomOut = (flow: Flow) => void flow.zoomOut({ duration: motion(160) });
export const zoomTo = (flow: Flow, level: number) => void flow.zoomTo(level, { duration: motion(160) });

/** Brings steps into view at a readable size; a pair far apart is shown from its middle rather than shrunk to fit. */
export const centreOn = (flow: Flow, ids: string[]) =>
  flow.fitView({ nodes: ids.map((id) => ({ id })), padding: 0.3, minZoom: READABLE_ZOOM, maxZoom: 1, duration: motion() });

/**
 * Where a step is on screen, worked out from the viewport rather than measured: focusing a step off to the side makes
 * the browser scroll the canvas for a moment, which a measurement would read as already in view.
 */
const stepBox = (flow: Flow, id: string) => {
  const node = flow.getInternalNode(id);
  if (!node) return null;
  const { x, y } = node.internals.positionAbsolute;
  const start = flow.flowToScreenPosition({ x, y });
  const end = flow.flowToScreenPosition({ x: x + (node.measured.width ?? 0), y: y + (node.measured.height ?? 0) });
  return { left: start.x, top: start.y, right: end.x, bottom: end.y };
};

/** Pans the least distance that puts step `id` inside `area` (screen coordinates), keeping its start in view if it can't fit. */
export const panIntoView = (flow: Flow, id: string, area: Area) => {
  const at = stepBox(flow, id);
  if (!at) return;
  const along = (start: number, end: number, min: number, max: number) =>
    start < min ? min - start : end > max ? Math.max(max - end, min - start) : 0;
  const dx = along(at.left, at.right, area.left, area.right);
  const dy = along(at.top, at.bottom, area.top, area.bottom);
  if (!dx && !dy) return;
  const { x, y, zoom } = flow.getViewport();
  void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: motion() });
};

/** The canvas's box, inset so a step brought into view isn't flush against its edge. */
export const insetArea = (box: DOMRect, margin = 20): Area =>
  ({ top: box.top + margin, bottom: box.bottom - margin, left: box.left + margin, right: box.right - margin });

/** The open details drawer, which lies over the canvas's right edge. */
export const openDrawer = () => document.querySelector<HTMLElement>(".workflow-drawer[data-open]");

/**
 * The part of the canvas the details drawer leaves uncovered, inset by `margin`. The drawer's edge is read from its
 * layout rather than its box, so the answer holds while it is still sliding in. A drawer that leaves less than a step's
 * width (full width on a phone) is ignored, since nothing could be kept clear of it.
 */
export const openArea = (canvas: HTMLElement, margin = 20, room = NODE_SIZE.width): Area => {
  const area = insetArea(canvas.getBoundingClientRect(), margin);
  const drawer = openDrawer();
  const parent = drawer?.offsetParent;
  if (!drawer || !parent) return area;
  const edge = parent.getBoundingClientRect().left + drawer.offsetLeft - margin;
  return edge - area.left >= room ? { ...area, right: Math.min(area.right, edge) } : area;
};

/**
 * The part of the canvas left clear for steps: `openArea`, less the step palette over its top and the view controls
 * along its bottom.
 */
export const viewArea = (canvas: HTMLElement, margin = 20): Area => {
  const area = openArea(canvas, margin);
  const palette = canvas.parentElement?.querySelector<HTMLElement>(".workflow-palette");
  if (palette?.getClientRects().length) {
    const box = palette.getBoundingClientRect();
    if (box.bottom > area.top && box.top < area.bottom) area.top = Math.max(area.top, box.bottom + margin / 2);
  }
  const controls = canvas.querySelector<HTMLElement>(".workflow-view-controls");
  if (controls?.getClientRects().length) {
    const box = controls.getBoundingClientRect();
    if (box.top < area.bottom && box.bottom > area.top) area.bottom = Math.min(area.bottom, box.top - margin / 2);
  }
  return area;
};
