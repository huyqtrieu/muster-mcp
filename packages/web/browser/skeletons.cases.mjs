import assert from "node:assert/strict";
import { test } from "node:test";
import { holdApi, identityFixture, openConsole, reply } from "./harness.mjs";

// Layout-shaped skeletons (spec L4): every slow route shows the shape of its own layout, with its heading in place, no
// spinner and no bar too thin to read as a shape, and the content lands without moving what is already on screen.

const wide = { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" };
const createdAt = "2026-12-01T09:00:00.000Z";

/** The layout shift score so far: the browser keeps the entries since load, so a buffered observer reads them all. */
const layoutShift = (page) => page.evaluate(() => new Promise((resolve) => {
  let total = 0;
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) if (!entry.hadRecentInput) total += entry.value;
  });
  observer.observe({ type: "layout-shift", buffered: true });
  setTimeout(() => { observer.disconnect(); resolve(total); }, 200);
}));

/** What a skeleton screen must hold: the page heading, a busy region, shapes at least 24px wide and no spinner. */
const assertSkeleton = async (page, heading) => {
  // A page's own skeleton sits under its real heading; the one shown while the page's code loads draws the heading too.
  await page.locator("main h1").filter({ hasText: new RegExp("^" + heading + "$") }).waitFor();
  await page.locator('main [aria-busy="true"]').first().waitFor({ state: "attached" });
  const bars = await page.locator('main [data-slot="skeleton"]').evaluateAll((nodes) =>
    nodes.filter((node) => node.checkVisibility()).map((node) => Math.round(node.getBoundingClientRect().width)));
  assert.ok(bars.length > 0, heading + " shows skeleton shapes");
  assert.ok(bars.every((width) => width >= 24), heading + " has a bar narrower than 24px: " + bars.join(", "));
  assert.equal(await page.locator('[role="progressbar"], .loader, .search-spinner').count(), 0, heading + " shows no spinner");
};

const settle = (page) => page.waitForTimeout(300);

test("Members shows its table while the list loads, and the rows land in it", async (t) => {
  const held = holdApi(t, "/api/members", identityFixture({ persona: "admin", route(_req, res, url) {
    if (url.pathname !== "/api/members") return false;
    reply(res, 200, { members: [
      { email: "admin@example.test", role: "admin", disabled: false },
      { email: "member@example.test", role: "member", disabled: false },
      { email: "maintainer@example.test", role: "maintainer", disabled: true },
    ] });
    return true;
  } }));
  const page = await openConsole(t, held.fixture, { initialHash: "#/members", ...wide });
  await held.arrived;
  await assertSkeleton(page, "Members");
  await page.getByRole("status").getByText("Loading members…", { exact: true }).waitFor({ state: "attached" });
  const skeleton = page.locator('[data-skeleton="members"] tbody tr');
  assert.equal(await skeleton.count(), 3, "three skeleton rows");
  held.release();
  await page.getByRole("table", { name: "Workspace members" }).getByRole("rowheader", { name: "member@example.test" }).waitFor();
  await settle(page);
  const shift = await layoutShift(page);
  assert.ok(shift < 0.02, "Members layout shift is " + shift);
});

const settings = { kind: "settings", id: "settings", brief_chars: 6000, read_chars: 4000, pull_chars: 8000, compact_chars: 8000, inject_on_read: true, tasks: {} };
const agent = { kind: "agent", id: "demo-coder", instructions: "Make focused changes.", done: [], rules: [], kits: [], brief_cap: 6000, skip: false };
const project = { kind: "project", id: "shop", match: { remotes: [], roots: [] }, mode: "inject", ungated: [], stack_overrides: {}, log_paths: false };
const rule = (id, summary) => ({ kind: "rule", id, when: {}, level: "should", summary, body: "Follow it.", owner: "member@example.test", review_by: "2099-12-01" });
const approved = [settings, agent, project, ...[1, 2, 3, 4, 5, 6].map((n) => rule("api/rule-" + n, "Approved rule number " + n + "."))];

