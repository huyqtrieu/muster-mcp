import type { Edge, ReactFlowInstance } from "@xyflow/react";
import type { StepNodeType } from "./StepNode.tsx";

type Flow = ReactFlowInstance<StepNodeType, Edge>;

/** The lowest zoom at which a step card's text stays readable. */
export const READABLE_ZOOM = 0.75;
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2;
const padding = 40;

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** How long a viewport move animates: not at all under prefers-reduced-motion. */
export const motion = (ms = 200) => (reducedMotion() ? 0 : ms);

/**
 * Shows every step at a readable zoom, from 75% to 100%: centred when they fit, otherwise from the start (top left),
 * so the first step is in view and the rest is a pan away.
 */
export const showReadable = (flow: Flow, canvas: HTMLElement | null, animate = false) => {
  const nodes = flow.getNodes();
  if (!canvas || !nodes.length) return;
  const bounds = flow.getNodesBounds(nodes);
  const { width, height } = canvas.getBoundingClientRect();
  const fit = Math.min((width - padding * 2) / Math.max(bounds.width, 1), (height - padding * 2) / Math.max(bounds.height, 1));
  const zoom = Math.min(1, Math.max(READABLE_ZOOM, fit));
  const along = (space: number, start: number, size: number) =>
    size * zoom + padding * 2 <= space ? (space - size * zoom) / 2 - start * zoom : padding - start * zoom;
  void flow.setViewport({ x: along(width, bounds.x, bounds.width), y: along(height, bounds.y, bounds.height), zoom },
    { duration: animate ? motion() : 0 });
};

/** Every step in view, zooming out as far as it must. */
export const fitAll = (flow: Flow) => void flow.fitView({ padding: 0.15, minZoom: MIN_ZOOM, maxZoom: 1, duration: motion() });
export const zoomIn = (flow: Flow) => void flow.zoomIn({ duration: motion(160) });
export const zoomOut = (flow: Flow) => void flow.zoomOut({ duration: motion(160) });
export const zoomTo = (flow: Flow, level: number) => void flow.zoomTo(level, { duration: motion(160) });

/** Brings steps into view at a readable size; a pair far apart is shown from its middle rather than shrunk to fit. */
export const centreOn = (flow: Flow, ids: string[]) =>
  flow.fitView({ nodes: ids.map((id) => ({ id })), padding: 0.3, minZoom: READABLE_ZOOM, maxZoom: 1, duration: motion() });

type Area = { top: number; bottom: number; left: number; right: number };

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
export const openArea = (canvas: HTMLElement, margin = 20, room = 192): Area => {
  const area = insetArea(canvas.getBoundingClientRect(), margin);
  const drawer = openDrawer();
  const parent = drawer?.offsetParent;
  if (!drawer || !parent) return area;
  const edge = parent.getBoundingClientRect().left + drawer.offsetLeft - margin;
  return edge - area.left >= room ? { ...area, right: Math.min(area.right, edge) } : area;
};
