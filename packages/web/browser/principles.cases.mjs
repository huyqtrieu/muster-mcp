import assert from "node:assert/strict";
import { test } from "node:test";
import { body, changePage, reply, openConsole, identityFixture, holdApi, holdButton, chooseOption, toasts } from "./harness.mjs";
import { changeUrl, openChange, ruleDetail, ruleKey, ruleUrl } from "./fixtures.mjs";

// Shared primitives of the UI principles round: tabular numbers, badges on tinted cells, loaders inside panels, page intros.

const harness = "/browser/version-state.harness.tsx";
const mount = (page, kind, props) => page.evaluate(async ([harness, kind, props]) => {
  const module = await import(/* @vite-ignore */ harness);
  module.mount(kind, props);
}, [harness, kind, props]);
/** The text of every button or link in the content area filled with the accent, the mark of a primary action. */
const primaries = (page) => page.locator("main").evaluate((main) => {
  const probe = document.createElement("div");
  probe.style.background = "var(--accent)";
  document.body.append(probe);
  const accent = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return [...main.querySelectorAll("a, button")].filter((node) => getComputedStyle(node).backgroundColor === accent)
    .map((node) => node.textContent.trim());
});
const tabular = (locator) => locator.evaluate((el) => getComputedStyle(el).fontVariantNumeric.includes("tabular-nums"));

test("a character counter keeps one width while its digits change", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "maintainer" }), { reducedMotion: "reduce" });
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("tab", { name: "Content", exact: true }).click();
  const summary = page.getByLabel("Summary", { exact: true });
  const counter = () => summary.evaluate((field) => {
    const hint = document.getElementById(field.getAttribute("aria-describedby").split(" ")[0]);
    const range = document.createRange();
    range.selectNodeContents(hint);
    return { width: range.getBoundingClientRect().width, tabular: getComputedStyle(hint).fontVariantNumeric.includes("tabular-nums"), text: hint.textContent };
  });
  await summary.fill("x".repeat(11));
  const eleven = await counter();
  await summary.fill("x".repeat(18));
  const eighteen = await counter();
  assert.match(eleven.text, /^11 /);
  assert.match(eighteen.text, /^18 /);
  assert.equal(eleven.tabular && eighteen.tabular, true, "the counter uses tabular numbers while within the limit");
  assert.ok(Math.abs(eleven.width - eighteen.width) < 0.01, `11 and 18 characters measure ${eleven.width} and ${eighteen.width}`);
});

test("the save status uses tabular numbers", async (t) => {
  const page = await openConsole(t, identityFixture(), { reducedMotion: "reduce" });
  await page.getByRole("link", { name: "New draft" }).click();
  await page.locator(".save-status").first().waitFor({ state: "attached" });
  assert.equal(await tabular(page.locator(".save-status").first()), true);
});

const bulkRules = (count) => Array.from({ length: count }, (_, index) => {
  const number = String(index + 1).padStart(4, "0");
  return { key: `rule:bulk/r${number}`, kind: "rule", id: `bulk/r${number}`, summary: `Bulk rule ${number}`,
    draftVersion: 12, approvedVersion: 12, etag: `"bulk-${number}"` };
});

test("pagination and the version badges in the Library list use tabular numbers", async (t) => {
  const rows = bulkRules(60);
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/items") return false;
      reply(res, 200, { items: rows, next: null });
      return true;
    },
  }), { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const pagination = page.getByRole("navigation", { name: "Pagination", exact: true });
  await pagination.getByText("1–10 of 60", { exact: true }).waitFor();
  assert.equal(await tabular(pagination), true);
  assert.equal(await tabular(pagination.getByText("1–10 of 60", { exact: true })), true);
  assert.equal(await tabular(pagination.getByRole("link", { name: "Page 2", exact: true })), true);
  const badge = page.getByRole("list", { name: "Library items", exact: true }).locator("[data-slot=badge]").first();
  assert.equal(await tabular(badge), true);
});

test("badges use tabular numbers", async (t) => {
  const page = await openConsole(t, identityFixture(), { reducedMotion: "reduce", viewport: { width: 1280, height: 800 } });
  await page.getByRole("link", { name: "New draft", exact: true }).waitFor();
  await mount(page, "strip", { approved: { version: 12 }, proposed: { version: 12, inReview: true } });
  const strip = page.locator("#state-harness");
  await strip.locator("[data-slot=badge]").first().waitFor();
  for (const badge of await strip.locator("[data-slot=badge]").all()) assert.equal(await tabular(badge), true);
});

test("the approved badge reads against the approved cell and sits on the content edge in both themes", async (t) => {
  const page = await openConsole(t, identityFixture(), { reducedMotion: "reduce", viewport: { width: 1280, height: 800 } });
  await page.getByRole("link", { name: "New draft", exact: true }).waitFor();
  await mount(page, "strip", { approved: { version: 1, summary: "Check page bounds" }, proposed: { version: 2, changeHref: "#/changes/1" }, preview: true });
  const cell = page.locator("#state-harness .state-cell").first();
  const badge = cell.getByText("Approved v1", { exact: true });
  const heading = cell.getByRole("heading", { name: "Reaching agents today" });
  await badge.waitFor();
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
    const [fill, ground] = await Promise.all([
      badge.evaluate((el) => getComputedStyle(el).backgroundColor), cell.evaluate((el) => getComputedStyle(el).backgroundColor)]);
    assert.notEqual(fill, ground, `${theme}: the pill differs from its cell`);
    const [b, h] = await Promise.all([badge.boundingBox(), heading.boundingBox()]);
    assert.ok(Math.abs(b.x - h.x) <= 1, `${theme}: badge left ${b.x} against heading left ${h.x}`);
  }
});