test("Preview a Brief shows its form and results panels while the approved standards load", async (t) => {
  const held = holdApi(t, "/api/standards/approved", identityFixture({ route(_req, res, url) {
    if (url.pathname !== "/api/standards/approved") return false;
    reply(res, 200, { items: approved.map((item) => ({ key: item.kind + ":" + item.id, version: 1, digest: "0a10b21c32d4", item })), next: null, catalog: "c1" });
    return true;
  } }));
  const page = await openConsole(t, held.fixture, { initialHash: "#/preview", ...wide });
  await held.arrived;
  await assertSkeleton(page, "Preview a Brief");
  await page.getByRole("status").getByText("Loading approved standards…", { exact: true }).waitFor({ state: "attached" });
  const form = page.locator('[data-skeleton="preview"] .preview-form');
  const results = page.locator('[data-skeleton="preview"] .preview-rules li');
  await form.waitFor();
  assert.equal(await results.count(), 6, "six rule rows");
  const formBox = await form.boundingBox();
  held.release();
  const assignment = page.getByRole("region", { name: "Assignment" });
  await assignment.waitFor();
  const landed = await assignment.boundingBox();
  assert.ok(Math.abs(landed.y - formBox.y) <= 1, "the form lands where its shape was: " + landed.y + " vs " + formBox.y);
  await page.getByText("Approved rule number 6.").waitFor();
  await settle(page);
  const shift = await layoutShift(page);
  assert.ok(shift < 0.02, "Preview layout shift is " + shift);
});

test("Submit drafts shows its list and submit bar while the drafts load", async (t) => {
  const drafts = [1, 2, 3].map((n) => ({ key: "rule:team/draft-" + n, kind: "rule", id: "team/draft-" + n, summary: "Draft rule " + n,
    draftVersion: 2, approvedVersion: n === 1 ? null : 1, draftAuthor: "member@example.test", inReview: false, etag: '"d' + n + '"' }));
  const held = holdApi(t, "/api/items", identityFixture({ route(_req, res, url) {
    if (url.pathname !== "/api/items") return false;
    reply(res, 200, { items: drafts, next: null });
    return true;
  } }));
  const page = await openConsole(t, held.fixture, { initialHash: "#/changes/new", ...wide });
  await held.arrived;
  await assertSkeleton(page, "Submit drafts");
  await page.getByRole("status").getByText("Loading your drafts…", { exact: true }).waitFor({ state: "attached" });
  const skeleton = page.locator('[data-skeleton="submit-drafts"]');
  assert.equal(await skeleton.locator(".submit-drafts-list ul > li").count(), 6, "six draft rows");
  await skeleton.locator(".submit-bar").waitFor();
  held.release();
  await page.getByRole("checkbox", { name: "Draft rule 3" }).waitFor();
  await settle(page);
  const shift = await layoutShift(page);
  assert.ok(shift < 0.02, "Submit drafts layout shift is " + shift);
});

test("Classification shows its Group and Labels table while the labels load", async (t) => {
  const labels = [{ facet: "stacks", value: "react" }, { facet: "stacks", value: "nestjs" }, { facet: "roles", value: "reviewer" },
    { facet: "tags", value: "logging" }, { facet: "tags", value: "security" }];
  const held = holdApi(t, "/api/classification/labels", identityFixture({ persona: "admin", classificationEnabled: true,
    route(_req, res, url) {
      if (url.pathname !== "/api/classification/labels") return false;
      reply(res, 200, { labels });
      return true;
    } }));
  const page = await openConsole(t, held.fixture, { initialHash: "#/classification", ...wide });
  await held.arrived;
  await assertSkeleton(page, "Classification");
  await page.getByRole("status").getByText("Loading labels…", { exact: true }).waitFor({ state: "attached" });
  const rows = page.locator('[data-skeleton="classification"] tbody tr');
  assert.equal(await rows.count(), 3, "one row per group");
  for (const row of await rows.all()) {
    const pills = await row.locator('[data-slot="skeleton"]').count();
    assert.ok(pills >= 2 && pills <= 4, "2 to 4 pills in a row, found " + pills);
  }
  held.release();
  await page.getByRole("table", { name: "Shared labels" }).getByText("logging").waitFor();
  await settle(page);
  const shift = await layoutShift(page);
  assert.ok(shift < 0.02, "Classification layout shift is " + shift);
});

const token = (id, name, recipientEmail = "member@example.test") => ({ id, name, recipientEmail, prefix: "std_mcp_" + id, createdAt, expiresAt: "2099-12-01T00:00:00Z" });

for (const persona of ["admin", "member"]) {
  test("Connect MCP shows " + persona + " token rows while the tokens load", async (t) => {
    const tokens = [token("one", "Laptop"), token("two", "Desktop")];
    const held = holdApi(t, "/api/mcp/tokens", identityFixture({ persona, mcpConnect: true, route(_req, res, url) {
      if (url.pathname === "/api/mcp/tokens") reply(res, 200, { tokens });
      else if (url.pathname === "/api/members") reply(res, 200, { members: [{ email: "member@example.test", role: "member", disabled: false }] });
      else return false;
      return true;
    } }));
    const page = await openConsole(t, held.fixture, { initialHash: "#/connect-mcp", ...wide });
    await held.arrived;
    await assertSkeleton(page, "Connect MCP");
    const what = persona === "admin" ? "Loading active tokens…" : "Loading assigned tokens…";
    await page.getByRole("status").getByText(what, { exact: true }).waitFor({ state: "attached" });
    const rows = page.locator('[data-skeleton="tokens"] .record');
    assert.equal(await rows.count(), 2, "two token rows");
    const action = persona === "admin" ? ".skeleton-control" : ".skeleton-badge";
    assert.equal(await rows.locator(action).count(), 2, "each row ends in its " + (persona === "admin" ? "button" : "badge"));
    held.release();
    await page.getByText("std_mcp_two", { exact: true }).waitFor();
    await settle(page);
    const shift = await layoutShift(page);
    assert.ok(shift < 0.02, "Connect MCP (" + persona + ") layout shift is " + shift);
  });
}

