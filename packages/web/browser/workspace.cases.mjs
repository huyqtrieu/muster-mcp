import assert from "node:assert/strict";
import { test } from "node:test";
import { contrastAgainstSurface } from "./contrast.mjs";
import { changePage, reply, openConsole, identityFixture, endDemoSession, openAccountMenu } from "./harness.mjs";
import { ruleKey, ruleUrl, ruleDetail } from "./fixtures.mjs";

test("server-enabled demo sign-in preserves a filtered Library link", async (t) => {
  const initialHash = "#/library?kind=rule";
  const page = await openConsole(t, identityFixture({ persona: null, devSignIn: true }), { initialHash });
  await page.getByText("Local demo identities are not a login or security configuration for deployment.", { exact: true })
    .waitFor();
  const checkLogo = async (container) => {
    const logo = container.locator("svg.workspace-logo");
    await logo.waitFor();
    assert.equal(await logo.getAttribute("aria-hidden"), "true");
    assert.equal(await logo.evaluate((image) => {
      const box = image.getBoundingClientRect();
      return box.width > 0 && Math.abs(box.width - box.height) < 1 && Boolean(document.querySelector('link[rel="icon"]'));
    }), true);
    assert.equal(await logo.locator("rect").evaluate((rect) => getComputedStyle(rect).fill !== "rgb(25, 43, 74)"), true, "the mark is not the old navy");
  };
  await checkLogo(page.getByRole("main"));
  const request = page.waitForRequest((req) => req.url().endsWith("/api/dev/session"));
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  assert.deepEqual((await request).postDataJSON(), { persona: "member" });
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor({ timeout: 10000 });
  assert.equal(new URL(page.url()).hash, initialHash);
  await page.getByText("No standards match these filters.", { exact: true }).waitFor();
  await openAccountMenu(page, "member@example.test");
  await page.keyboard.press("Escape");
  await checkLogo(page.getByRole("complementary"));
});