test("the two state links sit at least 20px apart", async (t) => {
  const page = await openConsole(t, identityFixture(), { reducedMotion: "reduce", viewport: { width: 1280, height: 800 } });
  await page.getByRole("link", { name: "New draft", exact: true }).waitFor();
  await mount(page, "strip", { approved: { version: 1 }, proposed: { version: 2, changeHref: "#/changes/1" }, preview: true });
  const change = page.getByRole("link", { name: "Open the Change" });
  const preview = page.getByRole("link", { name: "Preview where this applies" });
  await preview.waitFor();
  const [a, b] = await Promise.all([change.boundingBox(), preview.boundingBox()]);
  assert.ok(b.x - (a.x + a.width) >= 20, `links are ${b.x - (a.x + a.width)}px apart`);
});

test("a loader inside a panel is not a second panel", async (t) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const page = await openConsole(t, identityFixture({
    persona: "admin", mcpConnect: true, classificationEnabled: true,
    async route(_req, res, url) {
      if (url.pathname === "/api/mcp/tokens") { await held; reply(res, 200, { tokens: [] }); }
      else if (url.pathname === "/api/members") reply(res, 200, { members: [{ email: "member@example.test", role: "member", disabled: false }] });
      else if (url.pathname === "/api/classification/labels") { await held; reply(res, 200, { labels: [] }); }
      else return false;
      return true;
    },
  }), { initialHash: "#/connect-mcp", reducedMotion: "reduce" });
  await page.getByRole("status").getByText("Loading active tokens…", { exact: true }).waitFor();
  assert.equal(await page.locator(".panel .panel").count(), 0, "no card in a card on Connect MCP");
  await page.goto(new URL("#/classification", page.url()).href);
  await page.getByRole("status").getByText("Loading labels…", { exact: true }).waitFor();
  assert.equal(await page.locator(".panel .panel").count(), 0, "no card in a card on Classification");
  release();
  await page.getByRole("table", { name: "Shared labels", exact: true }).getByText("No labels yet").first().waitFor();
});

test("a Project's usage loads in skeleton records inside its section, not a second panel", async (t) => {
  const item = { kind: "project", id: "shop", match: { remotes: [], roots: [] }, mode: "inject", ungated: [], stack_overrides: {}, log_paths: false };
  const version = { version: 1, item, digest: "0a10b21c32d4", author: "member@example.test", createdAt: "2026-08-03T08:30:00Z" };
  const held = holdApi(t, "/api/standards/approved", identityFixture({ route(_req, res, url) {
    if (url.pathname === "/api/items/project%3Ashop") {
      return reply(res, 200, { key: "project:shop", kind: "project", id: "shop", draft: { ...version, etag: '"shop-1"' }, approved: version,
        versions: [version], review: null }), true;
    }
    if (url.pathname === "/api/standards/approved") return reply(res, 200, { items: [], next: null, catalog: "c1" }), true;
    return false;
  } }));
  const page = await openConsole(t, held.fixture, { initialHash: "#/library/items/project%3Ashop", reducedMotion: "reduce" });
  await held.arrived;
  const usage = page.getByRole("region", { name: "Used by this Project" });
  await usage.getByRole("status").getByText("Loading approved standards…", { exact: true }).waitFor();
  assert.equal(await usage.locator(".panel").count(), 0, "no card inside the section");
  assert.equal(await usage.locator(".loading-records .record").count(), 2, "two skeleton records");
  const bars = await usage.locator('.loading-records [data-slot="skeleton"]').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
  assert.ok(bars.every((width) => width >= 24), "each bar takes its line's width: " + bars.join(", "));
  held.release();
  await usage.locator(".loading-records").waitFor({ state: "detached" });
});

test("every page intro is one 14px line style, 8px under the heading", async (t) => {
  const pages = [
    ["#/classification", "Labels group standards for browsing and filtering.", { persona: "admin", classificationEnabled: true }],
    ["#/changes/new", "Put several of your saved drafts into one Change.", {}],
    ["#/workflows", "Team workflows chain agent steps and review gates.", {}],
    ["#/preview", "Shows what std would select from the approved standards", {}],
  ];
  for (const [hash, text, options] of pages) {
    const page = await openConsole(t, identityFixture(options), { initialHash: hash, reducedMotion: "reduce", viewport: { width: 1280, height: 900 } });
    const intro = page.getByText(text).first();
    await intro.waitFor();
    const measured = await intro.evaluate((el) => {
      const heading = document.querySelector("main h1").getBoundingClientRect();
      return { size: getComputedStyle(el).fontSize, gap: el.getBoundingClientRect().top - heading.bottom };
    });
    assert.equal(measured.size, "14px", `${hash} intro size`);
    assert.ok(Math.abs(measured.gap - 8) <= 1, `${hash} heading-to-intro gap is ${measured.gap}`);
  }
});

// Skeletons: a slow request shows the page's shape, and the content lands where the shape was.

