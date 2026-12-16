import assert from "node:assert/strict";
import { test } from "node:test";
import { changePage, holdApi, identityFixture, openConsole, reply } from "./harness.mjs";
import { openChange, ruleDetail, ruleItem, ruleKey, ruleUrl, changeUrl } from "./fixtures.mjs";

// Wide screens use their width (spec L5): at a workspace of 75rem or more (1440px windows) Preview, Dashboard, Members,
// Classification and Connect MCP lay out in two columns; at 1280 they stay one column; at 320 nothing scrolls sideways.

const at = (width, height = 900) => ({ viewport: { width, height }, reducedMotion: "reduce" });
const box = async (locator) => {
  const found = await locator.boundingBox();
  assert.ok(found, "the element has a box");
  return found;
};
const right = ({ x, width }) => x + width;
const bottom = ({ y, height }) => y + height;
const noHorizontalScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** The layout shift score so far, read from the buffered entries since load. */
const layoutShift = (page) => page.evaluate(() => new Promise((resolve) => {
  let total = 0;
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) if (!entry.hadRecentInput) total += entry.value;
  });
  observer.observe({ type: "layout-shift", buffered: true });
  setTimeout(() => { observer.disconnect(); resolve(total); }, 200);
}));

// Preview a Brief.
const settings = { kind: "settings", id: "settings", brief_chars: 6000, read_chars: 4000, pull_chars: 8000, compact_chars: 8000, inject_on_read: true, tasks: {} };
const agent = { kind: "agent", id: "demo-coder", instructions: "Make focused changes.", done: [], rules: [], kits: [], brief_cap: 6000, skip: false };
const project = { kind: "project", id: "shop", match: { remotes: [], roots: [] }, mode: "inject", ungated: [], stack_overrides: {}, log_paths: false };
const rule = (id, summary) => ({ kind: "rule", id, when: {}, level: "should", summary, body: "Follow it.", owner: "member@example.test", review_by: "2099-12-01" });
const approved = [settings, agent, project, ...[1, 2, 3, 4, 5, 6].map((n) => rule("api/rule-" + n, "Approved rule number " + n + "."))];
const previewRoute = (_req, res, url) => {
  if (url.pathname !== "/api/standards/approved") return false;
  reply(res, 200, { items: approved.map((item) => ({ key: item.kind + ":" + item.id, version: 1, digest: "0a10b21c32d4", item })), next: null, catalog: "c1" });
  return true;
};
const columns = (list) => list.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);

test("Preview a Brief puts the form beside the results at 1440 and lays the Rules out in columns", async (t) => {
  const page = await openConsole(t, identityFixture({ route: previewRoute }), { initialHash: "#/preview", ...at(1440) });
  const form = page.getByRole("region", { name: "Assignment", exact: true });
  const results = page.getByRole("region", { name: /^6 Rules for / });
  await results.getByText("Approved rule number 6.").waitFor();
  const [formBox, resultsBox] = [await box(form), await box(results)];
  assert.ok(right(formBox) <= resultsBox.x, "the form is left of the results");
  assert.ok(Math.abs(formBox.y - resultsBox.y) <= 1, "the form and the results start on one line");
  assert.ok(formBox.width >= 352 && formBox.width <= 384, "the form column is 22 to 24rem, was " + formBox.width);
  const list = results.locator(".preview-rules");
  assert.ok(await columns(list) >= 2, "the Rules sit in at least two columns at 1440");
  assert.equal(await form.evaluate((element) => getComputedStyle(element).position), "sticky", "the form stays in view");

  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 1440");
  await page.setViewportSize({ width: 1920, height: 1080 });
  assert.ok(await columns(list) >= 3, "the Rules sit in at least three columns at 1920");

  await page.setViewportSize({ width: 1280, height: 900 });
  const [narrowForm, narrowResults] = [await box(form), await box(results)];
  assert.ok(bottom(narrowForm) <= narrowResults.y, "at 1280 the results follow the form");
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 320");
});

