import assert from "node:assert/strict";
import { test } from "node:test";
import { contrastAgainstSurface } from "./contrast.mjs";
import { reply, openConsole, identityFixture, endDemoSession, openAccountMenu } from "./harness.mjs";
import { ruleKey, ruleUrl, ruleDetail } from "./fixtures.mjs";

test("server-enabled demo sign-in preserves a filtered Standards link", async (t) => {
  const initialHash = "#/standards?kind=rule";
  const page = await openConsole(t, identityFixture({ persona: null, devSignIn: true }), { initialHash });
  await page.getByText("Local demo identities are not a login or security configuration for deployment.", { exact: true })
    .waitFor();
  const checkLogo = async (container) => {
    const logo = container.locator("img");
    await logo.waitFor();
    assert.equal(await logo.getAttribute("alt"), "");
    assert.equal(await logo.evaluate(async (image) => {
      await image.decode();
      const favicon = document.querySelector('link[rel="icon"]');
      return image.naturalWidth > 0 && image.naturalWidth === image.naturalHeight
        && favicon && new URL(image.currentSrc).pathname === new URL(favicon.href).pathname;
    }), true);
  };
  await checkLogo(page.getByRole("main"));
  const request = page.waitForRequest((req) => req.url().endsWith("/api/dev/session"));
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  assert.deepEqual((await request).postDataJSON(), { persona: "member" });
  await page.getByRole("heading", { name: "Standards", exact: true }).waitFor({ timeout: 10000 });
  assert.equal(new URL(page.url()).hash, initialHash);
  await page.getByText("No items match these filters.", { exact: true }).waitFor();
  await openAccountMenu(page, "member@example.test");
  await page.keyboard.press("Escape");
  await checkLogo(page.getByRole("complementary"));
});

test("Dashboard is home and opens the real review queue", async (t) => {
  const wrappedTitle = "Fixture Change 2 with a long title that wraps cleanly on a narrow phone";
  const changes = Array.from({ length: 6 }, (_, index) => ({
    id: `change-${index + 1}`, title: index === 1 ? wrappedTitle : `Fixture Change ${index + 1}`,
    status: index === 0 || index === 5 ? "open" : "approved",
    author: "member@example.test", createdAt: new Date(Date.UTC(2026, 11, 12 - index)).toISOString(),
  }));
  const page = await openConsole(t, identityFixture({
    persona: null, devSignIn: true,
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      reply(res, 200, { changes });
      return true;
    },
  }), { initialHash: "" });
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor({ timeout: 10000 });
  await page.getByRole("link", { name: "Browse Standards", exact: true }).waitFor();
  await page.getByRole("link", { name: "New draft", exact: true }).waitFor();
  const recent = page.getByRole("region", { name: "Recent changes", exact: true });
  await recent.getByRole("link", { name: "Fixture Change 1", exact: true }).waitFor();
  assert.equal(await recent.getByRole("listitem").count(), 5);
  assert.equal(await recent.getByRole("link", { name: "Fixture Change 6", exact: true }).count(), 0);
  await page.setViewportSize({ width: 360, height: 800 });
  const entries = recent.getByRole("listitem");
  const [shortStatus, longStatus] = await Promise.all([
    entries.first().getByText("Open", { exact: true }).boundingBox(),
    entries.nth(1).getByText("Approved", { exact: true }).boundingBox(),
  ]);
  assert.ok(shortStatus && longStatus && Math.abs(
    shortStatus.x + shortStatus.width - longStatus.x - longStatus.width,
  ) <= 1, "recent-change statuses stay aligned when a title wraps");
  await page.getByText("2 open changes", { exact: true }).waitFor();
  await page.getByRole("link", { name: "View open changes", exact: true }).click();
  assert.equal(new URL(page.url()).hash, "#/changes?status=open");
  await page.getByRole("table", { name: "Submitted changes" }).getByRole("link", { name: "Fixture Change 6" }).waitFor();
  assert.equal(await page.getByRole("link", { name: wrappedTitle, exact: true }).count(), 0);
});