const wide = { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" };
const top = (locator) => locator.evaluate((el) => el.getBoundingClientRect().top);

test("an item page shows its shape while it loads, and the editor lands where the skeleton's tray was", async (t) => {
  const held = holdApi(t, ruleUrl, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== ruleUrl) return false;
      reply(res, 200, ruleDetail(2));
      return true;
    },
  }));
  const page = await openConsole(t, held.fixture, { initialHash: `#/library/items/${encodeURIComponent(ruleKey)}`, ...wide });
  const skeleton = page.locator('[data-skeleton="item"]');
  await skeleton.waitFor();
  await page.getByRole("status").getByText("Loading item…", { exact: true }).waitFor({ state: "attached" });
  assert.equal(await skeleton.getAttribute("aria-hidden"), "true");
  const height = await skeleton.evaluate((el) => el.getBoundingClientRect().height);
  assert.ok(height >= 400, `the item skeleton is ${height}px tall`);
  const tray = await top(skeleton.locator(".skeleton-tray"));
  held.release();
  const tabs = page.getByRole("tablist", { name: "Editor mode" });
  await tabs.waitFor();
  assert.equal(await skeleton.count(), 0);
  const landed = await top(tabs);
  assert.ok(Math.abs(landed - tray) <= 24, `the editor tabs land at ${landed}px, the skeleton tray was at ${tray}px`);
});

test("a Change page shows its diff beside its review while it loads", async (t) => {
  const held = holdApi(t, changeUrl, identityFixture({
    persona: "maintainer",
    route(_req, res, url) {
      if (url.pathname === changeUrl) reply(res, 200, openChange);
      else if (url.pathname === "/api/changes") reply(res, 200, changePage([], url));
      else return false;
      return true;
    },
  }));
  const page = await openConsole(t, held.fixture, { initialHash: `#/changes/${openChange.id}`, ...wide });
  const skeleton = page.locator('[data-skeleton="change"]');
  await skeleton.waitFor();
  await page.getByRole("status").getByText("Loading change…", { exact: true }).waitFor({ state: "attached" });
  const [diff, review] = await Promise.all([skeleton.locator(".skeleton-diff").boundingBox(), skeleton.locator(".skeleton-review").boundingBox()]);
  assert.ok(diff.height >= 320, `the diff shape is ${diff.height}px tall`);
  assert.ok(review.height >= 288, `the review shape is ${review.height}px tall`);
  assert.ok(review.x > diff.x + diff.width && Math.abs(review.y - diff.y) <= 1, "the review shape sits beside the diff shape");
  held.release();
  await page.getByRole("heading", { level: 1, name: openChange.title }).waitFor();
  assert.equal(await skeleton.count(), 0);
});

test("a workflow shows its heading, toolbar and canvas well while it loads", async (t) => {
  const key = "workflow:release-train";
  const path = `/api/items/${encodeURIComponent(key)}`;
  const item = { kind: "workflow", id: "release-train", name: "Release train",
    steps: [{ id: "sign-off", label: "Sign off", type: "gate" }], edges: [] };
  const version = { version: 1, digest: "d", author: "member@example.test", createdAt: "2026-12-12T09:00:00.000Z", item };
  const held = holdApi(t, path, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== path) return false;
      reply(res, 200, { key, kind: "workflow", id: item.id, draft: { ...version, etag: "e" }, approved: version, review: null, versions: [] });
      return true;
    },
  }));
  const page = await openConsole(t, held.fixture, { initialHash: `#/workflows/items/${encodeURIComponent(key)}`, ...wide });
  const skeleton = page.locator('[data-skeleton="workflow"]');
  await skeleton.waitFor();
  await page.getByRole("status").getByText("Loading workflow…", { exact: true }).waitFor({ state: "attached" });
  const toolbar = await skeleton.locator(".skeleton-toolbar").boundingBox();
  assert.ok(Math.abs(toolbar.height - 48) <= 1, `the toolbar shape is ${toolbar.height}px tall`);
  const well = skeleton.locator(".workflow-canvas");
  const box = await well.boundingBox();
  assert.ok(box.height >= 352, `the canvas well is ${box.height}px tall`);
  assert.notEqual(await well.evaluate((el) => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
  held.release();
  const canvas = page.locator(".workflow-canvas");
  await page.getByRole("heading", { level: 1, name: "Release train" }).waitFor();
  assert.equal(await skeleton.count(), 0);
  const landed = (await canvas.boundingBox()).y;
  assert.ok(Math.abs(landed - box.y) <= 24, `the canvas lands at ${landed}px, the well was at ${box.y}px`);
});

test("the Changes status filter is in place before the list loads and holds still when it arrives", async (t) => {
  const changes = [{ id: "c1", title: "Clarify tag matching", status: "open", author: "member@example.test",
    reviewer: null, createdAt: "2026-08-03T08:30:00Z" }];
  const held = holdApi(t, "/api/changes", identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      reply(res, 200, changePage(changes, url));
      return true;
    },
  }));
  const page = await openConsole(t, held.fixture, { initialHash: "#/changes", ...wide });
  const filter = page.getByRole("radiogroup", { name: "Filter changes by status" });
  await filter.waitFor();
  assert.equal(await filter.getByRole("radio").count(), 5);
  await page.getByRole("status").getByText("Loading changes…", { exact: true }).waitFor({ state: "attached" });
  const rows = page.locator(".changes-skeleton tbody tr");
  assert.equal(await rows.count(), 6);
  for (const row of await rows.all()) assert.equal(Math.round((await row.boundingBox()).height), 52);
  const before = await top(filter);
  held.release();
  await page.getByRole("table", { name: "Submitted changes" }).getByRole("link", { name: "Clarify tag matching" }).waitFor();
  assert.equal(await top(filter), before, "the status filter doesn't move when the list arrives");
});

