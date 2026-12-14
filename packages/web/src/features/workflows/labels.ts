/**
 * Where each connection's condition label sits on the canvas. A label goes on its own connection, clear of every step card
 * and its handles and of the labels already placed: on the line where there is room, just beside it where there isn't,
 * and otherwise at the nearest clear spot, joined to the line by a short leader. Loops back to an earlier step keep their
 * label on the loop's outer run, under the cards. Everything is in flow coordinates, so the result doesn't depend on
 * the zoom.
 */
export type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number };
export type LabelRequest = {
  id: string;
  /** The connection's route as drawn, from source to target. */
  points: Point[];
  width: number;
  height: number;
  /** A loop back to an earlier step. */
  back?: boolean;
};
export type PlacedLabel = {
  /** The label's centre. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** A line from the connection to a label that couldn't sit on it or beside it. */
  leader?: [Point, Point];
};

/** Room kept around a card, so a label stays clear of the handles on its edges. */
const cardMargin = 8;
/** Room kept between two labels, and between a label and a line it sits beside. */
const gap = 3;
const sampleStep = 6;
const scanStep = 6;
const reach = 180;

/** The corners and points of an SVG path made of straight runs and rounded corners (as React Flow's step paths are). */
export const pathPoints = (path: string): Point[] => {
  const numbers = path.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/giu)?.map(Number) ?? [];
  const points: Point[] = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    const point = { x: numbers[i]!, y: numbers[i + 1]! };
    const last = points.at(-1);
    if (!last || last.x !== point.x || last.y !== point.y) points.push(point);
  }
  return points;
};

export const boxAround = ({ x, y }: Point, width: number, height: number): Box =>
  ({ left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2 });
const grow = (box: Box, by: number): Box => ({ left: box.left - by, top: box.top - by, right: box.right + by, bottom: box.bottom + by });
export const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** True when the straight line from `a` to `b` passes through `box`. */
const crosses = (a: Point, b: Point, box: Box) => {
  // Liang-Barsky clipping of the segment against the box.
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x - box.left], [dx, box.right - a.x], [-dy, a.y - box.top], [dy, box.bottom - a.y]] as const) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return true;
};

type Segment = { a: Point; b: Point; length: number; start: number; horizontal: boolean };
const segmentsOf = (points: Point[]): Segment[] => {
  const segments: Segment[] = [];
  let start = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    segments.push({ a, b, length, start, horizontal: Math.abs(b.y - a.y) <= Math.abs(b.x - a.x) });
    start += length;
  }
  return segments;
};

/** The point halfway along a route, which a label is placed relative to. */
export const midpoint = (points: Point[]): Point => {
  const segments = segmentsOf(points);
  const total = segments.reduce((sum, segment) => sum + segment.length, 0);
  const half = total / 2;
  const segment = segments.find((entry) => entry.start + entry.length >= half);
  if (!segment) return points[0] ?? { x: 0, y: 0 };
  const t = (half - segment.start) / segment.length;
  return { x: segment.a.x + (segment.b.x - segment.a.x) * t, y: segment.a.y + (segment.b.y - segment.a.y) * t };
};

type Candidate = { x: number; y: number; cost: number; anchor: Point; off: boolean };