test("Dashboard reports a load failure and retries to an empty review queue", async (t) => {
  const firstResponse = Promise.withResolvers();
  let attempts = 0;
  const page = await openConsole(t, identityFixture({
    async route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      if (++attempts === 1) {
        await firstResponse.promise;
        reply(res, 500, { error: "internal_error", detail: "Fixture backend details" });
      } else {
        reply(res, 200, { changes: [] });
      }
      return true;
    },
  }), { initialHash: "#/dashboard" });
  try {
    await page.getByRole("status").getByText("Loading dashboard…", { exact: true }).waitFor({ timeout: 10000 });
  } finally {
    firstResponse.resolve();
  }
  const alert = page.getByRole("alert");
  await alert.getByText("Couldn't load changes.", { exact: true }).waitFor();
  assert.equal(await page.getByText("Fixture backend details", { exact: true }).count(), 0);
  assert.equal(await page.getByText("0 open changes", { exact: true }).count(), 0);
  await page.getByRole("link", { name: "Browse Standards", exact: true }).waitFor();
  await alert.getByRole("button", { name: "Try again", exact: true }).press("Enter");
  await page.getByText("0 open changes", { exact: true }).waitFor();
  await page.getByText("No changes have been submitted yet.", { exact: true }).waitFor();
});

test("a demo session can be ended from another tab", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: null, devSignIn: true }));
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  await openAccountMenu(page, "member@example.test");
  const tab = await page.context().newPage();
  tab.setDefaultTimeout(2500);
  await tab.goto(page.url());
  await endDemoSession(tab);
  await tab.getByRole("heading", { name: "Choose a demo identity" }).waitFor();
});

test("the mobile workspace menu opens from the keyboard and restores focus on Escape", async (t) => {
  const page = await openConsole(t, identityFixture());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("heading", { name: "Standards", exact: true }).waitFor();
  const menu = page.getByRole("button", { name: "Open workspace menu" });
  assert.equal(await menu.count(), 1);
  await menu.focus();
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog", { name: "Workspace navigation" });
  await drawer.getByRole("link", { name: "Changes", exact: true }).waitFor();
  const transition = await drawer.evaluate((element) => getComputedStyle(element).transitionProperty);
  assert.match(transition, /translate/);
  assert.doesNotMatch(transition, /opacity/, "the drawer should slide without showing content through its surface");
  assert.equal(await drawer.getByRole("link", { name: "Members", exact: true }).count(), 0);
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "hidden" });
  assert.equal(await menu.evaluate((button) => document.activeElement === button), true);
});

test("reduced motion disables the menu and editor tab transitions", async (t) => {
  const page = await openConsole(t, identityFixture());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  const menu = page.getByRole("button", { name: "Open workspace menu" });
  await menu.click();
  const drawer = page.getByRole("dialog", { name: "Workspace navigation" });
  await drawer.waitFor();
  const transition = (element) => getComputedStyle(element).transitionProperty;
  assert.equal(await drawer.evaluate(transition), "none");
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "hidden" });
  await page.getByRole("link", { name: "New draft" }).click();
  const tab = page.getByRole("tablist", { name: "Editor mode" }).getByRole("tab", { name: "Content" });
  await tab.waitFor();
  assert.equal(await tab.evaluate(transition), "none");
  assert.equal(await page.locator(".workspace-view").evaluate((element) => getComputedStyle(element).animationName), "none");
});

test("the selected editor tab, fields and focus retain contrast in the default and opt-in themes", async (t) => {
  const page = await openConsole(t, identityFixture(), { reducedMotion: "reduce" });
  await page.getByRole("link", { name: "New draft" }).click();
  const tabs = page.getByRole("tablist", { name: "Editor mode" });
  const content = tabs.getByRole("tab", { name: "Content" });
  const details = tabs.getByRole("tab", { name: "Details" });
  const indicator = tabs.locator(".smooth-tabs-marker");
  await indicator.waitFor();

  for (const [colorScheme, theme] of [["light", "light"], ["dark", "light"], ["dark", "dark"]]) {
    await page.emulateMedia({ colorScheme });
    const scheme = await page.evaluate((theme) => {
      if (theme === "dark") document.documentElement.dataset.theme = theme;
      return getComputedStyle(document.documentElement).colorScheme;
    }, theme);
    assert.equal(scheme, theme);
    const summary = page.getByRole("textbox", { name: "Summary", exact: true });
    assert.ok(await summary.evaluate(contrastAgainstSurface, "color") >= 4.5, "editor text");
    assert.ok(await summary.evaluate(contrastAgainstSurface, "borderTopColor") >= 3, "editor field border");
    assert.ok(await indicator.evaluate(contrastAgainstSurface, "backgroundColor") >= 3, "active tab marker");

    await content.focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await details.evaluate((tab) => {
      const style = getComputedStyle(tab);
      return tab.matches(":focus-visible") && style.outlineStyle === "solid" && parseFloat(style.outlineWidth) >= 2;
    }), true);
    assert.ok(await details.evaluate(contrastAgainstSurface, "outlineColor") >= 3, "keyboard focus ring");
    await page.keyboard.press("Enter");
    await page.getByRole("region", { name: "Rule attributes" }).waitFor();
    await content.click();
  }
});