test("counts keep the number with its noun", async (t) => {
  const approved = (id) => ({ key: `rule:${id}`, kind: "rule", id, summary: "A rule", approvedVersion: 1, draftVersion: 1, draftAuthor: null, inReview: false });
  const page = await openConsole(t, identityFixture({
    persona: "member",
    route(_req, res, url) {
      if (url.pathname === "/api/changes") { reply(res, 200, { changes: [] }); return true; }
      if (url.pathname === "/api/items") { reply(res, 200, { items: [approved("a"), approved("b")], next: null }); return true; }
      return false;
    },
  }), { initialHash: "" });
  await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
  const detail = page.locator("#summary-standards").locator("..").locator(".summary-detail");
  await detail.getByText("2 Rules").waitFor();
  assert.equal(await detail.textContent(), "2\xa0Rules");
  assert.equal(await page.locator("#summary-review").locator("..").locator(".summary-value").textContent(), "0\xa0open changes");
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
      reply(res, 200, changePage(changes, url));
      return true;
    },
  }), { initialHash: "" });
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor({ timeout: 10000 });
  await page.getByRole("link", { name: "New draft", exact: true }).waitFor();
  const recent = page.getByRole("region", { name: "Your changes", exact: true });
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
      // The member's own Changes panel asks for its list at the same time; only the summary request is the one under test.
      if (url.searchParams.has("author")) return reply(res, 200, changePage([], url)), true;
      if (++attempts === 1) {
        await firstResponse.promise;
        reply(res, 500, { error: "internal_error", detail: "Fixture backend details" });
      } else {
        reply(res, 200, changePage([], url));
      }
      return true;
    },
  }), { initialHash: "#/dashboard" });
  try {
    await page.getByRole("status").getByText("Loading dashboard…", { exact: true }).waitFor({ state: "attached", timeout: 10000 });
  } finally {
    firstResponse.resolve();
  }
  const alert = page.getByRole("alert");
  await alert.getByText("Couldn't load changes.", { exact: true }).waitFor();
  assert.equal(await page.getByText("Fixture backend details", { exact: true }).count(), 0);
  assert.equal(await page.getByText("0 open changes", { exact: true }).count(), 0);
  await page.getByRole("link", { name: "New draft", exact: true }).waitFor();
  await alert.getByRole("button", { name: "Try again", exact: true }).press("Enter");
  await page.getByText("0 open changes", { exact: true }).waitFor();
  await page.getByText("You haven’t submitted any changes.", { exact: true }).waitFor();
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
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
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
  await page.goto(new URL(`/#/library/items/${encodeURIComponent(ruleKey)}`, page.url()).href);
  const tabs = page.getByRole("tablist", { name: "Editor mode" });
  await tabs.getByRole("tab", { name: "Scope" }).click();
  await page.getByRole("textbox", { name: "Path globs" }).waitFor();
  assert.deepEqual(await tabs.getByRole("tab").allTextContents(), ["Content", "Details", "Scope", "JSON"]);
  for (const tab of await tabs.getByRole("tab").all()) {
    const { width, height } = await tab.boundingBox();
    assert.ok(width >= 44 && height >= 44, "each section tab keeps an adequate touch target");
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("the console has no import or export and the old export link is unavailable", async (t) => {
  const page = await openConsole(t, identityFixture());
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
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
  // Atelier sets page titles in the title face at 30px at most; they stay page titles, not display headlines.
  assert.ok(await heading.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)) <= 30);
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
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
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

const changeRow = (id, title, author, status, day) => ({
  id, title, author, status, createdAt: new Date(Date.UTC(2026, 11, day)).toISOString(),
});
const draftRow = (id, author, extra = {}) => ({
  key: `rule:${id}`, kind: "rule", id, summary: `Summary of ${id}`, draftVersion: 1, approvedVersion: null,
  etag: `"${id}"`, draftAuthor: author, inReview: false, ...extra,
});

test("the dashboard starts with what is waiting for you", async (t) => {
  const changes = [
    ...Array.from({ length: 6 }, (_, index) => changeRow(`other-${index + 1}`, `Their change ${index + 1}`, "member@example.test", "open", 10 + index)),
    changeRow("mine", "My own change", "maintainer@example.test", "open", 20),
    changeRow("done", "Already approved", "member@example.test", "approved", 21),
  ];
  const items = [
    draftRow("mine/one", "maintainer@example.test"), draftRow("mine/two", "maintainer@example.test"),
    draftRow("mine/reviewed", "maintainer@example.test", { inReview: true }),
    draftRow("theirs/one", "member@example.test"),
  ];
  let empty = false;
  const route = (_req, res, url) => {
    if (url.pathname === "/api/changes") return reply(res, 200, changePage(empty ? [] : changes, url)), true;
    if (url.pathname === "/api/items") return reply(res, 200, { items: empty ? [] : items, next: null }), true;
    return false;
  };
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route }), { initialHash: "#/dashboard" });
  const waiting = page.getByRole("region", { name: "Waiting for your review", exact: true });
  await waiting.waitFor();
  const reviews = waiting.getByRole("listitem");
  assert.equal(await reviews.count(), 5);
  assert.equal(await reviews.first().getByRole("link").textContent(), "Their change 6", "newest first");
  assert.equal(await waiting.getByRole("link", { name: "My own change", exact: true }).count(), 0);
  assert.equal(await waiting.getByRole("link", { name: "Already approved", exact: true }).count(), 0);
  await waiting.getByRole("link", { name: "View all", exact: true }).waitFor();
  const drafts = page.getByRole("region", { name: "Your drafts", exact: true });
  assert.equal(await drafts.getByRole("listitem").count(), 2);
  await drafts.getByRole("link", { name: "Summary of mine/one", exact: true }).waitFor();
  assert.equal(await drafts.getByText("Summary of mine/reviewed").count(), 0);
  assert.equal(await drafts.getByText("Summary of theirs/one").count(), 0);
  await drafts.getByRole("link", { name: "Submit drafts", exact: true }).click();
  assert.equal(new URL(page.url()).hash, "#/changes/new");

  empty = true;
  await page.evaluate(() => { location.hash = "#/dashboard"; });
  await page.reload();
  await page.getByText("Nothing is waiting for your review.", { exact: true }).waitFor();
  await page.getByText("You have no unsubmitted drafts.", { exact: true }).waitFor();
});