test("the workspace frame appears while the session loads and the sidebar holds still when it arrives", async (t) => {
  const held = holdApi(t, "/api/me", identityFixture());
  let timer;
  void held.arrived.then(() => { timer = setTimeout(held.release, 1000); });
  t.after(() => clearTimeout(timer));
  const page = await openConsole(t, held.fixture, wide);
  await page.getByRole("status").getByText("Loading your session…", { exact: true }).waitFor({ state: "attached" });
  // The search pill's shape is drawn only while the session loads, so the sidebar measured with it is the skeleton's.
  await page.locator(".workspace-topbar .skeleton-search").waitFor();
  const sidebar = page.locator(".workspace-sidebar");
  const before = await sidebar.boundingBox();
  assert.ok(before.width > 150 && before.height > 400, `the sidebar shape is ${before.width}×${before.height}`);
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Library" }).waitFor({ timeout: 5000 });
  assert.deepEqual(await sidebar.boundingBox(), before, "the sidebar doesn't move when the session arrives");
});


// Dashboard, Changes and the review loop.

const reviewDay = (day) => new Date(Date.UTC(2026, 11, day)).toISOString();
const reviewRow = (id, title, author, status, day) => ({ id, title, status, author, reviewer: status === "open" ? null : "admin@example.test", note: null, createdAt: reviewDay(day) });
const openRows = (count) => Array.from({ length: count }, (_, index) => reviewRow("o-" + (index + 1), "Open change " + (index + 1), "member@example.test", "open", 10 + index));
const decidedRows = [reviewRow("d-1", "Decided change 1", "member@example.test", "approved", 2), reviewRow("d-2", "Decided change 2", "member@example.test", "rejected", 3)];
const dashboardRoute = (changes) => (_req, res, url) => {
  if (url.pathname === "/api/changes") return reply(res, 200, changePage(changes, url, "member@example.test")), true;
  return false;
};
const primaryLinks = (page) => page.locator(".page-heading .actions > *").evaluateAll((nodes) => {
  const probe = document.createElement("div");
  probe.style.background = "var(--accent)";
  document.body.append(probe);
  const accent = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return nodes.map((node) => ({ text: node.textContent.trim(), skeleton: node.matches('[data-slot="skeleton"]'),
    primary: getComputedStyle(node).backgroundColor === accent, top: node.getBoundingClientRect().top }));
});

test("the Dashboard heading has no Browse standards link, and at 390 its actions share one row", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route: dashboardRoute([...openRows(6), ...decidedRows]) }),
    { initialHash: "#/dashboard", viewport: { width: 390, height: 800 }, reducedMotion: "reduce" });
  await page.getByRole("link", { name: "Review 6 changes", exact: true }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Browse standards" }).count(), 0);
  const actions = await primaryLinks(page);
  assert.deepEqual(actions.map((action) => action.text.replace(/\s/gu, " ")), ["Review 6 changes", "New draft"]);
  assert.ok(Math.abs(actions[0].top - actions[1].top) <= 1, "both actions share a top: " + actions.map((action) => action.top));
});

test("a reviewer's primary action is a placeholder until the queue is known, then exactly one primary", async (t) => {
  const held = holdApi(t, "/api/changes", identityFixture({ persona: "maintainer", route: dashboardRoute([...openRows(3), ...decidedRows]) }));
  const page = await openConsole(t, held.fixture, { initialHash: "#/dashboard", ...wide });
  await held.arrived;
  await page.getByRole("link", { name: "New draft", exact: true }).waitFor();
  const waiting = await primaryLinks(page);
  assert.equal(waiting.filter((action) => action.primary).length, 0, "no primary while the queue loads");
  assert.equal(waiting.filter((action) => action.skeleton).length, 1, "one skeleton button");
  held.release();
  await page.getByRole("link", { name: "Review 3 changes", exact: true }).waitFor();
  const settled = await primaryLinks(page);
  assert.equal(settled.filter((action) => action.primary).length, 1);
  assert.equal(settled.filter((action) => action.skeleton).length, 0);
  const empty = await openConsole(t, identityFixture({ persona: "maintainer", route: dashboardRoute(decidedRows) }), { initialHash: "#/dashboard", ...wide });
  await empty.getByRole("link", { name: "New draft", exact: true }).waitFor();
  await empty.getByText("0 open changes").waitFor();
  const quiet = await primaryLinks(empty);
  assert.deepEqual(quiet.map((action) => [action.text, action.primary]), [["New draft", true]]);
});

test("the Dashboard shows its body while the changes load", async (t) => {
  const held = holdApi(t, "/api/changes", identityFixture({
    persona: "maintainer",
    route(req, res, url) {
      if (url.pathname === "/api/items") return reply(res, 200, { items: [{ key: "rule:a/b", kind: "rule", id: "a/b", summary: "A", draftVersion: 1, approvedVersion: 1, draftAuthor: null }], next: null }), true;
      return dashboardRoute([...openRows(3), ...decidedRows])(req, res, url);
    },
  }));
  const page = await openConsole(t, held.fixture, { initialHash: "#/dashboard", ...wide });
  await held.arrived;
  await page.getByText("1 approved", { exact: false }).waitFor();
  assert.equal(await page.getByRole("status").getByText("Loading dashboard…", { exact: true }).count(), 1);
  // Recently decided holds its full five rows, so what sits under it stays put when they land.
  for (const [name, count] of [["Waiting for your review", 3], ["Recently decided", 5]]) {
    const rows = page.getByRole("region", { name, exact: true }).locator(".record");
    assert.equal(await rows.count(), count, name + " shows " + count + " skeleton rows");
    assert.ok((await rows.first().boundingBox()).height >= 56, "at the record height");
  }
  held.release();
  await page.getByRole("link", { name: "Open change 1" }).waitFor();
});