test("the section switcher and menu trigger fit a 320px touch viewport", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== ruleUrl) return false;
      reply(res, 200, ruleDetail(2));
      return true;
    },
  }), { viewport: { width: 320, height: 640 }, hasTouch: true });
  const menu = page.getByRole("button", { name: "Open workspace menu" });
  const bounds = await menu.boundingBox();
  assert.ok(bounds.width >= 44 && bounds.height >= 44, "the menu keeps an adequate touch target");
  await page.goto(new URL(`/#/standards/items/${encodeURIComponent(ruleKey)}`, page.url()).href);
  const tabs = page.getByRole("tablist", { name: "Editor mode" });
  await tabs.getByRole("tab", { name: "Scope" }).click();
  await page.getByRole("textbox", { name: "Path globs" }).waitFor();
  await tabs.getByRole("tab", { name: "History" }).waitFor();
  for (const tab of await tabs.getByRole("tab").all()) {
    const { width, height } = await tab.boundingBox();
    assert.ok(width >= 44 && height >= 44, "each section tab keeps an adequate touch target");
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("the console has no import or export and the old export link is unavailable", async (t) => {
  const page = await openConsole(t, identityFixture());
  await page.getByRole("heading", { name: "Standards", exact: true }).waitFor();
  const navigation = page.getByRole("navigation", { name: "Workspace", exact: true });
  assert.equal(await navigation.getByRole("link", { name: /\b(import|export)\b/i }).count(), 0);
  await page.evaluate(() => { window.location.hash = "#/export"; });
  await page.getByRole("heading", { name: "Page not found", exact: true }).waitFor();
});

test("page titles have no subtitles and MCP setup only shows JSON on request", async (t) => {
  const page = await openConsole(t, identityFixture({
    persona: "admin", mcpConnect: true, classificationEnabled: true,
    route(_req, res, url) {
      if (url.pathname === "/api/classification/labels") reply(res, 200, { labels: [
        { facet: "stacks", value: "nestjs" }, { facet: "stacks", value: "next.js" },
        { facet: "stacks", value: "internal-nextjs-wrapper" }, { facet: "tags", value: "logging" },
      ] });
      else if (url.pathname === "/api/mcp/tokens") reply(res, 200, { tokens: [] });
      else if (url.pathname === "/api/members") reply(res, 200, { members: [] });
      else return false;
      return true;
    },
  }));
  const navigation = page.getByRole("navigation", { name: "Workspace" });
  await navigation.getByRole("link", { name: "Classification" }).click();
  const heading = page.getByRole("heading", { name: "Classification", exact: true });
  await heading.waitFor();
  assert.ok(await heading.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)) <= 22);
  assert.equal(await page.getByText("Manage the shared labels authors can use", { exact: false }).count(), 0);
  const table = page.getByRole("table", { name: "Shared labels", exact: true });
  const stacks = table.getByRole("row").filter({ hasText: "Tech stack" });
  const stackIcon = (label) => stacks.locator("[data-slot=badge]").filter({ hasText: label }).locator("svg");
  assert.equal(await stackIcon(/^nestjs$/).getAttribute("data-tech-logo"), "nestjs");
  assert.equal(await stackIcon(/^next\.js$/).getAttribute("data-tech-logo"), "nextdotjs");
  assert.equal(await stackIcon(/^internal-nextjs-wrapper$/).getAttribute("data-tech-logo"), null);
  assert.equal(await stackIcon(/^nestjs$/).getAttribute("aria-hidden"), "true");
  await navigation.getByRole("link", { name: "Connect MCP" }).click();
  await page.getByRole("button", { name: "Copy configuration", exact: true }).waitFor();
  const source = page.getByLabel("Claude Code MCP configuration");
  assert.equal(await source.isVisible(), false);
  await page.getByRole("button", { name: "View JSON", exact: true }).click();
  await source.waitFor();
  assert.match(await source.textContent(), /MUSTER_MCP_TOKEN/);
});