const candidatesFor = (request: LabelRequest, segments: Segment[], prefer?: Point): Candidate[] => {
  const { width, height } = request;
  const total = segments.reduce((sum, segment) => sum + segment.length, 0);
  // A loop's label belongs on its outer run: the longest level part of the route, under the cards.
  const outer = request.back
    ? segments.filter((segment) => segment.horizontal).reduce<Segment | undefined>((best, segment) =>
      !best || segment.length > best.length ? segment : best, undefined)
    : undefined;
  const centre = outer ? outer.start + outer.length / 2 : total / 2;
  const mid = midpoint(request.points);
  const list: Candidate[] = [];
  const add = (x: number, y: number, cost: number, anchor: Point, off = false) => {
    // While a step is dragged, the label keeps to where it was relative to its connection, so it doesn't jump between spots.
    const drift = prefer ? Math.hypot(x - mid.x - prefer.x, y - mid.y - prefer.y) * 0.5 : 0;
    list.push({ x, y, cost: cost + drift, anchor, off });
  };
  for (const segment of segments) {
    const steps = Math.max(1, Math.floor(segment.length / sampleStep));
    const ux = (segment.b.x - segment.a.x) / segment.length;
    const uy = (segment.b.y - segment.a.y) / segment.length;
    for (let i = 0; i <= steps; i++) {
      const along = Math.min(segment.length, i * sampleStep);
      const at = { x: segment.a.x + ux * along, y: segment.a.y + uy * along };
      const away = Math.abs(segment.start + along - centre);
      const base = away * 0.04 + (outer && segment !== outer ? 30 : 0);
      add(at.x, at.y, base, at);
      // Beside the line: above or below a level run, left or right of an upright one.
      const side = segment.horizontal ? height / 2 + gap : width / 2 + gap;
      if (segment.horizontal) {
        add(at.x, at.y - side, base + 4, at);
        add(at.x, at.y + side, base + 5, at);
      } else {
        add(at.x - side, at.y, base + 4, at);
        add(at.x + side, at.y, base + 5, at);
      }
      // Further out in every direction, for routes that run through tight gaps between cards.
      if (i % 2 === 0) {
        for (let distance = scanStep; distance <= reach; distance += scanStep) {
          for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
            const clearance = distance - (dx ? width / 2 : height / 2);
            if (clearance <= gap) continue;
            add(at.x + dx * distance, at.y + dy * distance, base + 6 + clearance + (dy > 0 ? 1 : 0), at, true);
          }
        }
      }
    }
  }
  return list.sort((a, b) => a.cost - b.cost);
};

/**
 * Places every label, in order. `cards` are the step cards' boxes; `previous` holds, while a step is dragged, where each
 * label sat relative to its connection's midpoint before the drag, so labels hold their spot instead of jittering.
 */
export const placeLabels = (requests: LabelRequest[], cards: Box[], previous?: ReadonlyMap<string, Point>): Map<string, PlacedLabel> => {
  const placed = new Map<string, PlacedLabel>();
  const obstacles = cards.map((card) => grow(card, cardMargin));
  const taken: Box[] = [];
  const routes = requests.map((request) => ({ request, segments: segmentsOf(request.points) }));
  for (const { request, segments } of routes) {
    if (!segments.length) continue;
    const { width, height } = request;
    let best: { candidate: Candidate; cost: number } | undefined;
    for (const candidate of candidatesFor(request, segments, previous?.get(request.id))) {
      if (best && candidate.cost >= best.cost) break;
      const box = grow(boxAround(candidate, width, height), gap / 2);
      if (obstacles.some((card) => overlaps(box, card)) || taken.some((other) => overlaps(box, grow(other, gap / 2)))) continue;
      // Sitting on another connection's line is allowed, but a clear spot nearby is better.
      const onOther = routes.some((route) => route.request !== request
        && route.segments.some((segment) => crosses(segment.a, segment.b, box)));
      const cost = candidate.cost + (onOther ? 12 : 0);
      if (!best || cost < best.cost) best = { candidate, cost };
    }
    // Nowhere clear (a crowded draft): the label sits at the middle of its connection.
    const chosen = best?.candidate ?? { ...midpoint(request.points), anchor: midpoint(request.points), cost: 0, off: false };
    const box = boxAround(chosen, width, height);
    taken.push(box);
    const label: PlacedLabel = { x: chosen.x, y: chosen.y, width, height };
    if (chosen.off) {
      const end = { x: Math.min(Math.max(chosen.anchor.x, box.left), box.right), y: Math.min(Math.max(chosen.anchor.y, box.top), box.bottom) };
      if (!cards.some((card) => crosses(chosen.anchor, end, card))) label.leader = [chosen.anchor, end];
    }
    placed.set(request.id, label);
  }
  return placed;
};