test("an empty Your drafts strip is its heading and its sentence, with no link, and a wrapped sentence keeps the panel's rail", async (t) => {
  const page = await openConsole(t, identityFixture({ route(_req, res, url) {
    if (url.pathname === "/api/changes") return reply(res, 200, changePage([], url)), true;
    return false;
  } }), { initialHash: "#/dashboard", viewport: { width: 320, height: 800 }, reducedMotion: "reduce" });
  const strip = page.getByRole("region", { name: "Your drafts", exact: true });
  await strip.getByText("You have no unsubmitted drafts.").waitFor();
  assert.equal(await strip.getByRole("link", { name: "Submit drafts" }).count(), 0);
  const [heading, sentence] = await Promise.all([strip.getByRole("heading").boundingBox(), strip.getByText("You have no unsubmitted drafts.").boundingBox()]);
  assert.ok(sentence.y > heading.y + heading.height - 1, "the sentence wraps under the heading at 320");
  assert.ok(Math.abs(heading.x - sentence.x) <= 1, "the sentence starts at " + sentence.x + ", the heading at " + heading.x);
  const panel = await strip.boundingBox();
  assert.ok(sentence.x - panel.x >= 12, "the sentence keeps the panel's inner rail: " + (sentence.x - panel.x));
});

test("the three Dashboard reports line up their labels and links", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route(req, res, url) {
    if (url.pathname === "/api/items") return reply(res, 200, { items: [
      ...["rule", "agent", "stack", "kit", "project"].flatMap((kind, index) => [{ key: kind + ":a", kind, id: "a", summary: "A", draftVersion: 1, approvedVersion: 1, draftAuthor: null }, { key: kind + ":b" + index, kind, id: "b" + index, summary: "B", draftVersion: 1, approvedVersion: 1, draftAuthor: null }]),
      { key: "workflow:w", kind: "workflow", id: "w", summary: "W", draftVersion: 2, approvedVersion: 1, inReview: true, draftAuthor: null },
    ], next: null }), true;
    return dashboardRoute([...openRows(6), ...decidedRows])(req, res, url);
  } }), { initialHash: "#/dashboard", ...wide });
  await page.getByText("6 awaiting your review").waitFor();
  await page.getByText("10 approved").waitFor();
  const tops = (selector) => page.locator(".dashboard-summary " + selector).evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
  for (const selector of [".summary-label", ".summary-link"]) {
    const found = await tops(selector);
    assert.equal(found.length, 3);
    assert.ok(Math.max(...found) - Math.min(...found) <= 1, selector + " tops " + found);
  }
});

test("a single-status Changes tab drops the Status column, while All and Yours keep it", async (t) => {
  const rows = [...openRows(2), ...decidedRows];
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route: dashboardRoute(rows) }), { initialHash: "#/changes?status=open", ...wide });
  const table = page.getByRole("table", { name: "Submitted changes", exact: true });
  await table.getByRole("link", { name: "Open change 1" }).waitFor();
  assert.equal(await table.getByRole("columnheader", { name: "Status", exact: true }).count(), 0);
  assert.equal(await table.locator("[data-slot=badge]").count(), 0);
  await page.goto(new URL("#/changes?status=all", page.url()).href);
  await table.getByRole("columnheader", { name: "Status", exact: true }).waitFor();
  assert.equal(await table.locator("tbody [data-slot=badge]").count(), 4);
  await page.goto(new URL("#/changes?status=approved", page.url()).href);
  // The All tab's rows stay in place until the Approved list lands, so wait for the column to go rather than for a row.
  await page.getByRole("link", { name: "Open change 1" }).waitFor({ state: "detached" });
  await table.getByRole("link", { name: "Decided change 1" }).waitFor();
  assert.equal(await table.getByRole("columnheader", { name: "Status", exact: true }).count(), 0);
});

test("the nav review count drops as soon as a decision is recorded", async (t) => {
  let rows = [...openRows(6), ...decidedRows];
  const detail = { ...openChange, id: "o-1", title: "Open change 1", createdAt: reviewDay(10) };
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route(req, res, url) {
    if (url.pathname === "/api/changes/o-1") return reply(res, 200, { ...detail, status: rows[0].status }), true;
    if (url.pathname === "/api/changes/o-1/review" && req.method === "POST") {
      rows = [{ ...rows[0], status: "approved" }, ...rows.slice(1)];
      return reply(res, 200, { ...detail, status: "approved", reviewer: "maintainer@example.test" }), true;
    }
    return dashboardRoute(rows)(req, res, url);
  } }), { initialHash: "#/changes/o-1", ...wide });
  const count = page.getByRole("navigation", { name: "Workspace" }).locator(".workspace-link-count");
  await count.getByText("6", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Approve this change?", exact: true }).getByRole("button", { name: "Confirm approval", exact: true }).click();
  await page.getByRole("note").filter({ hasText: "Approval recorded." }).waitFor();
  await count.getByText("5", { exact: true }).waitFor();
  assert.ok(new URL(page.url()).hash.startsWith("#/changes/o-1"), "no navigation happened");
});

const itemRoute = (draftVersion = 2, saved) => async (req, res, url) => {
  if (url.pathname === ruleUrl) return reply(res, 200, ruleDetail(draftVersion)), true;
  if (url.pathname === `${ruleUrl}/draft` && req.method === "PUT") {
    return reply(res, 200, { key: ruleKey, draft: ruleDetail(3, await body(req)).draft, warnings: saved ?? [] }), true;
  }
  return false;
};