test("the header theme control switches and remembers the theme, and the account menu can follow the system", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: null, devSignIn: true }), { colorScheme: "dark" });
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  const banner = page.getByRole("banner");
  const toggle = banner.getByRole("button", { name: "Dark theme", exact: true });
  await toggle.waitFor();
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme ?? "light");
  assert.equal(await theme(), "light", "light stays the default even when the system prefers dark");
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  await toggle.click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await toggle.and(page.locator('[aria-pressed="true"]')).waitFor();
  await page.reload();
  await toggle.waitFor();
  assert.equal(await theme(), "dark", "the chosen theme survives a reload");

  const account = banner.getByRole("button", { name: "Account", exact: true });
  await account.click();
  const menu = page.getByRole("menu");
  await menu.getByText("member@example.test", { exact: true }).waitFor();
  assert.equal(await menu.getByRole("menuitemradio", { name: "Dark", exact: true }).getAttribute("aria-checked"), "true");
  await menu.getByRole("menuitemradio", { name: "System", exact: true }).click();
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === undefined);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.equal(await account.evaluate((button) => document.activeElement === button), true, "Escape returns focus to the trigger");
  await page.reload();
  await toggle.waitFor();
  assert.equal(await theme(), "dark", "System still follows the dark system scheme after a reload");
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === undefined);
});

test("the desktop sidebar folds to a remembered icon rail with labelled links", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "admin" }), { viewport: { width: 1280, height: 800 } });
  await page.getByRole("heading", { name: "Standards", exact: true }).waitFor();
  const sidebar = page.getByRole("complementary");
  const collapse = page.getByRole("button", { name: "Collapse sidebar", exact: true });
  assert.equal(await collapse.getAttribute("aria-expanded"), "true");
  const width = () => sidebar.evaluate((element) => element.getBoundingClientRect().width);
  const wide = await width();
  await collapse.focus();
  await page.keyboard.press("Enter");
  const expand = page.getByRole("button", { name: "Expand sidebar", exact: true });
  await expand.waitFor();
  assert.equal(await expand.getAttribute("aria-expanded"), "false");
  await page.waitForFunction((wide) => document.querySelector(".workspace-sidebar").getBoundingClientRect().width < wide / 2, wide);
  const navigation = page.getByRole("navigation", { name: "Workspace", exact: true });
  const members = navigation.getByRole("link", { name: "Members", exact: true });
  await members.waitFor();
  await members.focus();
  await page.getByRole("tooltip").getByText("Members", { exact: true }).or(page.locator(".tip").getByText("Members", { exact: true })).waitFor();
  await page.reload();
  await expand.waitFor();
  assert.ok(await width() < wide / 2, "the rail survives a reload");
  await expand.click();
  await collapse.waitFor();
  await page.setViewportSize({ width: 390, height: 800 });
  assert.equal(await collapse.isVisible(), false, "the rail toggle is a desktop control");
  await page.getByRole("button", { name: "Open workspace menu", exact: true }).waitFor();
});

test("the top bar keeps its controls on a 320px screen", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: null, devSignIn: true }), { viewport: { width: 320, height: 640 } });
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  const banner = page.getByRole("banner");
  for (const name of ["Open workspace menu", "Dark theme", "Account"]) {
    const bounds = await banner.getByRole("button", { name, exact: true }).boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320, `${name} fits the top bar`);
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await endDemoSession(page, { keyboard: true });
  await page.getByRole("heading", { name: "Choose a demo identity" }).waitFor();
});
