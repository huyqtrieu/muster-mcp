import assert from "node:assert/strict";
import { test } from "node:test";
import { changePage, reply, openConsole, identityFixture } from "./harness.mjs";

const catalogFixture = () => identityFixture({
  route(_req, res, url) {
    if (url.pathname === "/api/changes") {
      reply(res, 200, changePage([], url));
      return true;
    }
    return false;
  },
});

/** The tab that currently holds the page's focus, by its accessible name. */
const focusedName = (page) => page.evaluate(() => document.activeElement?.textContent?.trim());
const tabStops = (group) => group.evaluate((element) =>
  [...element.querySelectorAll('[role="tab"], [role="radio"]')].filter((tab) => tab.tabIndex === 0).map((tab) => tab.textContent.trim()));

test("shared tabs move focus with arrow keys, Home and End, and select on Enter or Space", async (t) => {
  const page = await openConsole(t, identityFixture(), { viewport: { width: 1440, height: 900 } });
  await page.getByRole("link", { name: "New draft" }).click();
  const tabs = page.getByRole("tablist", { name: "Editor mode", exact: true });
  const tab = (name) => tabs.getByRole("tab", { name, exact: true });
  await tab("Content").waitFor();
  assert.equal(await tab("Content").getAttribute("aria-selected"), "true");
  assert.deepEqual(await tabStops(tabs), ["Content"], "only the selected tab is in the tab order");

  await tab("Content").focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await focusedName(page), "Details");
  assert.equal(await tab("Content").getAttribute("aria-selected"), "true", "arrow keys move focus without selecting");
  await page.keyboard.press("End");
  assert.equal(await focusedName(page), "JSON");
  await page.keyboard.press("Home");
  assert.equal(await focusedName(page), "Content");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await focusedName(page), "JSON", "arrow keys wrap around");
  await page.keyboard.press("ArrowRight");
  assert.equal(await focusedName(page), "Content");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press(" ");
  await tab("Details").and(page.locator('[aria-selected="true"]')).waitFor();
  await page.getByRole("tabpanel", { name: "Details", exact: true }).getByRole("region", { name: "Rule attributes" }).waitFor();
  assert.deepEqual(await tabStops(tabs), ["Details"], "only the selected tab is in the tab order");
  assert.equal(await page.getByRole("tabpanel").count(), 1, "only the chosen panel stays in the accessibility tree");

  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await tab("JSON").and(page.locator('[aria-selected="true"]')).waitFor();
  assert.equal(await tab("Details").getAttribute("aria-selected"), "false");
  const panel = page.getByRole("tabpanel", { name: "JSON", exact: true });
  await panel.getByRole("textbox", { name: "Authored JSON" }).waitFor();
  assert.equal(await tab("JSON").getAttribute("aria-controls"), await panel.getAttribute("id"));
  assert.deepEqual(await tabStops(tabs), ["JSON"]);

  await tab("JSON").hover();
  await page.waitForTimeout(200);
  assert.equal(await tab("JSON").evaluate((element) => getComputedStyle(element).backgroundColor), "rgba(0, 0, 0, 0)",
    "hovering the selected tab leaves its sliding surface in view");
});