test("the version history switch sits in the editor's tab row and still shows the history", async (t) => {
  const page = await openConsole(t, identityFixture({ route: itemRoute() }),
    { initialHash: `#/library/items/${encodeURIComponent(ruleKey)}`, ...wide });
  const form = page.getByRole("form", { name: "Rule editor" });
  const history = form.getByRole("button", { name: "Version history (2)", exact: true });
  await history.waitFor();
  assert.equal(await page.locator(".state-strip").getByRole("button", { name: /Version history/ }).count(), 0, "not in the strip");
  const [button, json] = await Promise.all([top(history), top(form.getByRole("tab", { name: "JSON", exact: true }))]);
  assert.ok(Math.abs(button - json) <= 4, `the switch is at ${button}px, the JSON tab at ${json}px`);
  assert.equal(await tabular(history), true, "the count in the switch doesn't jiggle");
  await history.click();
  await page.getByRole("region", { name: "Version history" }).waitFor();
  assert.equal(await history.getAttribute("aria-expanded"), "true");
});

test("someone with no draft to edit finds the version history switch at the top of the source panel", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) { return url.pathname === ruleUrl ? (reply(res, 200, { ...ruleDetail(2), draft: null }), true) : false; },
  }),
    { initialHash: `#/library/items/${encodeURIComponent(ruleKey)}`, ...wide });
  const panel = page.locator(".item-main .panel");
  const history = panel.getByRole("button", { name: "Version history (2)", exact: true });
  await history.waitFor();
  await history.click();
  await panel.getByRole("region", { name: "Version history" }).waitFor();
});

test("a save is confirmed by the status pill and the toast, with warnings above the draft actions", async (t) => {
  const warnings = [{ kind: "rule", id: "paging/orders", severity: "warning", code: "check_context", field: "when.paths", message: "Check the paths." }];
  const page = await openConsole(t, identityFixture({ route: itemRoute(2, warnings) }),
    { initialHash: `#/library/items/${encodeURIComponent(ruleKey)}`, ...wide });
  const form = page.getByRole("form", { name: "Rule editor" });
  await page.getByRole("tab", { name: "Content", exact: true }).click();
  await page.getByLabel("Summary", { exact: true }).fill("Refine the page bounds");
  await form.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v3 saved", { exact: true }).waitFor();
  await form.locator(".save-status").getByText("Saved", { exact: true }).waitFor();
  assert.equal(await page.getByText("Draft v3 saved.", { exact: true }).count(), 0, "no notice above the editor");
  const warned = form.getByRole("region", { name: "Save warnings" });
  await warned.waitFor();
  const before = await warned.evaluate((el) => !!(el.compareDocumentPosition(document.getElementById("draft-actions")) & Node.DOCUMENT_POSITION_FOLLOWING));
  assert.equal(before, true, "the warnings come before the draft actions");
  assert.equal(await warned.evaluate((el) => el.closest("form") !== null), true, "and sit inside the form");
});

test("the Preview's counts use tabular numbers", async (t) => {
  const items = [{ kind: "settings", id: "settings", brief_chars: 6000, read_chars: 4000, pull_chars: 8000, compact_chars: 8000, inject_on_read: true, tasks: {} },
    { kind: "agent", id: "demo-coder", instructions: "Make focused changes.", done: [], rules: [], kits: [], brief_cap: 6000, skip: false },
    { kind: "project", id: "shop", match: { remotes: [], roots: [] }, mode: "inject", ungated: [], stack_overrides: {}, log_paths: false },
    { kind: "rule", id: "a/one", when: {}, level: "should", summary: "One.", body: "Follow it.", owner: "member@example.test", review_by: "2099-12-01" },
    { kind: "rule", id: "b/two", when: { projects: ["billing"] }, level: "should", summary: "Two.", body: "Follow it.", owner: "member@example.test", review_by: "2099-12-01" }];
  const page = await openConsole(t, identityFixture({ route(_req, res, url) {
    if (url.pathname !== "/api/standards/approved") return false;
    reply(res, 200, { items: items.map((item) => ({ key: `${item.kind}:${item.id}`, version: 1, digest: "0a10b21c32d4", item })), next: null, catalog: "c1" });
    return true;
  } }), { initialHash: "#/preview?role=demo-coder&project=shop", ...wide });
  const heading = page.locator("#preview-selected");
  await heading.waitFor();
  assert.equal(await tabular(heading), true);
  assert.equal(await tabular(page.locator(".preview-group-heading").first()), true);
  assert.equal(await tabular(page.getByRole("button", { name: /^Not selected \(\d+\)$/ })), true);
});

test("an empty catalog says what a standard is and offers one New draft", async (t) => {
  const page = await openConsole(t, identityFixture({ route(_req, res, url) {
    if (url.pathname !== "/api/items") return false;
    reply(res, 200, { items: [], next: null });
    return true;
  } }), { initialHash: "#/library", ...wide });
  const empty = page.locator(".empty-state");
  await empty.getByText("No standards yet.", { exact: true }).waitFor();
  await empty.getByText("A standard reaches agents once someone drafts it and a maintainer or admin approves it.", { exact: true }).waitFor();
  assert.equal(await empty.getByRole("link").count(), 1);
  // One New draft on the whole page, and it is the page's only primary: the heading's steps aside for the empty state's.
  const newDraft = page.getByRole("link", { name: "New draft", exact: true });
  assert.equal(await newDraft.getAttribute("href"), "#/library/new");
  assert.equal(await page.locator(".page-heading").getByRole("link").count(), 0, "the heading offers no second New draft");
  assert.deepEqual(await primaries(page), ["New draft"]);
});