test("a member sees their drafts but no review panel", async (t) => {
  const route = (_req, res, url) => {
    if (url.pathname === "/api/changes") return reply(res, 200, changePage([changeRow("c", "Open one", "maintainer@example.test", "open", 12)], url)), true;
    if (url.pathname === "/api/items") return reply(res, 200, { items: [draftRow("mine/one", "member@example.test")], next: null }), true;
    return false;
  };
  const page = await openConsole(t, identityFixture({ persona: "member", route }), { initialHash: "#/dashboard" });
  await page.getByRole("region", { name: "Your drafts", exact: true }).getByRole("link", { name: "Summary of mine/one", exact: true }).waitFor();
  assert.equal(await page.getByRole("region", { name: "Waiting for your review", exact: true }).count(), 0);
});

test("workflow counts no longer fetch each pending workflow", async (t) => {
  const workflow = (id, extra) => ({ key: `workflow:${id}`, kind: "workflow", id, summary: null, draftVersion: 2,
    approvedVersion: 1, etag: `"${id}"`, draftAuthor: "member@example.test", inReview: false, ...extra });
  const items = [workflow("a", { inReview: true }), workflow("b"), workflow("c", { draftVersion: 1, approvedVersion: null })];
  const detailRequests = [];
  const route = (_req, res, url) => {
    if (url.pathname === "/api/changes") return reply(res, 200, changePage([], url)), true;
    if (url.pathname === "/api/items") return reply(res, 200, { items, next: null }), true;
    if (url.pathname.startsWith("/api/items/")) detailRequests.push(url.pathname);
    return false;
  };
  const page = await openConsole(t, identityFixture({ route }), { initialHash: "#/dashboard" });
  await page.getByText("1 in review · 2 drafts", { exact: true }).waitFor();
  assert.deepEqual(detailRequests, []);
});

test("the dashboard says when there are more drafts than it lists and fits 320px", async (t) => {
  const items = Array.from({ length: 7 }, (_, index) => draftRow(`mine/long-key-that-goes-on-and-on-${index}`, "member@example.test"));
  const route = (_req, res, url) => {
    if (url.pathname === "/api/changes") return reply(res, 200, changePage([], url)), true;
    if (url.pathname === "/api/items") return reply(res, 200, { items, next: null }), true;
    return false;
  };
  const page = await openConsole(t, identityFixture({ persona: "member", route }),
    { initialHash: "#/dashboard", viewport: { width: 320, height: 640 } });
  const drafts = page.getByRole("region", { name: "Your drafts", exact: true });
  await drafts.getByText("and 2 more", { exact: true }).waitFor();
  assert.equal(await drafts.getByRole("listitem").count(), 5);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
});

test("view-all links are ink with a chevron and headings carry no icon", async (t) => {
  const changes = [changeRow("other-1", "Their change", "member@example.test", "open", 10)];
  const route = (_req, res, url) => {
    if (url.pathname === "/api/changes") return reply(res, 200, changePage(changes, url)), true;
    if (url.pathname === "/api/items") return reply(res, 200, { items: [draftRow("mine/one", "maintainer@example.test")], next: null }), true;
    return false;
  };
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route }), { initialHash: "#/dashboard" });
  await page.getByRole("region", { name: "Waiting for your review", exact: true }).waitFor();
  await page.getByRole("region", { name: "Your drafts", exact: true }).getByRole("link", { name: "Summary of mine/one" }).waitFor();
  const ink = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("span"));
    probe.style.color = "var(--ink)";
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  const links = page.locator(".summary-link, .dashboard-personal .detail-link, .dashboard-recent .detail-link");
  assert.ok(await links.count() >= 5);
  for (const link of await links.all()) {
    const label = await link.innerText();
    assert.equal(await link.evaluate((element) => getComputedStyle(element).color), ink, `"${label}" is ink`);
    assert.equal(await link.locator("svg").count(), 1, `"${label}" has a chevron`);
  }
  assert.equal(await page.locator(".section-heading svg, .summary-label svg").count(), 0, "headings and summary labels have no icon");
});

