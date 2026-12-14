import assert from "node:assert/strict";
import { test } from "node:test";
import { overlaps, pathPoints, placeLabels } from "../src/features/workflows/labels.ts";

const card = (x, y, width = 192, height = 112) => ({ left: x, top: y, right: x + width, bottom: y + height });
const boxOf = ({ x, y, width, height }) => ({ left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2 });

test("a path's corners are read from React Flow's step path", () => {
  assert.deepEqual(pathPoints("M0 0L15 0Q20 0 20 5L20 95Q20 100 25 100L40 100"),
    [{ x: 0, y: 0 }, { x: 15, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 5 }, { x: 20, y: 95 }, { x: 20, y: 100 }, { x: 25, y: 100 }, { x: 40, y: 100 }]);
});

test("a label too wide for the gap between two cards goes above them, joined by a leader", () => {
  const cards = [card(0, 0), card(240, 0)];
  const placed = placeLabels([{ id: "a", points: [{ x: 196, y: 26 }, { x: 240, y: 26 }], width: 70, height: 22 }], cards).get("a");
  assert.ok(placed.y + placed.height / 2 <= 0, `above the cards: ${JSON.stringify(placed)}`);
  assert.ok(cards.every((entry) => !overlaps(boxOf(placed), entry)));
  assert.ok(placed.leader, "a leader joins the label to its line");
});

test("labels of two connections from one step don't overlap each other or a card", () => {
  const cards = [card(240, 0, 192, 75), card(480, -80), card(480, 80)];
  const up = [{ x: 436, y: 26 }, { x: 456, y: 26 }, { x: 456, y: -54 }, { x: 480, y: -54 }];
  const down = [{ x: 436, y: 26 }, { x: 456, y: 26 }, { x: 456, y: 106 }, { x: 480, y: 106 }];
  const placed = placeLabels([{ id: "up", points: up, width: 62, height: 22 }, { id: "down", points: down, width: 62, height: 22 }], cards);
  const [a, b] = [boxOf(placed.get("up")), boxOf(placed.get("down"))];
  assert.equal(overlaps(a, b), false);
  for (const box of [a, b]) assert.ok(cards.every((entry) => !overlaps(box, entry)));
});

test("a loop's label sits on its outer run, under the cards", () => {
  const cards = [card(480, 0), card(960, 0)];
  const points = [{ x: 1056, y: 116 }, { x: 1056, y: 152 }, { x: 576, y: 152 }, { x: 576, y: 116 }];
  const placed = placeLabels([{ id: "loop", points, width: 150, height: 22, back: true }], cards).get("loop");
  assert.equal(placed.y, 152);
  assert.ok(Math.abs(placed.x - 816) <= 6, `near the middle of the run: ${placed.x}`);
  assert.equal(placed.leader, undefined);
});

test("while dragging, a label keeps its offset from its connection rather than jumping", () => {
  const cards = [card(0, 0), card(400, 0)];
  const points = [{ x: 196, y: 26 }, { x: 400, y: 26 }];
  const placed = placeLabels([{ id: "a", points, width: 60, height: 22 }], cards, new Map([["a", { x: -40, y: 0 }]])).get("a");
  assert.ok(Math.abs(placed.x - (298 - 40)) <= 6, `kept to its earlier spot: ${placed.x}`);
});