test("a catalog with standards keeps New draft in the heading as the page's one primary", async (t) => {
  const page = await openConsole(t, identityFixture({ route(_req, res, url) {
    if (url.pathname !== "/api/items") return false;
    reply(res, 200, { items: [{ key: "rule:a/b", kind: "rule", id: "a/b", summary: "A", draftVersion: 1, approvedVersion: 1, draftAuthor: null }], next: null });
    return true;
  } }), { initialHash: "#/library", ...wide });
  await page.getByRole("list", { name: "Library items", exact: true }).getByRole("link").waitFor();
  await page.locator(".page-heading").getByRole("link", { name: "New draft", exact: true }).waitFor();
  assert.deepEqual(await primaries(page), ["New draft"]);
});

// Administration: role saves wait for the server, access changes sit behind a fold, labels show at once, lists hold still.

const teammate = "teammate@example.test";
/** The Members page with one teammate; `respond` answers each PATCH to the teammate after recording its body in `patches`. */
const membersFixture = (patches, respond = (res) => reply(res, 204)) => identityFixture({
  persona: "admin",
  async route(req, res, url) {
    if (url.pathname === "/api/members" && req.method === "GET") {
      reply(res, 200, { members: [
        { email: "admin@example.test", role: "admin", disabled: false },
        { email: teammate, role: "member", disabled: false },
      ] });
      return true;
    }
    if (url.pathname === `/api/members/${encodeURIComponent(teammate)}` && req.method === "PATCH") {
      patches.push(await body(req));
      await respond(res);
      return true;
    }
    return false;
  },
});
const memberRow = (page, email) => page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: email, exact: true }) });

test("a role changes only when Save role is pressed, and the row shows it once the server confirms", async (t) => {
  const patches = [];
  const outcomes = [Promise.withResolvers(), Promise.withResolvers()];
  let attempt = 0;
  const page = await openConsole(t, membersFixture(patches, async (res) => {
    const { status, value } = await outcomes[attempt++].promise;
    reply(res, status, value);
  }), { initialHash: "#/members", ...wide });
  t.after(() => outcomes.forEach((outcome) => outcome.resolve({ status: 204 })));
  const row = memberRow(page, teammate);
  const role = row.getByRole("combobox", { name: "Role", exact: true });
  await role.waitFor();
  assert.equal(await page.getByRole("button", { name: /^Save (permissions|role)$/ }).count(), 0, "no save button at rest");

  await chooseOption(role, "Maintainer");
  const save = row.getByRole("button", { name: "Save role", exact: true });
  await save.click();
  await toasts(page).getByText("Saving role", { exact: true }).waitFor();
  assert.deepEqual(patches, [{ role: "maintainer", disabled: false }]);
  outcomes[0].resolve({ status: 500, value: { detail: "The role couldn’t be saved." } });
  await row.getByRole("alert").getByText("The role couldn’t be saved.", { exact: true }).waitFor();
  assert.equal(await role.innerText(), "Member", "a refused role goes back to the saved one");

  await chooseOption(role, "Maintainer");
  await save.click();
  outcomes[1].resolve({ status: 204 });
  await toasts(page).getByText("Role changed", { exact: true }).waitFor();
  await toasts(page).getByText(teammate, { exact: true }).first().waitFor();
  await save.waitFor({ state: "detached" });
  assert.equal(await role.innerText(), "Maintainer");
  assert.equal(await row.getByRole("alert").count(), 0);
});

test("disabling access starts from a quiet Disable access… that reveals the warning and the hold, and a disabled member can be restored", async (t) => {
  const patches = [];
  const page = await openConsole(t, membersFixture(patches), { initialHash: "#/members", ...wide });
  const row = memberRow(page, teammate);
  const start = row.getByRole("button", { name: "Disable access…", exact: true });
  await start.waitFor();
  assert.equal(await page.getByRole("checkbox", { name: "Disable access" }).count(), 0, "no Disable access checkbox at rest");
  const [color, danger] = await start.evaluate((button) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--danger)";
    button.append(probe);
    const colors = [getComputedStyle(button).color, getComputedStyle(probe).color];
    probe.remove();
    return colors;
  });
  assert.equal(color, danger, "Disable access… is set in the danger color");

  const focused = page.locator(":focus");
  const hold = row.getByRole("button", { name: `Hold to disable access for ${teammate}`, exact: true });
  await start.click();
  await hold.and(focused).waitFor();
  await row.getByText("any MCP tokens issued to them stop working", { exact: false }).waitFor();
  await row.getByRole("button", { name: "Cancel", exact: true }).click();
  await hold.waitFor({ state: "detached" });
  await start.and(focused).waitFor();

  await start.click();
  await holdButton(hold);
  await row.getByText("Disabled", { exact: true }).waitFor();
  assert.deepEqual(patches, [{ role: "member", disabled: true }]);
  const restore = row.getByRole("button", { name: "Restore access", exact: true });
  await restore.click();
  await row.getByText("Active", { exact: true }).waitFor();
  assert.deepEqual(patches[1], { role: "member", disabled: false });
  await start.waitFor();
});

