import assert from "node:assert/strict";
import { test } from "node:test";
import { reply, body, openConsole, identityFixture, toasts } from "./harness.mjs";
import { ruleKey, ruleUrl, ruleItem, ruleDetail } from "./fixtures.mjs";

// L3: the Library browses by Tech stack label, and a Rule's Stacks offer their matching label.
// Both backends store labels normalized (lower case), as the classification schema writes them.
const stackLabels = [
  { facet: "stacks", value: "typescript" }, { facet: "tags", value: "testing" }, { facet: "stacks", value: "react" },
  { facet: "stacks", value: "nestjs" }, { facet: "stacks", value: "python" },
];
const summary = (key, stacks) => {
  const [kind, id] = key.split(/:(.*)/su);
  return { key, kind, id, summary: `Summary of ${id}`, draftVersion: 1, approvedVersion: 1, etag: `"${id}"`, inReview: false,
    classification: { stacks } };
};
// In key order, as both backends list them: one Command, eleven Rules, one Skill and one Workflow for React.
const stackRows = [
  summary("command:react-review", ["react"]),
  ...Array.from({ length: 11 }, (_, index) => summary(`rule:react/r${String(index + 1).padStart(2, "0")}`, ["react"])),
  summary("rule:ts/strict", ["typescript"]),
  summary("skill:react-hooks", ["react"]),
  summary("workflow:react-ship", ["react"]),
];
/** The item list answers like the servers for kind and stacks; the search text is only recorded. */
const stackRoute = (seen, { labels = stackLabels } = {}) => (_req, res, url) => {
  if (url.pathname === "/api/classification/labels") return reply(res, 200, { labels }), true;
  if (url.pathname !== "/api/items") return false;
  seen.push(url.search);
  const kind = url.searchParams.get("kind");
  const stacks = url.searchParams.getAll("stacks");
  reply(res, 200, { items: stackRows.filter((row) => (!kind || row.kind === kind)
    && (!stacks.length || stacks.some((stack) => row.classification.stacks.includes(stack)))), next: null });
  return true;
};
const records = (catalog) => catalog.locator(".catalog-records").getByRole("listitem");
const groupHeadings = (catalog) => catalog.getByRole("heading").filter({ hasText: / · \d+$/u });