test("segmented filters are radio groups that select as focus moves", async (t) => {
  const page = await openConsole(t, catalogFixture(), { viewport: { width: 1440, height: 900 } });
  const kinds = page.getByRole("radiogroup", { name: "Kind", exact: true });
  const radio = (name) => kinds.getByRole("radio", { name, exact: true });
  await radio("All").waitFor();
  assert.equal(await radio("All").getAttribute("aria-checked"), "true");
  assert.deepEqual(await tabStops(kinds), ["All"]);

  await radio("All").focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForURL(/#\/standards\?kind=rule$/);
  await radio("Rules").and(page.locator('[aria-checked="true"]:focus')).waitFor();
  await page.keyboard.press("End");
  await radio("Agent Profiles").and(page.locator('[aria-checked="true"]:focus')).waitFor();
  await page.keyboard.press("Home");
  await radio("All").and(page.locator('[aria-checked="true"]:focus')).waitFor();
  await page.keyboard.press("ArrowLeft");
  await radio("Agent Profiles").and(page.locator('[aria-checked="true"]:focus')).waitFor();
  await page.keyboard.press("ArrowDown");
  await radio("All").and(page.locator('[aria-checked="true"]:focus')).waitFor();
  assert.deepEqual(await tabStops(kinds), ["All"]);

  await page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Changes", exact: true }).click();
  const statuses = page.getByRole("radiogroup", { name: "Filter changes by status", exact: true });
  await statuses.getByRole("radio", { name: "All 0", exact: true }).and(page.locator('[aria-checked="true"]')).waitFor();
  await statuses.getByRole("radio", { name: "Open 0", exact: true }).click();
  await page.waitForURL(/#\/changes\?status=open$/);
  await statuses.getByRole("radio", { name: "Open 0", exact: true }).and(page.locator('[aria-checked="true"]')).waitFor();
});

/** Presses at the middle of `from` and lets go at the middle of `to`, moving in steps like a hand would. */
const dragBetween = async (page, from, to) => {
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 24, a.y + a.height / 2, { steps: 4 });
  const midway = await from.page().evaluate(() => getComputedStyle(document.querySelector(".smooth-tabs-indicator")).transform);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  return midway;
};
const indicatorAtRest = async (group) => group.page().waitForFunction((list) =>
  getComputedStyle(list.querySelector(".smooth-tabs-indicator")).transform === "none", await group.elementHandle());

test("dragging the tab indicator chooses where it is let go, and the keyboard carries on from there", async (t) => {
  const page = await openConsole(t, catalogFixture(), { viewport: { width: 1440, height: 900 } });
  const kinds = page.getByRole("radiogroup", { name: "Kind", exact: true });
  const radio = (name) => kinds.getByRole("radio", { name, exact: true });
  await radio("All").waitFor();
  assert.notEqual(await dragBetween(page, radio("All"), radio("Projects")), "none", "the indicator follows the pointer");
  await page.waitForURL(/#\/standards\?kind=project$/);
  await radio("Projects").and(page.locator('[aria-checked="true"]:focus')).waitFor();
  assert.deepEqual(await tabStops(kinds), ["Projects"]);
  await page.keyboard.press("ArrowRight");
  await page.waitForURL(/#\/standards\?kind=agent$/);
  await radio("Agent Profiles").and(page.locator('[aria-checked="true"]:focus')).waitFor();

  await page.getByRole("link", { name: "New draft" }).click();
  const tabs = page.getByRole("tablist", { name: "Editor mode", exact: true });
  const tab = (name) => tabs.getByRole("tab", { name, exact: true });
  await tab("Content").waitFor();
  await dragBetween(page, tab("Content"), tab("Scope"));
  await tab("Scope").and(page.locator('[aria-selected="true"]:focus')).waitFor();
  await page.getByRole("tabpanel", { name: "Scope", exact: true }).waitFor();
  await indicatorAtRest(tabs);
  assert.deepEqual(await tabStops(tabs), ["Scope"]);

  // Pressing an option that isn't chosen and moving off it is not a drag: nothing changes.
  await dragBetween(page, tab("JSON"), tab("Content"));
  assert.equal(await tab("Scope").getAttribute("aria-selected"), "true");

  await tab("Scope").focus();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await focusedName(page), "Details");
  assert.equal(await tab("Scope").getAttribute("aria-selected"), "true", "arrow keys still move focus without selecting");
  await page.keyboard.press("Enter");
  await tab("Details").and(page.locator('[aria-selected="true"]')).waitFor();
  await indicatorAtRest(tabs);
  assert.deepEqual(await tabStops(tabs), ["Details"]);
});

test("a sideways swipe across a tab panel on touch moves to the neighbouring tab", async (t) => {
  const page = await openConsole(t, identityFixture(), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await page.getByRole("link", { name: "New draft" }).click();
  const tabs = page.getByRole("tablist", { name: "Editor mode", exact: true });
  await tabs.getByRole("tab", { name: "Content", exact: true }).waitFor();
  const panel = page.getByRole("tabpanel", { name: "Content", exact: true });
  // A field's label, not the field: a swipe that starts in a text field is left to the field.
  const start = await panel.evaluate((element) => {
    const text = [...element.querySelectorAll("h2, h3, p, legend, label > span")]
      .find((candidate) => candidate.getBoundingClientRect().height > 0);
    const { x, y, width, height } = text.getBoundingClientRect();
    return { x, y, width: Math.min(width, 40), height };
  });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x) => cdp.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x, y: start.y + start.height / 2 }],
  });
  const x = start.x + start.width / 2 + 200;
  await touch("touchStart", x);
  for (let step = 1; step <= 10; step++) await touch("touchMove", x - step * 22);
  await touch("touchEnd", x - 220);
  await tabs.getByRole("tab", { name: "Details", exact: true }).and(page.locator('[aria-selected="true"]')).waitFor();
  await page.getByRole("tabpanel", { name: "Details", exact: true }).waitFor();
  await indicatorAtRest(tabs);
});