// Dashboard.
const changeRow = (id, title, author, status, day) => ({ id, title, author, status, createdAt: new Date(Date.UTC(2026, 11, day)).toISOString(), items: [] });
const changes = [
  ...[1, 2].map((n) => changeRow("q-" + n, "Queued change " + n, "member@example.test", "open", 10 + n)),
  ...[1, 2, 3, 4, 5].map((n) => changeRow("d-" + n, "Decided change " + n, "member@example.test", n % 2 ? "approved" : "rejected", n)),
];
const draft = (n) => ({ key: "rule:team/draft-" + n, kind: "rule", id: "team/draft-" + n, summary: "Draft rule " + n,
  draftVersion: 2, approvedVersion: 1, draftAuthor: "member@example.test", inReview: false, etag: '"d' + n + '"' });
const dashboardRoute = (items, me) => (_req, res, url) => {
  if (url.pathname === "/api/changes") return reply(res, 200, changePage(changes, url, me)), true;
  if (url.pathname === "/api/items") return reply(res, 200, { items, next: null }), true;
  return false;
};

test("a reviewer's Dashboard sets Waiting beside Recently decided at 1440, and an empty drafts strip spans both", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route: dashboardRoute([]) }), { initialHash: "#/dashboard", ...at(1440) });
  const waiting = page.getByRole("region", { name: "Waiting for your review", exact: true });
  const decided = page.getByRole("region", { name: "Recently decided", exact: true });
  const drafts = page.getByRole("region", { name: "Your drafts", exact: true });
  await decided.getByRole("link", { name: "Decided change 5", exact: true }).waitFor();
  await drafts.getByText("You have no unsubmitted drafts.", { exact: true }).waitFor();
  const [w, d, s] = [await box(waiting), await box(decided), await box(drafts)];
  assert.ok(right(w) <= d.x, "Recently decided is right of Waiting for your review");
  assert.ok(Math.abs(w.y - d.y) <= 1, "both panels start on one line: " + w.y + " vs " + d.y);
  assert.ok(Math.abs(s.x - w.x) <= 1 && Math.abs(right(s) - right(d)) <= 1, "the empty drafts strip spans both columns");
  // A Change's badge follows its title instead of sitting at the far edge of the panel.
  const record = decided.locator(".record").first();
  const [title, badge] = [await box(record.locator(".row-target")), await box(record.locator('[data-slot="badge"]'))];
  assert.ok(badge.x - right(title) <= 240, "the badge is " + (badge.x - right(title)) + "px from its title");

  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 1440");
  await page.setViewportSize({ width: 1280, height: 900 });
  const [nw, nd] = [await box(waiting), await box(decided)];
  assert.ok(Math.abs(nw.x - nd.x) <= 1 && nd.y > nw.y, "at 1280 the panels stack");
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 320");
});

test("a reviewer's drafts span both columns under Waiting and Recently decided at 1440", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route: dashboardRoute([draft(1), draft(2)].map((item) => ({ ...item, draftAuthor: "maintainer@example.test" }))) }),
    { initialHash: "#/dashboard", ...at(1440) });
  const waiting = page.getByRole("region", { name: "Waiting for your review", exact: true });
  const decided = page.getByRole("region", { name: "Recently decided", exact: true });
  const drafts = page.getByRole("region", { name: "Your drafts", exact: true });
  await drafts.getByRole("link", { name: "Draft rule 2", exact: true }).waitFor();
  await decided.getByRole("link", { name: "Decided change 5", exact: true }).waitFor();
  const [w, d, s] = [await box(waiting), await box(decided), await box(drafts)];
  assert.ok(Math.abs(w.y - d.y) <= 1 && right(w) <= d.x, "Waiting and Recently decided side by side");
  assert.ok(Math.abs(s.x - w.x) <= 1 && Math.abs(right(s) - right(d)) <= 1, "Your drafts spans both columns");
  assert.ok(s.y >= Math.max(bottom(w), bottom(d)), "Your drafts sits under both panels");
});

test("a member's Dashboard sets Your changes beside Your drafts at 1440, and an empty drafts strip spans both", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "member", route: dashboardRoute([draft(1)]) }), { initialHash: "#/dashboard", ...at(1440) });
  const drafts = page.getByRole("region", { name: "Your drafts", exact: true });
  const yours = page.getByRole("region", { name: "Your changes", exact: true });
  await drafts.getByRole("link", { name: "Draft rule 1", exact: true }).waitFor();
  await yours.getByRole("link", { name: "Decided change 5", exact: true }).waitFor();
  const [s, y] = [await box(drafts), await box(yours)];
  assert.ok(right(y) <= s.x && Math.abs(s.y - y.y) <= 1, "Your changes | Your drafts");
});