test("the Library's Stack row filters by one Tech stack and groups the results by kind", async (t) => {
  const seen = [];
  const page = await openConsole(t, identityFixture({ classificationEnabled: true, route: stackRoute(seen) }),
    { initialHash: "#/library?q=react&status=approved", viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const catalog = page.getByRole("region", { name: "Library catalog" });
  const stack = catalog.getByRole("radiogroup", { name: "Stack", exact: true });
  await stack.getByRole("radio", { name: "React", exact: true }).waitFor();
  assert.deepEqual(await stack.getByRole("radio").allTextContents(), ["All stacks", "TypeScript", "React", "NestJS", "Python"],
    "one segment per Tech stack label, in label order, by its display name");
  assert.equal(await stack.getByRole("radio", { name: "All stacks", exact: true }).isChecked(), true);
  assert.equal(await stack.locator(".stack-icon").count(), 4, "each label shows its stack icon");
  await catalog.getByRole("list", { name: "Library items", exact: true }).waitFor();
  assert.equal(await groupHeadings(catalog).count(), 0, "no group headings without a stack");

  // Two toolbar rows at 1280: search, Add filter, Stack and the count; then kind and status.
  const toolbar = catalog.getByRole("search", { name: "Library filters" });
  const [search, stackBox, kinds, bar] = await Promise.all([
    catalog.getByRole("searchbox", { name: "Search library" }).boundingBox(), stack.boundingBox(),
    catalog.getByRole("radiogroup", { name: "Kind", exact: true }).boundingBox(), toolbar.boundingBox()]);
  assert.ok(Math.abs(search.y + search.height / 2 - (stackBox.y + stackBox.height / 2)) <= 2, "Stack shares the search row at 1280");
  assert.ok(kinds.y >= stackBox.y + stackBox.height, "kind and status sit on the second row");
  const filterRow = await toolbar.locator(".catalog-filter-row").boundingBox();
  assert.ok(filterRow.y <= kinds.y && bar.y + bar.height <= filterRow.y + filterRow.height + 1, "the toolbar ends with its second row");

  await stack.getByRole("radio", { name: "React", exact: true }).click();
  await page.waitForURL(/#\/library\?q=react&stacks=react&status=approved$/u);
  await catalog.getByRole("heading", { name: "Rules · 11", exact: true }).waitFor();
  assert.ok(seen.includes("?q=react&stacks=react"), "the list asks for the stack and keeps the search");
  assert.equal(await stack.getByRole("radio", { name: "React", exact: true }).isChecked(), true);
  assert.equal(await catalog.getByRole("list", { name: "Applied filters" }).count(), 0, "the Stack row's choice isn't also an applied chip");
  assert.deepEqual(await groupHeadings(catalog).allTextContents(), ["Rules · 11"]);
  assert.equal(await records(catalog).count(), 10, "pages count rows across groups");

  // Page 2 continues the Rules, so it repeats their heading; the groups go Rules, Skills, Templates, Commands, then the rest.
  await page.getByRole("navigation", { name: "Pagination", exact: true }).getByRole("link", { name: "Page 2", exact: true }).click();
  await page.waitForURL(/#\/library\?q=react&stacks=react&status=approved&page=2$/u);
  await catalog.getByRole("heading", { name: "Skills · 1", exact: true }).waitFor();
  assert.deepEqual(await groupHeadings(catalog).allTextContents(), ["Rules · 11", "Skills · 1", "Commands · 1", "Workflows · 1"]);
  assert.equal(await records(catalog).count(), 4);
  assert.equal(await catalog.getByRole("list", { name: "Rules · 11", exact: true }).getByRole("listitem").count(), 1);

  // A kind keeps the stack, and lists one kind without group headings.
  await catalog.getByRole("radiogroup", { name: "Kind", exact: true }).getByRole("radio", { name: "Rules", exact: true }).click();
  await page.waitForURL(/#\/library\?kind=rule&q=react&stacks=react&status=approved$/u);
  await catalog.getByRole("list", { name: "Library items", exact: true }).waitFor();
  assert.equal(await groupHeadings(catalog).count(), 0);
  assert.equal(await stack.getByRole("radio", { name: "React", exact: true }).isChecked(), true);

  await stack.getByRole("radio", { name: "All stacks", exact: true }).click();
  await page.waitForURL(/#\/library\?kind=rule&q=react&status=approved$/u);

  for (const width of [1280, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px reflow`);
  }
  const [narrowSearch, narrowStack] = await Promise.all([
    catalog.getByRole("searchbox", { name: "Search library" }).boundingBox(), stack.boundingBox()]);
  assert.ok(narrowStack.y >= narrowSearch.y + narrowSearch.height, "the Stack row wraps below the search on narrow screens");
});

test("stacks chosen in Add filter keep their applied chips, by display name, and no segment is chosen", async (t) => {
  const page = await openConsole(t, identityFixture({ classificationEnabled: true, route: stackRoute([]) }),
    { initialHash: "#/library?stacks=nestjs&stacks=react", reducedMotion: "reduce" });
  const catalog = page.getByRole("region", { name: "Library catalog" });
  const stack = catalog.getByRole("radiogroup", { name: "Stack", exact: true });
  await stack.getByRole("radio", { name: "React", exact: true }).waitFor();
  const applied = catalog.getByRole("list", { name: "Applied filters" });
  assert.deepEqual(await applied.getByRole("button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label"))),
    ["Remove Tech stack: NestJS", "Remove Tech stack: React"]);
  assert.equal(await stack.getByRole("radio", { checked: true }).count(), 0);
  await applied.getByRole("button", { name: "Remove Tech stack: NestJS", exact: true }).click();
  await page.waitForURL(/#\/library\?stacks=react$/u);
  await stack.getByRole("radio", { name: "React", exact: true, checked: true }).waitFor();
  await applied.waitFor({ state: "detached" });
});

test("the Stack row is absent without Classification or Tech stack labels", async (t) => {
  for (const [options, labels] of [[{ classificationEnabled: false }, stackLabels],
    [{ classificationEnabled: true }, [{ facet: "tags", value: "testing" }]]]) {
    const seen = [];
    const page = await openConsole(t, identityFixture({ ...options, route: stackRoute(seen, { labels }) }),
      { initialHash: "#/library?stacks=react" });
    const catalog = page.getByRole("region", { name: "Library catalog" });
    await catalog.getByRole("link", { name: /^Summary of react\/r01 / }).waitFor();
    assert.equal(await catalog.getByRole("radiogroup", { name: "Stack", exact: true }).count(), 0);
    await catalog.getByRole("radiogroup", { name: "Kind", exact: true }).waitFor();
    if (!options.classificationEnabled) assert.equal(await groupHeadings(catalog).count(), 0, "nothing else changes");
  }
});

test("a Rule whose Stacks match a Tech stack label offers to add the label", async (t) => {
  const item = { ...ruleItem, when: { stacks: ["React", "go"] } };
  let saved;
  const page = await openConsole(t, identityFixture({
    classificationEnabled: true,
    async route(req, res, url) {
      if (url.pathname === "/api/classification/labels") return reply(res, 200, { labels: stackLabels }), true;
      if (url.pathname === ruleUrl) return reply(res, 200, ruleDetail(1, item, null)), true;
      if (url.pathname === `${ruleUrl}/draft` && req.method === "PUT") {
        saved = await body(req);
        reply(res, 200, { key: ruleKey, draft: ruleDetail(2, saved).draft, warnings: [] });
        return true;
      }
      return false;
    },
  }), { initialHash: `#/library/items/${encodeURIComponent(ruleKey)}` });
  await page.getByRole("tab", { name: "Scope", exact: true }).click();
  const hint = page.getByRole("region", { name: "Rule scope" }).getByText("Add the Tech stack label react to list this Rule under react in the Library.", { exact: true });
  await hint.waitFor();
  await page.getByRole("button", { name: "Add label", exact: true }).click();
  await hint.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await toasts(page).getByText("Draft v2 saved", { exact: true }).waitFor();
  assert.deepEqual(saved.classification, { stacks: ["react"] }, "the label goes on the Details tab's classification");
  assert.deepEqual(saved.when, { stacks: ["React", "go"] }, "the Stacks that decide selection stay as they were");
});