test("a route change does not swallow a click made while the page cross-fades", async (t) => {
  const page = await openConsole(t, catalogFixture(), { viewport: { width: 1440, height: 900 } });
  const navigation = page.getByRole("navigation", { name: "Workspace" });
  await page.getByRole("heading", { name: "Standards", exact: true }).waitFor();
  const workflows = await navigation.getByRole("link", { name: "Workflows", exact: true }).boundingBox();
  await page.evaluate(() => {
    // Any running page-level fade: View Transition pseudo-elements or a hidden picture of the old page.
    window.crossFading = () => document.getAnimations().some((animation) => {
      if (animation.playState !== "running") return false;
      const target = animation.effect?.target;
      return animation.effect?.pseudoElement?.startsWith("::view-transition")
        || target?.closest?.('[aria-hidden="true"]')?.parentElement?.contains(document.querySelector(".main")) === true;
    });
    window.clickedMidFade = false;
    addEventListener("pointerdown", () => { window.clickedMidFade = window.crossFading(); }, { capture: true });
  });
  await navigation.getByRole("link", { name: "Changes", exact: true }).click();
  await page.waitForFunction(() => window.crossFading());
  // A raw pointer click, without waiting for the page to settle, lands while the content still cross-fades.
  await page.mouse.click(workflows.x + workflows.width / 2, workflows.y + workflows.height / 2);
  assert.equal(await page.evaluate(() => window.clickedMidFade), true, "the click landed mid-fade");
  await page.waitForURL(/#\/workflows$/);
  await page.getByRole("heading", { name: "Workflows", exact: true }).waitFor();
});

/** Where the indicator sits relative to the chosen tab two frames after a click. */
const indicatorAfterClick = (tabs, name) => tabs.evaluate(async (list, name) => {
  const target = [...list.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent.trim() === name);
  target.click();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const indicator = list.querySelector(".smooth-tabs-indicator");
  const from = indicator.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  return { offset: Math.abs(from.left - to.left) + Math.abs(from.width - to.width), transform: getComputedStyle(indicator).transform,
    inside: target.contains(indicator) };
}, name);

test("the tab indicator slides to the chosen tab, and moves at once with reduced motion", async (t) => {
  const moving = await openConsole(t, identityFixture(), { viewport: { width: 1440, height: 900 } });
  await moving.getByRole("link", { name: "New draft" }).click();
  const movingTabs = moving.getByRole("tablist", { name: "Editor mode", exact: true });
  await movingTabs.getByRole("tab", { name: "Content", exact: true }).waitFor();
  await moving.waitForTimeout(300);
  const slide = await indicatorAfterClick(movingTabs, "Scope");
  assert.equal(slide.inside, true, "the indicator belongs to the chosen tab");
  assert.ok(slide.offset > 4, `the indicator is still travelling (${JSON.stringify(slide)})`);

  const still = await openConsole(t, identityFixture(), { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await still.getByRole("link", { name: "New draft" }).click();
  const stillTabs = still.getByRole("tablist", { name: "Editor mode", exact: true });
  await stillTabs.getByRole("tab", { name: "Content", exact: true }).waitFor();
  await still.waitForTimeout(300);
  const instant = await indicatorAfterClick(stillTabs, "Scope");
  assert.equal(instant.inside, true);
  assert.ok(instant.offset < 1, `the indicator is already in place (${JSON.stringify(instant)})`);
  assert.equal(instant.transform, "none");
});

test("a list that replaces its loading state fades in once, and appears at once with reduced motion", async (t) => {
  const fixture = () => identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      reply(res, 200, changePage([{ id: "c1", title: "Clarify tag matching", status: "open", author: "member@example.test",
        reviewer: null, createdAt: "2026-08-03T08:30:00Z" }], url));
      return true;
    },
  });
  const animation = (element) => getComputedStyle(element).animationName;
  for (const [reducedMotion, expected] of [["no-preference", "content-enter"], ["reduce", "none"]]) {
    const page = await openConsole(t, fixture(), { initialHash: "#/changes", reducedMotion });
    const table = page.getByRole("table", { name: "Submitted changes" });
    await table.getByRole("link", { name: "Clarify tag matching" }).waitFor();
    assert.equal(await table.evaluate((element) => getComputedStyle(element.parentElement).animationName), expected, reducedMotion);
    assert.equal(await page.getByRole("radiogroup", { name: "Filter changes by status" }).evaluate(animation), "none",
      "controls that were already in place do not fade");
  }
});