test("no crumb text in the top bar", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "maintainer" }), { initialHash: "#/dashboard" });
  const banner = page.getByRole("banner");
  await banner.getByRole("button", { name: "Dark theme", exact: true }).waitFor();
  for (const hash of ["#/dashboard", "#/library", "#/changes"]) {
    await page.evaluate((next) => { location.hash = next; }, hash);
    await page.getByRole("heading", { level: 1 }).waitFor();
    assert.equal(await page.getByRole("navigation", { name: "Breadcrumb" }).count(), 0, hash + ": no breadcrumb");
    const text = (await banner.innerText()).replace(/\s+/g, " ");
    assert.equal(/Workspace|Dashboard|Library|Changes/u.test(text), false, hash + ": top bar text is " + text);
  }
  assert.equal(await page.getByText("Standards workspace", { exact: true }).count(), 0, "the sidebar tagline is gone");
  assert.equal(await banner.evaluate((node) => node.getBoundingClientRect().height >= 59), true, "the bar keeps its height");
});

test("list dates stay on one line at 390", async (t) => {
  const year = new Date().getUTCFullYear();
  const change = (id, title, date) => ({ id, title, author: "member@example.test", status: "open", createdAt: date.toISOString() });
  const changes = [
    change("recent", "A change from this year", new Date(Date.UTC(year, 0, 12, 12))),
    change("old", "A change from an earlier year", new Date(Date.UTC(year - 1, 0, 12, 12))),
  ];
  const page = await openConsole(t, identityFixture({
    persona: "maintainer",
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      reply(res, 200, changePage(changes, url));
      return true;
    },
  }), { viewport: { width: 390, height: 844 }, initialHash: "#/changes" });
  await page.getByRole("link", { name: "A change from this year", exact: true }).waitFor();
  const dates = page.locator("time.list-date:visible");
  assert.equal(await dates.count(), 2);
  const texts = await dates.allTextContents();
  // A maintainer lands on the Open tab, which lists the oldest first.
  assert.match(texts[0], new RegExp("^[A-Z][a-z]{2} 12, " + (year - 1) + "$", "u"));
  assert.match(texts[1], /^[A-Z][a-z]{2} 12$/u);
  for (let index = 0; index < 2; index += 1) {
    assert.equal(await dates.nth(index).evaluate((node) => node.getClientRects().length), 1, "date " + (index + 1) + " sits on one line");
    assert.ok((await dates.nth(index).getAttribute("title")).length > texts[index].length, "the title holds the full timestamp");
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

const queueRoute = (changes, items = []) => (_req, res, url) => {
  if (url.pathname === "/api/changes") return reply(res, 200, changePage(changes, url)), true;
  if (url.pathname === "/api/items") return reply(res, 200, { items, next: null }), true;
  return false;
};
const sixOpen = [
  ...Array.from({ length: 6 }, (_, index) => changeRow(`q-${index + 1}`, `Queued change ${index + 1}`, "member@example.test", "open", 10 + index)),
  ...Array.from({ length: 7 }, (_, index) => changeRow(`d-${index + 1}`, `Decided change ${index + 1}`, "member@example.test", index % 2 ? "rejected" : "approved", 1 + index)),
];

test("a reviewer's Dashboard leads with the review queue", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route: queueRoute(sixOpen) }), { initialHash: "#/dashboard", viewport: { width: 1280, height: 900 } });
  const primary = page.getByRole("link", { name: "Review 6 changes", exact: true });
  await primary.waitFor();
  const newDraft = page.getByRole("link", { name: "New draft", exact: true });
  const background = (link) => link.evaluate((element) => getComputedStyle(element).backgroundColor);
  assert.notEqual(await background(primary), await background(newDraft), "New draft is not the primary");
  assert.equal(await page.getByRole("link", { name: "Browse standards" }).count(), 0, "no Browse standards link");
  assert.equal(await background(newDraft), await newDraft.evaluate(() => { const probe = document.createElement("div"); probe.style.background = "var(--surface)"; document.body.append(probe); const color = getComputedStyle(probe).backgroundColor; probe.remove(); return color; }), "New draft is outline");
  const value = page.locator("#summary-review + .summary-value");
  assert.equal((await value.textContent()).replace(/\s/gu, " "), "6 awaiting your review");
  assert.equal(await value.evaluate((element) => getComputedStyle(element).fontSize), "20px");
  const decided = page.getByRole("region", { name: "Recently decided", exact: true });
  const links = await decided.getByRole("link").allTextContents();
  assert.equal(links.filter((text) => text.startsWith("Decided change")).length, 5, "capped at five");
  assert.equal(links.some((text) => text.startsWith("Queued change")), false, "no open changes");
  assert.equal(await page.getByRole("region", { name: "Recent changes", exact: true }).count(), 0);
});