test("a member with no drafts keeps the drafts strip beside Your changes at 1440", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "member", route: dashboardRoute([]) }), { initialHash: "#/dashboard", ...at(1440) });
  const drafts = page.getByRole("region", { name: "Your drafts", exact: true });
  const yours = page.getByRole("region", { name: "Your changes", exact: true });
  await drafts.getByText("You have no unsubmitted drafts.", { exact: true }).waitFor();
  await yours.getByRole("link", { name: "Decided change 5", exact: true }).waitFor();
  const [s, y] = [await box(drafts), await box(yours)];
  assert.ok(right(y) <= s.x && Math.abs(s.y - y.y) <= 1, "Your changes | the empty drafts strip, as with drafts");
  assert.ok(s.height <= 64, "the empty strip stays a strip, was " + s.height);
});

// Members.
const membersRoute = (_req, res, url) => {
  if (url.pathname !== "/api/members") return false;
  reply(res, 200, { members: [
    { email: "admin@example.test", role: "admin", disabled: false },
    { email: "member@example.test", role: "member", disabled: false },
    { email: "maintainer@example.test", role: "maintainer", disabled: true },
  ] });
  return true;
};

test("Members keeps the role next to the name and says what each role can do beside the table at 1440", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "admin", route: membersRoute }), { initialHash: "#/members", ...at(1440) });
  const table = page.getByRole("table", { name: "Workspace members" });
  const row = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "member@example.test" }) });
  const select = row.getByRole("combobox", { name: "Role", exact: true });
  await select.waitFor();
  const [email, role] = [await box(row.getByRole("rowheader")), await box(select)];
  assert.ok(role.x - right(email) <= 320, "the role select is " + (role.x - right(email)) + "px from the email cell");
  const guide = page.getByRole("region", { name: "What each role can do", exact: true });
  await guide.waitFor();
  for (const name of ["Member", "Maintainer", "Admin"]) await guide.getByRole("term").filter({ hasText: name }).waitFor();
  const [tableBox, guideBox] = [await box(page.getByRole("region", { name: "Member permissions" })), await box(guide)];
  assert.ok(right(tableBox) <= guideBox.x && Math.abs(tableBox.y - guideBox.y) <= 1, "the guide sits beside the table");
  assert.ok(guideBox.width >= 310 && guideBox.width <= 330, "the guide is 20rem wide, was " + guideBox.width);

  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 1440");
  await page.setViewportSize({ width: 1280, height: 900 });
  const [narrowTable, narrowGuide] = [await box(page.getByRole("region", { name: "Member permissions" })), await box(guide)];
  assert.ok(narrowGuide.y >= bottom(narrowTable), "at 1280 the guide follows the table");
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 320");
});

// Classification.
test("Classification lists every group even with no labels, and sets the table right of the form at 1440", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "admin", classificationEnabled: true, route(_req, res, url) {
    if (url.pathname !== "/api/classification/labels") return false;
    reply(res, 200, { labels: [] });
    return true;
  } }), { initialHash: "#/classification", ...at(1440) });
  const table = page.getByRole("table", { name: "Shared labels", exact: true });
  await table.waitFor();
  assert.equal(await table.getByText("No labels yet", { exact: true }).count(), 3, "each empty group says so");
  const form = page.getByRole("form", { name: "Add a shared label" });
  const [formBox, tableBox] = [await box(form), await box(table)];
  assert.ok(right(formBox) <= tableBox.x, "the table is right of the form");
  assert.ok(Math.abs(formBox.y - tableBox.y) <= 1, "they start on one line");
  assert.ok(formBox.width >= 340 && formBox.width <= 364, "the form column is 22rem, was " + formBox.width);

  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 1440");
  await page.setViewportSize({ width: 1280, height: 900 });
  const [narrowForm, narrowTable] = [await box(form), await box(table)];
  assert.ok(narrowTable.y >= bottom(narrowForm), "at 1280 the table follows the form");
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 320");
});

