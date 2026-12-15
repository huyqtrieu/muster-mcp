import assert from "node:assert/strict";
import { test } from "node:test";
import { listDate } from "../src/shared/text.ts";

const now = new Date(2026, 11, 20, 12);

test("a date in the current year shows the month and day only", () => {
  assert.equal(listDate(new Date(2026, 11, 15, 12).toISOString(), now, "en-US"), "Dec 15");
});

test("a date from another year keeps its year", () => {
  assert.equal(listDate(new Date(2025, 11, 15, 12).toISOString(), now, "en-US"), "Dec 15, 2025");
});

test("text that is not a date is shown as written", () => {
  assert.equal(listDate("soon", now, "en-US"), "soon");
});
