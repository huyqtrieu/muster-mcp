import assert from "node:assert/strict";
import { test } from "node:test";
import { openConsole, identityFixture } from "./harness.mjs";
import { contrastAgainstSurface } from "./contrast.mjs";

const harness = "/browser/version-state.harness.tsx";
const mount = (page, kind, props) => page.evaluate(async ([harness, kind, props]) => {
  const module = await import(/* @vite-ignore */ harness);
  module.mount(kind, props);
}, [harness, kind, props]);
const open = async (t, options) => {
  const page = await openConsole(t, identityFixture(), { reducedMotion: "reduce", ...options });
  await page.getByRole("link", { name: "New draft", exact: true }).waitFor();
  return page;
};

test("VersionState names the approved and draft versions in every combination", async (t) => {
  const page = await open(t);
  const harness = page.locator("#state-harness");
  const texts = async (props) => {
    await mount(page, "badges", props);
    await harness.locator("[data-slot=badge]").first().waitFor();
    return harness.locator("[data-slot=badge]").allInnerTexts();
  };
  assert.deepEqual(await texts({ approvedVersion: 1 }), ["Approved v1"]);
  assert.deepEqual(await texts({ draftVersion: 2 }), ["Not approved", "Draft v2"]);
  assert.deepEqual(await texts({ approvedVersion: 1, draftVersion: 2 }), ["Approved v1", "Draft v2"]);
  assert.deepEqual(await texts({ approvedVersion: 1, draftVersion: 2, inReview: true }), ["Approved v1", "Draft v2 · in review"]);
  // The draft slot stays in place when empty, so a column of these lines up.
  await texts({ approvedVersion: 1 });
  assert.equal(await harness.locator(".version-slot").count(), 2);
  assert.deepEqual(await texts({}), ["Not approved"]);
});

const strip = {
  approved: { version: 1, href: "#/v1", summary: "Check page bounds" },
  proposed: { version: 2, inReview: true, changeHref: "#/changes/1" },
  changedFields: ["summary", "body"],
};

test("StateStrip puts Reaching agents today beside Proposed with the same words in both themes", async (t) => {
  const page = await open(t, { viewport: { width: 1280, height: 800 } });
  await mount(page, "strip", strip);
  const approved = page.getByRole("heading", { name: "Reaching agents today", level: 3 });
  const proposed = page.getByRole("heading", { name: "Proposed", level: 3 });
  await approved.waitFor();
  const cells = page.locator("#state-harness .state-cell");
  assert.equal(await cells.count(), 2);
  assert.ok(await cells.nth(0).getByText("Approved v1", { exact: true }).isVisible());
  assert.ok(await cells.nth(0).getByRole("link", { name: "View approved text" }).isVisible());
  assert.ok(await cells.nth(1).getByText("Draft v2 · in review", { exact: true }).isVisible());
  assert.ok(await cells.nth(1).getByText("summary, body").isVisible());
  assert.ok(await cells.nth(1).getByRole("link", { name: "Open the Change" }).isVisible());
  assert.equal(await page.getByRole("button", { name: /Version history/ }).count(), 0, "the history switch sits with the editor");
  const [a, p] = await Promise.all([approved.boundingBox(), proposed.boundingBox()]);
  assert.ok(a.x < p.x && Math.abs(a.y - p.y) < 4, "side by side at 1280, sage first");
  assert.equal(await cells.nth(0).evaluate((el) => getComputedStyle(el).borderRadius), "16px");
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
    for (const heading of [approved, proposed]) {
      assert.ok(await heading.evaluate(contrastAgainstSurface, "color") >= 4.5, `${theme} heading contrast`);
    }
    const sage = await cells.nth(0).evaluate((el) => getComputedStyle(el).backgroundColor);
    const plum = await cells.nth(1).evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.notEqual(sage, plum, "the two sides are told apart by tint");
  }
});

test("StateStrip says what is missing when nothing is approved or proposed", async (t) => {
  const page = await open(t, { viewport: { width: 1280, height: 800 } });
  await mount(page, "strip", { proposed: { version: 1 } });
  const cells = page.locator("#state-harness .state-cell");
  await cells.nth(1).waitFor();
  assert.ok(await cells.nth(0).getByText("Not approved", { exact: true }).isVisible());
  await mount(page, "strip", { approved: { version: 3 } });
  await cells.nth(1).waitFor();
  assert.ok(await cells.nth(1).getByText("No draft in progress.").isVisible());
});

test("StateStrip stacks sage first and wraps long content at 390 and 320", async (t) => {
  const page = await open(t, { viewport: { width: 390, height: 800 } });
  const longId = "rule:" + "paging-orders/".repeat(9).slice(0, 115);
  const longSummary = "Summaries that run long should wrap inside the cell ".repeat(4).slice(0, 160);
  assert.equal(longId.length, 120);
  assert.equal(longSummary.length, 160);
  const long = { ...strip, approved: { ...strip.approved, summary: longSummary },
    changedFields: [longId], note: "by " + "very.long.author.name@".repeat(3) + "example.test" };
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await mount(page, "strip", long);
    const cells = page.locator("#state-harness .state-cell");
    await cells.nth(1).waitFor();
    const [a, p] = await Promise.all([cells.nth(0).boundingBox(), cells.nth(1).boundingBox()]);
    assert.ok(p.y >= a.y + a.height - 1 && Math.abs(a.x - p.x) < 2, `stacked, sage first at ${width}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no horizontal scroll at ${width}`);
    assert.ok(await cells.evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth)), "cells hold their content");
  }
});