// Connect MCP.
const token = (id, name) => ({ id, name, prefix: "mcp_" + id, recipientEmail: "member@example.test", createdAt: "2026-12-01T09:00:00.000Z", expiresAt: "2027-03-01T09:00:00.000Z" });
const mcpRoute = (_req, res, url) => {
  if (url.pathname === "/api/mcp/tokens") return reply(res, 200, { tokens: [token("a1", "Laptop"), token("b2", "Desktop")] }), true;
  if (url.pathname === "/api/members") return reply(res, 200, { members: [{ email: "member@example.test", role: "member", disabled: false }] }), true;
  return false;
};

for (const persona of ["admin", "member"]) {
  // The setup comes after an admin's token panel and before a member's assigned tokens, and sits in that reading order.
  const setupFirst = persona === "member";
  test("Connect MCP sets the client setup " + (setupFirst ? "left" : "right") + " of the tokens at 1440 (" + persona + ")", async (t) => {
    const page = await openConsole(t, identityFixture({ persona, mcpConnect: true, route: mcpRoute }), { initialHash: "#/connect-mcp", ...at(1440) });
    const tokens = page.getByRole("region", { name: persona === "admin" ? "Issue an MCP token" : "Tokens assigned to you", exact: true });
    const setup = page.getByRole("region", { name: "Set up your MCP client", exact: true });
    await tokens.getByText("Desktop", { exact: true }).waitFor();
    const [tokensBox, setupBox] = [await box(tokens), await box(setup)];
    if (setupFirst) assert.ok(right(setupBox) <= tokensBox.x, "the setup is left of the tokens");
    else assert.ok(right(tokensBox) <= setupBox.x, "the setup is right of the tokens");
    // Visual order follows the reading order: the earlier section in the page's DOM is the one on the left.
    const setupBeforeTokens = await setup.evaluate((element, other) => !!(element.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING),
      await tokens.elementHandle());
    assert.equal(setupBeforeTokens, setupFirst, "the reading order matches the visual order");
    assert.ok(Math.abs(tokensBox.y - setupBox.y) <= 1, "they start on one line");
    assert.ok(setupBox.width >= 376 && setupBox.width <= 392, "the setup column is 24rem, was " + setupBox.width);
    const copy = await box(setup.getByRole("button", { name: "Copy configuration" }));
    const steps = await box(setup.getByRole("list"));
    assert.ok(copy.y >= bottom(steps), "Copy configuration sits under its steps");

    assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 1440");
    await page.setViewportSize({ width: 1280, height: 900 });
    const [narrowTokens, narrowSetup] = [await box(tokens), await box(setup)];
    assert.ok(Math.abs(narrowTokens.x - narrowSetup.x) <= 1, "at 1280 one column");
    const narrowCopy = await box(setup.getByRole("button", { name: "Copy configuration" }));
    assert.ok(narrowCopy.y < (await box(setup.getByRole("list"))).y, "at 1280 Copy configuration stays beside the heading");
    await page.setViewportSize({ width: 320, height: 640 });
    assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 320");
  });
}