test("Recently decided lists the latest decisions and View all changes opens the All tab", async (t) => {
  const decided = (id, title, status, day, decidedDay) => ({ ...changeRow(id, title, "member@example.test", status, day),
    reviewer: "admin@example.test", reviewedAt: new Date(Date.UTC(2026, 11, decidedDay)).toISOString() });
  const changes = [
    changeRow("q-1", "Queued change", "member@example.test", "open", 14),
    ...Array.from({ length: 5 }, (_, index) => decided(`n-${index}`, `Newer submission ${index + 1}`, "approved", 8 + index, 9 + index)),
    // Submitted first but decided last: it leads the panel, dated by its decision.
    decided("late", "Decided today", "rejected", 1, 15),
  ];
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route: queueRoute(changes) }), { initialHash: "#/dashboard", viewport: { width: 1280, height: 900 } });
  const panel = page.getByRole("region", { name: "Recently decided", exact: true });
  await panel.getByRole("link", { name: "Decided today", exact: true }).waitFor();
  const titles = (await panel.locator(".row-target").allTextContents());
  assert.deepEqual(titles, ["Decided today", "Newer submission 5", "Newer submission 4", "Newer submission 3", "Newer submission 2"]);
  const first = panel.locator(".record").first().locator("time");
  assert.equal(await first.getAttribute("datetime"), new Date(Date.UTC(2026, 11, 15)).toISOString(), "dated by the decision");
  assert.match(await panel.locator(".record").first().locator("small").textContent(), /· Decided /u);
  await panel.getByRole("link", { name: "View all changes", exact: true }).click();
  await page.waitForURL(/#\/changes\?status=all$/u);
  await page.getByRole("radio", { name: "All 7", exact: true }).and(page.locator('[aria-checked="true"]')).waitFor();
  assert.match(page.url(), /#\/changes\?status=all$/u, "the reviewer is not moved to the Open tab");
});

test("a member's Dashboard keeps New draft as the primary action", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "member", route: queueRoute(sixOpen) }), { initialHash: "#/dashboard", viewport: { width: 1280, height: 900 } });
  await page.getByRole("link", { name: "New draft", exact: true }).waitFor();
  assert.equal(await page.getByRole("link", { name: /^Review \d+ changes$/u }).count(), 0);
  const background = await page.getByRole("link", { name: "New draft", exact: true }).evaluate((element) => getComputedStyle(element).backgroundColor);
  assert.notEqual(background, "rgba(0, 0, 0, 0)");
  await page.getByRole("region", { name: "Your changes", exact: true }).waitFor();
});

const mixedChanges = [
  changeRow("m-1", "Mine, oldest open", "member@example.test", "open", 2),
  changeRow("t-1", "Theirs, open", "maintainer@example.test", "open", 3),
  changeRow("m-2", "Mine, rejected", "member@example.test", "rejected", 4),
  changeRow("t-2", "Theirs, approved", "admin@example.test", "approved", 5),
  changeRow("m-3", "Mine, approved", "member@example.test", "approved", 6),
  ...Array.from({ length: 4 }, (_, index) => changeRow(`m-${index + 4}`, `Mine, extra ${index + 1}`, "member@example.test", "approved", 7 + index)),
];