test("a new label shows at once while it is added, comes back out with its text if refused, and the list holds still while it reloads", async (t) => {
  const labels = [{ facet: "stacks", value: "nestjs" }];
  const posts = [Promise.withResolvers(), Promise.withResolvers()];
  let attempt = 0;
  let listHold;
  const page = await openConsole(t, identityFixture({
    persona: "admin", classificationEnabled: true,
    async route(req, res, url) {
      if (url.pathname !== "/api/classification/labels") return false;
      if (req.method === "POST") {
        const label = await body(req);
        const status = await posts[attempt++].promise;
        if (status === 409) return reply(res, 409, { detail: "That label already exists." }), true;
        listHold = Promise.withResolvers();
        labels.push(label);
        reply(res, 201, label);
      } else {
        await listHold?.promise;
        reply(res, 200, { labels });
      }
      return true;
    },
  }), { initialHash: "#/classification", ...wide });
  t.after(() => { posts.forEach((post) => post.resolve(201)); listHold?.resolve(); });
  const table = page.getByRole("table", { name: "Shared labels", exact: true });
  await table.waitFor();
  const field = page.getByRole("textbox", { name: "Label", exact: true });
  await chooseOption(page.getByRole("combobox", { name: "Label group" }), "Tags");
  await field.fill("logging");
  await page.getByRole("button", { name: "Add label", exact: true }).click();
  const tags = table.getByRole("row").filter({ hasText: "Tags" });
  const pending = tags.getByRole("listitem").filter({ hasText: "logging (adding)" });
  await pending.waitFor();
  assert.equal(await field.inputValue(), "");
  await field.and(page.locator(":focus")).waitFor();

  posts[0].resolve(409);
  await pending.waitFor({ state: "detached" });
  await page.getByRole("alert").getByText("That label already exists.", { exact: true }).waitFor();
  await page.getByRole("alert").getByText("“logging” wasn’t added to Tags.", { exact: true }).waitFor();
  assert.equal(await field.inputValue(), "logging");
  assert.equal(await tags.getByRole("listitem").count(), 0);

  await page.getByRole("button", { name: "Add label", exact: true }).click();
  await pending.waitFor();
  posts[1].resolve(201);
  await page.getByRole("status").getByText("Label added.", { exact: true }).waitFor();
  await tags.getByRole("listitem").filter({ hasText: /^logging$/ }).waitFor();
  // The reload after the add is held: the list stays, marked busy, and no loader replaces it.
  await table.and(page.locator("[aria-busy=true]")).waitFor();
  assert.equal(await page.getByRole("status").filter({ hasText: "Loading labels…" }).count(), 0);
  listHold.resolve();
  await table.and(page.locator(":not([aria-busy=true])")).waitFor();
  assert.equal(await tags.getByRole("listitem").count(), 1);
});

const laptop = { id: "token-test", name: "Laptop", recipientEmail: "member@example.test", prefix: "std_mcp_test",
  createdAt: "2026-12-01T00:00:00Z", expiresAt: "2099-12-01T00:00:00Z" };
const tokensFixture = (state) => identityFixture({
  persona: "admin", mcpConnect: true,
  async route(req, res, url) {
    if (url.pathname === "/api/members") reply(res, 200, { members: [{ email: "member@example.test", role: "member", disabled: false }] });
    else if (url.pathname === "/api/mcp/tokens" && req.method === "GET") {
      await state.hold?.promise;
      reply(res, 200, { tokens: state.tokens });
    } else if (url.pathname === `/api/mcp/tokens/${laptop.id}` && req.method === "DELETE") {
      state.tokens = [];
      state.hold = Promise.withResolvers();
      reply(res, 204);
    } else return false;
    return true;
  },
});

test("revoking a token keeps the list in place, busy, until the new one arrives", async (t) => {
  const state = { tokens: [laptop] };
  const page = await openConsole(t, tokensFixture(state), { initialHash: "#/connect-mcp", ...wide });
  t.after(() => state.hold?.resolve());
  const list = page.getByRole("list", { name: "Active MCP tokens", exact: true });
  await list.getByText("std_mcp_test", { exact: true }).waitFor();
  await holdButton(page.getByRole("button", { name: "Hold to revoke Laptop", exact: true }));
  await toasts(page).getByText("Token revoked", { exact: true }).waitFor();
  await list.and(page.locator("[aria-busy=true]")).waitFor();
  assert.equal(await page.getByRole("status").filter({ hasText: "Loading active tokens…" }).count(), 0);
  state.hold.resolve();
  await page.getByText("No active tokens.", { exact: true }).waitFor();
});

test("Generate token is as wide as its label and starts where the third column starts", async (t) => {
  const page = await openConsole(t, tokensFixture({ tokens: [] }), { initialHash: "#/connect-mcp", ...wide });
  const generate = page.getByRole("button", { name: "Generate token", exact: true });
  await generate.waitFor();
  const geometry = await generate.evaluate((button) => {
    const form = button.closest("form");
    const fields = form.querySelectorAll(":scope > .field");
    const second = fields[1].getBoundingClientRect();
    const box = button.getBoundingClientRect();
    return { width: box.width, left: box.left, third: second.right + parseFloat(getComputedStyle(form).columnGap), rem: parseFloat(getComputedStyle(document.documentElement).fontSize) };
  });
  assert.ok(geometry.width < 12 * geometry.rem, `the button is ${geometry.width}px wide`);
  assert.ok(Math.abs(geometry.left - geometry.third) <= 1, `button left ${geometry.left}, third column ${geometry.third}`);
});

test("Copy configuration confirms in place and keeps its width", async (t) => {
  const page = await openConsole(t, identityFixture({
    mcpConnect: true,
    route(_req, res, url) {
      if (url.pathname !== "/api/mcp/tokens") return false;
      reply(res, 200, { tokens: [] });
      return true;
    },
  }), { initialHash: "#/connect-mcp", ...wide });
  const copy = page.getByRole("button", { name: "Copy configuration", exact: true });
  await copy.waitFor();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => undefined } });
  });
  const before = (await copy.boundingBox()).width;
  await copy.click();
  const copied = page.getByRole("button", { name: "Copied", exact: true });
  await copied.waitFor();
  assert.ok(Math.abs((await copied.boundingBox()).width - before) < 0.5, "the button keeps its width");
  await page.getByRole("status").filter({ hasText: "Configuration copied." }).waitFor({ state: "attached" });
  await copy.waitFor({ timeout: 4000 });
});