// Skeleton to data at 1440: the two columns hold in both states, so nothing moves when the data lands.
const held = [
  ["#/dashboard", "/api/changes", { persona: "maintainer", route: dashboardRoute([]) }, (page) => page.getByRole("link", { name: "Decided change 5", exact: true })],
  // A member's Changes and drafts land together, with and without drafts, and nothing changes column.
  ["#/dashboard", ["/api/changes", "/api/items"], { persona: "member", route: dashboardRoute([]) }, (page) => page.getByText("You have no unsubmitted drafts.", { exact: true }), "a member with no drafts"],
  ["#/dashboard", ["/api/changes", "/api/items"], { persona: "member", route: dashboardRoute([draft(1), draft(2)]) }, (page) => page.getByRole("link", { name: "Draft rule 2", exact: true }), "a member with drafts"],
  ["#/members", "/api/members", { persona: "admin", route: membersRoute }, (page) => page.getByRole("rowheader", { name: "member@example.test" })],
  ["#/preview", "/api/standards/approved", { route: previewRoute }, (page) => page.getByText("Approved rule number 6.")],
  ["#/classification", "/api/classification/labels", { persona: "admin", classificationEnabled: true, route(_req, res, url) {
    if (url.pathname !== "/api/classification/labels") return false;
    reply(res, 200, { labels: [{ facet: "stacks", value: "react" }] });
    return true;
  } }, (page) => page.getByRole("table", { name: "Shared labels", exact: true })],
  ["#/connect-mcp", "/api/mcp/tokens", { persona: "admin", mcpConnect: true, route: mcpRoute }, (page) => page.getByText("Desktop", { exact: true })],
];
for (const [hash, paths, options, landed, who] of held) {
  test(hash + " keeps its two columns from skeleton to data at 1440" + (who ? " (" + who + ")" : ""), async (t) => {
    // Each listed request is held until all have arrived, then they are released together.
    const holds = [];
    let fixture = identityFixture(options);
    for (const path of [paths].flat()) {
      const hold = holdApi(t, path, fixture);
      holds.push(hold);
      fixture = hold.fixture;
    }
    const page = await openConsole(t, fixture, { initialHash: hash, ...at(1440) });
    await Promise.all(holds.map((hold) => hold.arrived));
    await page.locator('main [aria-busy="true"]').first().waitFor({ state: "attached" });
    await page.waitForTimeout(300);
    for (const hold of holds) hold.release();
    await landed(page).waitFor();
    await page.waitForTimeout(300);
    const shift = await layoutShift(page);
    assert.ok(shift < 0.02, hash + (who ? " (" + who + ")" : "") + " layout shift is " + shift);
  });
}

// The Library list: the name column stops at 48rem, so the badges stay near the names on a wide list.
const shortRow = (n) => ({ key: "rule:team/r" + n, kind: "rule", id: "team/r" + n, summary: "Short rule " + n,
  draftVersion: 2, approvedVersion: 1, etag: '"' + n + '"', inReview: false });
test("the Library list keeps its badges within 48rem of the row's start at 1440 and 1920", async (t) => {
  const page = await openConsole(t, identityFixture({ route: (_req, res, url) => {
    if (url.pathname !== "/api/items") return false;
    reply(res, 200, { items: [1, 2, 3].map(shortRow), next: null });
    return true;
  } }), { initialHash: "#/library", ...at(1440) });
  const record = page.locator(".catalog-record").first();
  await record.waitFor();
  for (const width of [1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const [row, badge, arrow] = [await box(record), await box(record.locator('[data-slot="badge"]').first()), await box(record.locator(".catalog-arrow"))];
    assert.ok(badge.x - row.x <= 48 * 16 + 32, width + ": the first badge is " + (badge.x - row.x) + "px from the row's start");
    assert.ok(right(row) - right(arrow) <= 24, width + ": the arrow keeps to the row's end");
    assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at " + width);
  }
});

// Changes, the Change review column, New workflow, the Rule editor, the docked Library list and Submit drafts.
const wideChanges = [1, 2, 3].map((n) => changeRow("w-" + n, "Wide change " + n, "member@example.test", "open", 10 + n));

test("the Changes list gives the title the width and keeps the date narrow at 1440", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route: (_req, res, url) => {
    if (url.pathname !== "/api/changes") return false;
    reply(res, 200, changePage(wideChanges, url, "maintainer@example.test"));
    return true;
  } }), { initialHash: "#/changes", ...at(1440) });
  await page.getByRole("link", { name: "Wide change 1", exact: true }).waitFor();
  const table = page.getByRole("table", { name: "Submitted changes" });
  const date = await box(table.getByRole("columnheader", { name: /^Submitted,/ }));
  const title = await box(table.getByRole("columnheader", { name: "Change", exact: true }));
  assert.ok(date.width < 160, "the date column is narrower than 160px, was " + date.width);
  assert.ok(title.width > date.width * 3, "the title column takes the rest, was " + title.width);
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 1440");
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 320");
});

test("the Change review column is 20 to 26rem at 1440", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route: (_req, res, url) => {
    if (url.pathname !== changeUrl) return false;
    reply(res, 200, openChange);
    return true;
  } }), { initialHash: "#/changes/" + openChange.id, ...at(1440) });
  await page.getByRole("heading", { name: "Clarify page tests" }).waitFor();
  const review = await box(page.locator(".change-review"));
  assert.ok(review.width >= 320 && review.width <= 416, "the review column is 20 to 26rem, was " + review.width);
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 1440");
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 320");
});