test("duplicating a workflow shows the name step while the source loads", async (t) => {
  const key = "workflow:release-train";
  const path = "/api/items/" + encodeURIComponent(key);
  const item = { kind: "workflow", id: "release-train", name: "Release train", steps: [{ id: "sign-off", label: "Sign off", type: "gate" }], edges: [] };
  const version = { version: 1, digest: "d", author: "member@example.test", createdAt, item };
  const held = holdApi(t, path, identityFixture({ route(_req, res, url) {
    if (url.pathname === path) reply(res, 200, { key, kind: "workflow", id: item.id, draft: { ...version, etag: "e" }, approved: version, review: null, versions: [] });
    else if (url.pathname.startsWith("/api/items/workflow")) reply(res, 404, { error: "not_found" });
    else return false;
    return true;
  } }));
  const page = await openConsole(t, held.fixture, { initialHash: "#/workflows/new?duplicate=" + encodeURIComponent(key), ...wide });
  await held.arrived;
  await assertSkeleton(page, "New workflow");
  await page.getByRole("status").getByText("Loading workflow to duplicate…", { exact: true }).waitFor({ state: "attached" });
  const step = page.locator('[data-skeleton="workflow-name"] .workflow-name-step');
  const before = await step.boundingBox();
  held.release();
  const name = page.getByRole("textbox", { name: /^Name/ });
  await name.waitFor();
  assert.equal(await name.inputValue(), "Release train (copy)");
  const after = await page.locator(".workflow-name-step").boundingBox();
  assert.ok(Math.abs(after.y - before.y) <= 1 && Math.abs(after.height - before.height) <= 24,
    "the name step lands in its shape: " + JSON.stringify({ before, after }));
});

// The lazy page fallback is the page's own skeleton, so a first visit shows one loading state.
const lazyRoutes = [
  ["#/connect-mcp", "features/mcp/ConnectMcp.tsx", "Connect MCP", "Set up your MCP client"],
  ["#/classification", "features/classification/ClassificationAdmin.tsx", "Classification", "Labels group standards"],
  ["#/preview", "features/preview/BriefPreview.tsx", "Preview a Brief", "Shows what std would select"],
  ["#/changes/new", "features/changes/SubmitDrafts.tsx", "Submit drafts", "Put several of your saved drafts"],
  ["#/library", "features/catalog/Standards.tsx", "Library", null],
];
for (const [hash, module, heading, landed] of lazyRoutes) {
  test("a first visit to " + hash + " shows the page's skeleton while its code loads", async (t) => {
    const page = await openConsole(t, identityFixture({ persona: "admin", mcpConnect: true, classificationEnabled: true, route(_req, res, url) {
      if (url.pathname === "/api/changes") return reply(res, 200, { changes: [] }), true;
      return false;
    } }), { initialHash: "#/dashboard", ...wide });
    await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
    const gate = Promise.withResolvers();
    t.after(() => gate.resolve());
    await page.route("**/" + module + "*", async (route) => { await gate.promise; await route.continue(); });
    await page.evaluate((next) => { window.location.hash = next; }, hash);
    await assertSkeleton(page, heading);
    await page.getByRole("status").getByText("Loading page…", { exact: true }).waitFor({ state: "attached" });
    assert.equal(await page.getByRole("heading", { level: 1, name: heading }).count(), 0, "the real heading arrives with the page");
    assert.equal(await page.locator('[data-skeleton="route"] :is(a, button, input, [tabindex])').count(), 0, "nothing to focus in the picture");
    gate.resolve();
    if (landed) await page.getByText(landed).first().waitFor();
    else await page.getByRole("search", { name: "Library filters" }).waitFor();
  });
}