test("a member finds their own Changes on the Dashboard and the Yours tab", async (t) => {
  const requests = [];
  const page = await openConsole(t, identityFixture({ persona: "member", route(_req, res, url) {
    if (url.pathname === "/api/changes") { requests.push(url.search); return reply(res, 200, changePage(mixedChanges, url)), true; }
    if (url.pathname === "/api/items") return reply(res, 200, { items: [], next: null }), true;
    return false;
  } }), { initialHash: "#/dashboard", viewport: { width: 1280, height: 900 } });
  const yours = page.getByRole("region", { name: "Your changes", exact: true });
  await yours.getByRole("link", { name: "Mine, extra 4", exact: true }).waitFor();
  const titles = await yours.getByRole("link").allTextContents();
  assert.deepEqual(titles.filter((text) => text.startsWith("Mine")),
    ["Mine, extra 4", "Mine, extra 3", "Mine, extra 2", "Mine, extra 1", "Mine, approved"].slice(0, 5), "newest first, capped at five, any status");
  assert.equal(await yours.getByRole("link", { name: /^Theirs/u }).count(), 0, "only the caller's own Changes");
  assert.ok(requests.some((search) => search === "?author=me"), requests.join(" "));
  await yours.getByRole("link", { name: "View all yours", exact: true }).click();
  assert.equal(new URL(page.url()).hash, "#/changes?status=yours");
  const table = page.getByRole("table", { name: "Submitted changes" });
  await table.getByRole("link", { name: "Mine, oldest open", exact: true }).waitFor();
  assert.equal(await table.getByRole("link", { name: /^Theirs/u }).count(), 0);
  assert.equal(await table.getByRole("row").count(), 8, "a header and seven of their own Changes");
  await page.getByRole("radio", { name: "Yours", exact: true }).and(page.locator('[aria-checked="true"]')).waitFor();
  assert.ok(requests.some((search) => search.includes("author=me") && search.includes("limit=10")), requests.join(" "));
  await page.getByRole("radio", { name: "All", exact: true }).click();
  await table.getByRole("link", { name: "Theirs, open", exact: true }).waitFor();
});

test("a member with no Changes sees a quiet empty state in both places", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "member", route(_req, res, url) {
    if (url.pathname === "/api/changes") return reply(res, 200, changePage([changeRow("t-1", "Theirs", "admin@example.test", "open", 3)], url)), true;
    if (url.pathname === "/api/items") return reply(res, 200, { items: [], next: null }), true;
    return false;
  } }), { initialHash: "#/dashboard" });
  await page.getByRole("region", { name: "Your changes", exact: true }).getByText("You haven’t submitted any changes.").waitFor();
  await page.goto(`${page.url().split("#")[0]}#/changes?status=yours`);
  await page.getByText("You haven’t submitted any changes.").waitFor();
});

test("an empty drafts panel is a quiet 56px strip", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route: queueRoute(sixOpen) }), { initialHash: "#/dashboard", viewport: { width: 1280, height: 900 } });
  const drafts = page.getByRole("region", { name: "Your drafts", exact: true });
  await drafts.getByText("You have no unsubmitted drafts.", { exact: true }).waitFor();
  const box = await drafts.boundingBox();
  assert.ok(box && Math.abs(box.height - 56) <= 1, "strip is 56px, was " + box?.height);
  const surface = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("span"));
    probe.style.color = "var(--surface)";
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  assert.equal(await drafts.evaluate((element) => getComputedStyle(element).backgroundColor), surface);
});

test("on a phone the reviewer's queue is in the first screen", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route: queueRoute(sixOpen) }), { initialHash: "#/dashboard", viewport: { width: 390, height: 844 } });
  const row = page.getByRole("region", { name: "Waiting for your review", exact: true }).getByRole("listitem").first();
  await row.waitFor();
  assert.ok((await row.boundingBox()).y < 600, "first actionable row sits above 600px");
  const summary = await page.locator(".summary-item").first().boundingBox();
  assert.ok(Math.abs(summary.height - 56) <= 1, "summary report is a 56px row, was " + summary.height);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
});

test("workspace search finds the Library by the words people used for it", async (t) => {
  const page = await openConsole(t, identityFixture(), { initialHash: "#/dashboard" });
  await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
  const search = page.getByRole("combobox", { name: "Search pages and approved standards", exact: true });
  for (const words of ["standards", "catalog", "rules"]) {
    await page.keyboard.press("ControlOrMeta+k");
    await search.and(page.locator(":focus")).waitFor();
    await page.keyboard.type(words);
    await page.getByRole("option", { name: /^Library/ }).waitFor();
    await page.keyboard.press("Escape");
    await search.waitFor({ state: "hidden" });
  }
});

test("an item that doesn't exist links back to the Library", async (t) => {
  const page = await openConsole(t, identityFixture(), { initialHash: "#/library/items/rule%3Amissing" });
  await page.getByText("No standard has the key", { exact: false }).waitFor();
  const link = page.getByRole("link", { name: "Browse library", exact: true });
  assert.equal(await link.getAttribute("href"), "#/library");
  await link.click();
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
});