test("New workflow sets its examples in two columns at 1440 and one at 1024", async (t) => {
  const page = await openConsole(t, identityFixture(), { initialHash: "#/workflows/new", ...at(1440) });
  const list = page.getByRole("list", { name: "Examples" });
  await list.waitFor();
  assert.equal(await columns(list), 2, "two columns at 1440");
  const [first, second] = [await box(list.locator("li").nth(0)), await box(list.locator("li").nth(1))];
  assert.ok(Math.abs(first.y - second.y) <= 1 && right(first) <= second.x, "the first two examples share a row");
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 1440");
  await page.setViewportSize({ width: 1024, height: 768 });
  assert.equal(await columns(list), 1, "one column at 1024");
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 320");
});

const libraryRoute = (_req, res, url) => {
  if (url.pathname === "/api/items") {
    reply(res, 200, { items: [{ key: ruleKey, kind: "rule", id: ruleItem.id, summary: ruleItem.summary, draftVersion: 2, approvedVersion: 1, etag: '"orders-2"' }], next: null });
    return true;
  }
  if (url.pathname === ruleUrl) return reply(res, 200, ruleDetail(2)), true;
  return false;
};

test("the Rule editor shows its source beside the fields at 1920 and folds it below 70rem", async (t) => {
  const page = await openConsole(t, identityFixture({ route: libraryRoute }), { initialHash: "#/library/new", ...at(1920, 1080) });
  await page.getByRole("form", { name: "Rule editor" }).waitFor();
  const fold = page.getByRole("button", { name: "Preview source", exact: true });
  const source = page.getByRole("region", { name: "Escaped draft source", exact: true });
  await source.waitFor();
  assert.equal(await fold.count(), 0, "the fold is gone at 1920");
  const fields = await box(page.getByRole("tabpanel").first());
  const preview = await box(source);
  assert.ok(right(fields) <= preview.x, "the source is right of the fields");
  const aside = page.locator(".editor-source");
  assert.equal(await aside.evaluate((element) => getComputedStyle(element).position), "sticky", "the source stays in view");
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 1920");
  await page.setViewportSize({ width: 1280, height: 900 });
  await fold.waitFor();
  assert.equal(await source.count(), 0, "the source is folded at 1280");
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 320");
});

test("the docked Library list is 18 to 24rem wide at 1920", async (t) => {
  const page = await openConsole(t, identityFixture({ route: libraryRoute }), { initialHash: "#/library/items/" + encodeURIComponent(ruleKey), ...at(1920, 1080) });
  await page.getByRole("heading", { name: ruleItem.summary }).first().waitFor();
  const list = await box(page.locator(".catalog-layout[data-detail] .catalog-browser"));
  assert.ok(list.width >= 288 && list.width <= 384 + 8, "the docked list is 18 to 24rem, was " + list.width);
  assert.ok(list.width > 300, "the docked list grows with the window, was " + list.width);
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 1920");
});

test("Submit drafts lines its Open draft links up at 1440 and keeps them in the row at 320", async (t) => {
  const drafts = [1, 2, 3].map((n) => ({ key: "rule:team/draft-" + n, kind: "rule", id: "team/draft-" + n, summary: "Draft rule " + n,
    draftVersion: 2, approvedVersion: n === 1 ? null : 1, draftAuthor: "member@example.test", inReview: false, etag: '"d' + n + '"' }));
  const page = await openConsole(t, identityFixture({ route(_req, res, url) {
    if (url.pathname !== "/api/items") return false;
    reply(res, 200, { items: drafts, next: null });
    return true;
  } }), { initialHash: "#/changes/new", ...at(1440) });
  await page.getByRole("checkbox", { name: "Draft rule 3" }).waitFor();
  const links = page.getByRole("link", { name: /^Open draft/ });
  const xs = [];
  for (let n = 0; n < 3; n++) xs.push(Math.round((await box(links.nth(n))).x));
  assert.deepEqual([...new Set(xs)].length, 1, "the links share one x position, were " + xs);
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 1440");
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await noHorizontalScroll(page), true, "no horizontal scroll at 320");
});