test("the Stack row keeps its place while the labels load, and Add filter shows label rows", async (t) => {
  const labels = [{ facet: "stacks", value: "react" }, { facet: "stacks", value: "nestjs" }, { facet: "tags", value: "logging" }];
  const held = holdApi(t, "/api/classification/labels", identityFixture({ classificationEnabled: true, route(_req, res, url) {
    if (url.pathname !== "/api/classification/labels") return false;
    reply(res, 200, { labels });
    return true;
  } }));
  for (const width of [1280, 700]) {
    const page = await openConsole(t, held.fixture, { initialHash: "#/library", viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await held.arrived;
    const row = page.locator('[data-skeleton="stack-row"]');
    await row.waitFor();
    const kinds = page.getByRole("radiogroup", { name: "Kind" });
    await kinds.waitFor();
    const before = await kinds.boundingBox();
    if (width === 1280) {
      await page.getByRole("button", { name: "Add filter" }).click();
      const popup = page.locator(".filter-popup");
      await popup.locator('[aria-busy="true"]').waitFor();
      const status = await popup.getByRole("status").getByText("Loading labels…", { exact: true }).boundingBox();
      assert.ok(status.width <= 1, "the status is for assistive tech, not a line of text");
      assert.ok(await popup.locator('[data-slot="skeleton"]').count() >= 3, "label rows stand in for the checkboxes");
      await page.keyboard.press("Escape");
    }
    held.release();
    await page.getByRole("radiogroup", { name: "Stack" }).waitFor();
    assert.equal(await row.count(), 0);
    const after = await kinds.boundingBox();
    assert.equal(after.y, before.y, width + ": the kind row doesn't move when the Stack row arrives");
  }
});

test("a workflow row shows badge shapes while its details load, and Download configuration a form shape", async (t) => {
  const key = "workflow:release-train";
  const path = "/api/items/" + encodeURIComponent(key);
  const item = { kind: "workflow", id: "release-train", name: "Release train", steps: [{ id: "build", label: "Build", type: "agent", agent: { provider: "claude-code", model: "default" } }], edges: [] };
  const version = { version: 1, digest: "d", author: "member@example.test", createdAt, item };
  const held = holdApi(t, path, identityFixture({ route(_req, res, url) {
    if (url.pathname === "/api/items" && url.searchParams.get("kind") === "workflow") {
      reply(res, 200, { items: [{ key, kind: "workflow", id: item.id, summary: item.name, draftVersion: 1, approvedVersion: 1, draftAuthor: null, inReview: false, etag: "e" }], next: null });
    } else if (url.pathname === path) {
      reply(res, 200, { key, kind: "workflow", id: item.id, draft: { ...version, etag: "e" }, approved: version, review: null, versions: [] });
    } else return false;
    return true;
  } }));
  const page = await openConsole(t, held.fixture, { initialHash: "#/workflows", ...wide });
  await held.arrived;
  const row = page.getByRole("list", { name: "Workflows" }).getByRole("listitem");
  await row.waitFor();
  assert.equal(await row.locator(".workflow-providers .skeleton-badge").count(), 1, "a badge shape in the Providers cell");
  assert.equal(await row.getByText("…", { exact: true }).count(), 0, "no ellipsis placeholder");
  await row.getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: "Download configuration" }).click();
  const dialog = page.getByRole("dialog", { name: "Download configuration" });
  await dialog.locator('[aria-busy="true"]').waitFor({ state: "attached" });
  await dialog.getByRole("status").getByText("Loading workflow…", { exact: true }).waitFor({ state: "attached" });
  assert.equal(await dialog.locator('.loader, [role="progressbar"]').count(), 0);
  assert.ok(await dialog.locator('[data-slot="skeleton"]').count() >= 5, "the form's shape");
  held.release();
  await dialog.getByRole("textbox", { name: /^Assignment Role/ }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await row.locator(".workflow-providers").getByText("Claude Code").waitFor();
});

test("an editor's label fields keep their place while the labels load", async (t) => {
  const held = holdApi(t, "/api/classification/labels", identityFixture({ classificationEnabled: true, route(_req, res, url) {
    if (url.pathname !== "/api/classification/labels") return false;
    reply(res, 200, { labels: [{ facet: "tags", value: "testing" }] });
    return true;
  } }));
  const page = await openConsole(t, held.fixture, { initialHash: "#/library/new", ...wide });
  await page.getByRole("tab", { name: "Details", exact: true }).click();
  const busy = page.locator('.classification-controls[aria-busy="true"]');
  await busy.waitFor();
  await busy.getByRole("status").getByText("Loading labels…", { exact: true }).waitFor({ state: "attached" });
  const shapes = busy.locator('.skeleton-control');
  assert.equal(await shapes.count(), 3, "one field per label group");
  const last = await shapes.last().boundingBox();
  held.release();
  const tags = page.getByRole("combobox", { name: "Tags", exact: true });
  await tags.waitFor();
  const landed = await tags.boundingBox();
  assert.ok(Math.abs(landed.y - last.y) <= 1 && Math.abs(landed.x - last.x) <= 1, "Tags lands where its shape was");
});
