import assert from "node:assert/strict";
import { test } from "node:test";
import { contrastAgainstSurface } from "./contrast.mjs";
import { reply, body, openConsole, identityFixture, chooseOption, toasts } from "./harness.mjs";
import { ruleKey, ruleUrl, ruleItem, version, ruleDetail } from "./fixtures.mjs";

test("searching the Library by kind and text reads every page without losing the filters", async (t) => {
  const rule = { key: "rule:paging/orders", kind: "rule", id: "paging/orders",
    draftVersion: 2, approvedVersion: 1, etag: '"orders-2"' };
  const nextRule = { key: "rule:paging/shipping", kind: "rule", id: "paging/shipping",
    draftVersion: 1, approvedVersion: null, etag: '"shipping-1"' };
  const cursor = "paging/orders+2%";
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/items") return false;
      const { kind, q, after } = Object.fromEntries(url.searchParams);
      if (kind === "rule" && q === "paging orders") {
        if (after === cursor) reply(res, 200, { items: [nextRule], next: null });
        else if (!after) reply(res, 200, { items: [rule], next: cursor });
        else reply(res, 400, { error: "bad_cursor" });
      } else {
        reply(res, 200, { items: [], next: null });
      }
      return true;
    },
  }));
  const kinds = page.getByRole("radiogroup", { name: "Kind", exact: true });
  const kind = page.getByRole("combobox", { name: "More kinds", exact: true });
  const menu = page.getByRole("listbox");
  const menuGeometry = () => menu.evaluate((popup) => {
    const trigger = document.querySelector(`[aria-controls="${CSS.escape(popup.id)}"]`);
    return {
      anchor: trigger.getBoundingClientRect().toJSON(),
      bounds: popup.getBoundingClientRect().toJSON(),
      width: innerWidth,
      height: innerHeight,
    };
  });
  const assertInViewport = ({ bounds, width, height }) => {
    assert.ok(bounds.left >= 0 && bounds.right <= width && bounds.top >= 0 && bounds.bottom <= height,
      `menu bounds ${JSON.stringify(bounds)} should fit within ${width}×${height}`);
  };
  await kind.click();
  await menu.waitFor();
  const wide = await menuGeometry();
  assert.ok(wide.bounds.top >= wide.anchor.bottom, "the menu should open below its anchor when there is room");
  assertInViewport(wide);
  await menu.getByRole("option", { name: "Stacks", exact: true }).click();
  await menu.waitFor({ state: "hidden" });
  await page.waitForURL(/#\/library\?kind=stack$/);
  await kind.getByText("Stacks", { exact: true }).waitFor();
  await page.setViewportSize({ width: 320, height: 640 });
  const narrowAnchor = await kind.boundingBox();
  await page.setViewportSize({ width: 320, height: Math.ceil(narrowAnchor.y + narrowAnchor.height + 48) });
  await kind.focus();
  await page.keyboard.press("ArrowDown");
  await menu.waitFor();
  await menu.locator('[role="option"]:focus').waitFor();
  const narrow = await menuGeometry();
  assert.ok(narrow.bounds.bottom <= narrow.anchor.top, "the menu should flip above its anchor when space below is tight");
  assertInViewport(narrow);
  await page.keyboard.press("End");
  const lastOption = menu.getByRole("option", { name: "Commands", exact: true });
  await lastOption.and(page.locator(":focus")).waitFor();
  assert.equal(await lastOption.evaluate((option) => {
    const listbox = option.closest('[role="listbox"]');
    return option.getBoundingClientRect().bottom <= listbox.getBoundingClientRect().bottom;
  }), true, "the last keyboard option should scroll into view");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.equal(await kind.evaluate((element) => element === document.activeElement), true);
  assert.equal(new URL(page.url()).hash, "#/library?kind=stack", "closing the menu without a choice keeps the kind");
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).search === "?kind=rule"),
    kinds.getByRole("radio", { name: "Rules", exact: true }).check(),
  ]);
  assert.equal(new URL(page.url()).hash, "#/library?kind=rule");
  await kind.getByText("More kinds", { exact: true }).waitFor();
  await page.getByRole("searchbox", { name: "Search library" }).fill("paging orders");
  await page.getByRole("searchbox", { name: "Search library" }).press("Enter");
  await page.getByRole("link", { name: "paging/orders" }).waitFor();
  await page.getByText("Approved v1", { exact: true }).waitFor();
  await page.getByRole("link", { name: "paging/shipping" }).waitFor();
  await page.getByRole("link", { name: "paging/orders" }).waitFor();
});

test("the Library catalog shows matching evidence and lets authors recover from empty and failed searches", async (t) => {
  const filters = "kind=rule&stacks=NestJS&roles=reviewer&tags=retry";
  const rule = {
    key: "rule:db/windows", kind: "rule", id: "db/windows", summary: "Check retry windows",
    draftVersion: 2, approvedVersion: 1, etag: '"windows-2"',
    classification: { stacks: ["go", "java", "typescript", "nestjs"], roles: ["coder", "reviewer"], tags: ["logging", "retry"] },
  };
  const fallback = {
    ...rule, key: "rule:db/retry", id: "db/retry", summary: " \t ",
    classification: { stacks: ["nestjs"], roles: ["reviewer"], tags: ["retry"] },
  };
  const stack = { key: "stack:nestjs", kind: "stack", id: "nestjs", summary: null,
    draftVersion: 1, approvedVersion: null, etag: '"nestjs-1"' };
  let failed = false;
  const page = await openConsole(t, identityFixture({
    classificationEnabled: true,
    route(_req, res, url) {
      if (url.pathname !== "/api/items") return false;
      const { q, after } = Object.fromEntries(url.searchParams);
      if (q && [...new URLSearchParams(filters)].some(([facet, value]) => url.searchParams.get(facet) !== value)) {
        reply(res, 400, { error: "fixture_wrong_filters" });
      } else if (q === "missing guidance") {
        reply(res, 200, { items: [], next: null });
      } else if (q === "retry" && !failed) {
        failed = true;
        reply(res, 500, { error: "internal_error", detail: "Fixture backend details" });
      } else if (q === "retry") {
        reply(res, 200, after === rule.key ? { items: [fallback], next: null } : { items: [rule], next: rule.key });
      } else {
        reply(res, 200, { items: url.searchParams.has("kind") ? [rule] : [rule, stack], next: null });
      }
      return true;
    },
  }), { initialHash: `#/library?${filters}`, viewport: { width: 320, height: 720 }, hasTouch: true });
  const catalog = page.getByRole("region", { name: "Library catalog" });
  const status = catalog.getByRole("status");
  await status.and(page.getByText("1 standard", { exact: true })).waitFor();
  const statusNode = await status.elementHandle();
  const search = catalog.getByRole("searchbox", { name: "Search library", exact: true });
  const matchingRule = catalog.getByRole("link", { name: /^Check retry windows db\/windows / });
  await matchingRule.waitFor();
  const techStack = matchingRule.locator(".catalog-stack");
  await techStack.getByText("NestJS", { exact: true }).waitFor();
  const configuration = matchingRule.locator(".catalog-item");
  assert.equal(await configuration.getByText("NestJS", { exact: true }).count(), 0, "stack chips belong in their own column");
  assert.equal(await configuration.getByText("reviewer", { exact: true }).count(), 1);
  assert.equal(await configuration.getByText("retry", { exact: true }).count(), 1);
  for (const [width, theme] of [[320, "light"], [360, "light"], [1280, "light"], [1280, "dark"], [360, "dark"], [320, "dark"]]) {
    await page.setViewportSize({ width, height: 720 });
    await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
    assert.equal(await search.getAttribute("placeholder"), "Search", "the heading names the list, so the search box only says Search");
    assert.ok(await status.evaluate(contrastAgainstSurface, "color") >= 4.5, "results status contrast");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px ${theme} reflow`);
    if (width === 1280) {
      const header = catalog.locator(".catalog-table-heading").getByText("Tech stack", { exact: true });
      const [column, cell] = await Promise.all([header.boundingBox(), techStack.boundingBox()]);
      assert.ok(column && cell && Math.abs(column.x - cell.x) <= 1, "stack cells align under the desktop column heading");
    } else {
      assert.equal(await techStack.getByText("Tech stack", { exact: true }).isVisible(), true);
    }
  }

  // Typing searches after a short pause; until then the shown results stay put.
  await search.fill("retry");
  assert.equal(await status.textContent(), "1\xa0standard");
  await catalog.getByRole("alert").getByText("Couldn't load standards.", { exact: true }).waitFor();
  assert.equal(await page.getByText("Fixture backend details").count(), 0);
  const committed = new URL(page.url()).hash;
  assert.deepEqual(Object.fromEntries(new URLSearchParams(committed.split("?")[1])),
    { ...Object.fromEntries(new URLSearchParams(filters)), q: "retry" });
  await catalog.getByRole("button", { name: "Try again", exact: true }).press("Enter");
  await status.and(page.getByText("2 standards", { exact: true })).waitFor();
  assert.equal(new URL(page.url()).hash, committed);
  assert.equal(await search.inputValue(), "retry");
  await catalog.getByRole("link", { name: /^db\/retry Rule .* Approved v1 Draft v2$/u }).waitFor();

  await search.fill("missing guidance");
  await search.press("Enter");
  await status.and(page.getByText("0 standards", { exact: true })).waitFor();
  assert.equal(await statusNode.evaluate((node) => node.isConnected), true, "the live region stays mounted across requests");
  await search.and(page.locator(":focus")).waitFor();
  await catalog.getByRole("button", { name: "Clear filters", exact: true }).filter({ hasText: "Clear filters" }).press("Enter");
  await catalog.getByRole("link", { name: "nestjs Stack Not approved Draft v1", exact: true }).waitFor();
  await catalog.getByRole("button", { name: "Add filter", exact: true }).and(page.locator(":focus")).waitFor();
  assert.equal(new URL(page.url()).hash, "#/library");
  assert.equal(await search.inputValue(), "");
});

test("the filtered catalog keeps loaded results for unchanged titles and refreshes after a Summary edit", async (t) => {
  const search = "page bounds";
  const shipping = { key: "rule:paging/shipping", kind: "rule", id: "paging/shipping", summary: "Check shipping page bounds",
    draftVersion: 1, approvedVersion: null, etag: '"shipping-1"' };
  let saved = ruleDetail(2);
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === "/api/items" && url.searchParams.get("q") === search) {
        assert.equal(url.searchParams.get("kind"), "rule");
        if (url.searchParams.get("after") === ruleKey || saved.draft.version === 4) {
          reply(res, 200, { items: [shipping], next: null });
        } else {
          const { draft, key, kind, id } = saved;
          reply(res, 200, { items: [{ key, kind, id, summary: draft.item.summary,
            draftVersion: draft.version, approvedVersion: saved.approved.version, etag: draft.etag }], next: ruleKey });
        }
      } else if (url.pathname === ruleUrl) {
        reply(res, 200, saved);
      } else if (url.pathname === `${ruleUrl}/draft` && req.method === "PUT") {
        const draft = await body(req);
        assert.equal(req.headers["if-match"], saved.draft.etag);
        saved = ruleDetail(saved.draft.version + 1, draft);
        reply(res, 200, { key: ruleKey, draft: saved.draft, warnings: [] });
      } else return false;
      return true;
    },
  }), { viewport: { width: 1440, height: 900 } });
  await page.goto(new URL(`#/library?${new URLSearchParams({ kind: "rule", q: search })}`, page.url()).href);
  const catalog = page.getByRole("region", { name: "Library catalog" });
  const secondPage = catalog.getByRole("link", { name: /^Check shipping page bounds/ });
  await secondPage.waitFor();
  await catalog.getByRole("link", { name: /^Check page bounds/ }).click();
  const detailUrl = page.url();
  const summary = page.getByRole("textbox", { name: "Summary", exact: true });

  await summary.fill(`  ${ruleItem.summary}  `);
  await page.getByRole("button", { name: "Save draft" }).click();
  await catalog.getByRole("link", { name: /^Check page bounds .* Draft v3/ }).waitFor();
  assert.equal(await secondPage.isVisible(), true);

  await summary.fill("Check empty results");
  await page.getByRole("button", { name: "Save draft" }).click();
  await catalog.getByRole("status").getByText("1 standard", { exact: true }).waitFor();
  assert.equal(await catalog.getByRole("link", { name: /paging\/orders/ }).count(), 0);
  assert.equal(await secondPage.isVisible(), true);
  assert.equal(await catalog.getByRole("searchbox", { name: "Search library" }).inputValue(), search);
  assert.equal(page.url(), detailUrl);
});

test("the filtered Rules catalog stays beside the selected draft on wide screens", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname === "/api/items" && url.searchParams.get("kind") === "rule") {
        reply(res, 200, { items: [
          { key: ruleKey, kind: "rule", id: ruleItem.id, draftVersion: 2, approvedVersion: 1, etag: '"orders-2"' },
          { key: "rule:paging/shipping", kind: "rule", id: "paging/shipping", draftVersion: 1, approvedVersion: null },
        ], next: null });
      } else if (url.pathname === ruleUrl) {
        reply(res, 200, ruleDetail(2));
      } else return false;
      return true;
    },
  }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("radiogroup", { name: "Kind", exact: true }).getByRole("radio", { name: "Rules", exact: true }).check();
  await page.waitForURL(/#\/library\?kind=rule$/);
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
  const search = page.getByRole("searchbox", { name: "Search library" });
  assert.equal(await search.evaluate((input) => {
    const icon = input.parentElement.querySelector("svg");
    const start = input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).paddingInlineStart);
    return start >= icon.getBoundingClientRect().right + 3;
  }), true, "the search text must not overlap its icon");
  // Typing searches on its own after a short pause; there is no search button.
  assert.equal(await page.getByRole("button", { name: "Search", exact: true }).count(), 0);
  await page.getByRole("searchbox", { name: "Search library" }).fill("paging");
  await page.waitForURL(/#\/library\?kind=rule&q=paging$/);
  const catalog = page.getByRole("region", { name: "Library catalog" });
  const orderRule = catalog.getByRole("link", { name: "paging/orders Rule Approved v1 Draft v2", exact: true });
  await orderRule.waitFor();
  await orderRule.click();
  await page.getByLabel("Body", { exact: true }).waitFor();
  assert.equal(await catalog.getByRole("searchbox").inputValue(), "paging");
  assert.equal(await orderRule.getAttribute("aria-current"), "page");
  await page.getByRole("main").focus();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to item detail", exact: true });
  assert.equal(await skip.evaluate((element) => document.activeElement === element), true);
  const detailUrl = page.url();
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "catalog-detail");
  assert.equal(page.url(), detailUrl);
  const summary = page.getByRole("textbox", { name: "Summary", exact: true });
  const changeTitle = page.getByRole("textbox", { name: "Change title", exact: true });
  await page.getByRole("heading", { name: ruleItem.summary, exact: true }).waitFor();
  await summary.fill("Unsaved readable title");
  await changeTitle.fill("Unsaved proposal title");
  assert.equal(await page.locator(".catalog-detail").getByRole("tablist").count(), 1);
  await page.getByRole("button", { name: "Version history (2)", exact: true }).click();
  await page.getByRole("region", { name: "Version history" }).waitFor();
  assert.equal(await summary.isVisible(), false);
  // Submitting sits in the status rail beside the editor, so it stays put while the history is open.
  assert.equal(await changeTitle.isVisible(), true);
  assert.equal(await page.getByLabel("Approved source", { exact: true }).count(), 0);
  await page.getByRole("tab", { name: "Content, has changes", exact: true }).click();
  assert.equal(await summary.inputValue(), "Unsaved readable title");
  assert.equal(await changeTitle.inputValue(), "Unsaved proposal title");
  assert.equal(page.url(), detailUrl);
  const listBounds = await catalog.boundingBox();
  const fieldBounds = await page.getByLabel("Body", { exact: true }).boundingBox();
  assert.ok(listBounds && fieldBounds && listBounds.x + listBounds.width <= fieldBounds.x);

  const detail = page.locator(".catalog-detail");
  await page.setViewportSize({ width: 1152, height: 900 });
  const mediumWidth = (await detail.boundingBox()).width;
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.ok((await detail.boundingBox()).width >= mediumWidth - 1, "a wider window must not suddenly squeeze the editor");

  await page.setViewportSize({ width: 390, height: 844 });
  await catalog.waitFor({ state: "hidden" });
  await page.getByRole("link", { name: "Back to the Library", exact: true }).click();
  await catalog.getByRole("link", { name: "paging/shipping Rule Not approved Draft v1", exact: true }).waitFor();
  assert.equal(await catalog.getByRole("searchbox").inputValue(), "paging");
  assert.equal(await catalog.getByRole("radio", { name: "Rules", exact: true }).isChecked(), true);
  assert.equal(new URL(page.url()).hash, "#/library?kind=rule&q=paging");
});

test("Library is one catalog page whose kind filter applies and clears in place", async (t) => {
  const project = { key: "project:checkout", kind: "project", id: "checkout", draftVersion: 1, approvedVersion: null };
  const settings = { key: "settings:team", kind: "settings", id: "team", draftVersion: 1, approvedVersion: null };
  const rule = { key: ruleKey, kind: "rule", id: ruleItem.id, draftVersion: 2, approvedVersion: 1 };
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname === "/api/items") {
        const kind = url.searchParams.get("kind");
        reply(res, 200, { items: { rule: [rule], project: [project], settings: [settings] }[kind] ?? [rule, project, settings],
          next: null });
      } else if (url.pathname === ruleUrl) {
        reply(res, 200, ruleDetail(2));
      } else return false;
      return true;
    },
  }), { viewport: { width: 1440, height: 900 } });
  const navigation = page.getByRole("navigation", { name: "Workspace" });
  const standardsLink = navigation.getByRole("link", { name: "Library", exact: true });
  const catalog = page.getByRole("region", { name: "Library catalog" });
  const toolbar = catalog.getByRole("search", { name: "Library filters" });
  const kinds = toolbar.getByRole("radiogroup", { name: "Kind", exact: true });
  const radio = (name) => kinds.getByRole("radio", { name, exact: true });
  const hash = () => new URL(page.url()).hash;
  const assertSamePage = async () => {
    await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
    assert.equal(await standardsLink.getAttribute("aria-current"), "page");
    assert.equal(await page.title(), "Library | Muster");
    assert.equal(await page.getByRole("navigation", { name: "Breadcrumb" }).count(), 0, "the top bar carries no crumb");
  };

  for (const name of ["Rules", "Projects", "Agent Profiles"]) assert.equal(await navigation.getByRole("link", { name }).count(), 0);
  await catalog.getByRole("link", { name: /^checkout Project/ }).waitFor();
  assert.equal(await radio("All").isChecked(), true);
  assert.equal(await toolbar.getByRole("combobox", { name: "Kind", exact: true }).count(), 0, "no separate kind select");
  await assertSamePage();

  await radio("All").focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForURL(/#\/library\?kind=rule$/);
  await catalog.getByRole("link", { name: /^checkout Project/ }).waitFor({ state: "detached" });
  await catalog.getByRole("link", { name: /^paging\/orders Rule/ }).waitFor();
  await radio("Rules").and(page.locator(":focus")).waitFor();
  assert.equal(await radio("Rules").isChecked(), true);
  await assertSamePage();

  await toolbar.getByRole("searchbox", { name: "Search library" }).fill("checkout");
  await radio("Projects").check();
  await page.waitForURL(/#\/library\?kind=project&q=checkout$/);
  await catalog.getByRole("link", { name: /^checkout Project/ }).waitFor();
  await chooseOption(toolbar.getByRole("combobox", { name: "More kinds", exact: true }), "Settings");
  await page.waitForURL(/#\/library\?kind=settings&q=checkout$/);
  await catalog.getByRole("link", { name: /^team Settings/ }).waitFor();
  assert.equal(await kinds.getByRole("radio", { checked: true }).count(), 0);
  await assertSamePage();

  await toolbar.getByRole("button", { name: "Clear filters", exact: true }).press("Enter");
  await page.waitForURL(/#\/library$/);
  await catalog.getByRole("link", { name: /^checkout Project/ }).waitFor();
  assert.equal(await radio("All").isChecked(), true);
  assert.equal(await toolbar.getByRole("searchbox", { name: "Search library" }).inputValue(), "");
  assert.equal(await page.evaluate(() => !!document.activeElement?.closest('[role="search"]')), true,
    "focus stays in the filter toolbar after clearing");
  await assertSamePage();

  await page.goto(new URL("#/library?kind=rule", page.url()).href);
  await catalog.getByRole("link", { name: /^paging\/orders Rule/ }).waitFor();
  assert.equal(await radio("Rules").isChecked(), true);
  await assertSamePage();

  await page.goto(new URL(`#/library/items/${encodeURIComponent(ruleKey)}?kind=rule&q=orders`, page.url()).href);
  await page.getByLabel("Body", { exact: true }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Back to the Library", exact: true }).getAttribute("href"),
    "#/library?kind=rule&q=orders");
  assert.equal(await standardsLink.getAttribute("aria-current"), "page");
  await toolbar.getByRole("button", { name: "Clear filters", exact: true }).click();
  await page.waitForURL(new RegExp(`#/library/items/${encodeURIComponent(ruleKey)}$`));
  await page.getByLabel("Body", { exact: true }).waitFor();
  assert.equal(await radio("All").isChecked(), true);
  await page.getByRole("link", { name: "Back to the Library", exact: true }).and(page.locator('[href="#/library"]')).waitFor();

  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(new URL("#/library?kind=agent", page.url()).href);
  assert.equal(await radio("Agent Profiles").isChecked(), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "320px reflow");
});

test("narrow catalog rows give long IDs room above their version badges", async (t) => {
  const id = `scope/${"long-configuration-identifier".repeat(5)}`;
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/items") return false;
      reply(res, 200, { items: [{ key: `rule:${id}`, kind: "rule", id, draftVersion: 999, approvedVersion: 998 }], next: null });
      return true;
    },
  }));
  await page.setViewportSize({ width: 320, height: 660 });
  const row = page.getByRole("link", { name: `${id} Rule Approved v998 Draft v999`, exact: true });
  await row.waitFor();
  const label = await row.getByText(id, { exact: true }).boundingBox();
  const draft = await row.getByText("Draft v999", { exact: true }).boundingBox();
  assert.ok(label && draft && label.y + label.height <= draft.y);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("admin labels can be selected in a draft and reused when filtering the Library", async (t) => {
  const labels = [{ facet: "tags", value: "testing" }, { facet: "stacks", value: "nestjs" }];
  const classification = { stacks: ["nestjs"], tags: ["logging", "testing"] };
  let saved;
  const itemKey = "rule:team/check-boundaries";
  const page = await openConsole(t, identityFixture({
    persona: "admin", classificationEnabled: true,
    async route(req, res, url) {
      if (url.pathname === "/api/classification/labels") {
        if (req.method === "POST") {
          const label = await body(req);
          assert.deepEqual(label, { facet: "tags", value: "logging" });
          labels.push(label);
          reply(res, 201, label);
        } else reply(res, 200, { labels });
        return true;
      }
      if (url.pathname === "/api/items/rule%3Ateam%2Fcheck-boundaries/draft") {
        saved = await body(req);
        assert.deepEqual(saved.classification, classification);
        reply(res, 200, { key: itemKey, draft: { ...version(1, saved), etag: '"saved"' }, warnings: [] });
        return true;
      }
      if (url.pathname === "/api/items") {
        const selectedTags = url.searchParams.getAll("tags").sort().join(",");
        const matched = saved && url.searchParams.get("stacks") === "nestjs"
          && ["logging,testing", "testing"].includes(selectedTags);
        reply(res, 200, { items: matched ? [{
          key: itemKey, kind: "rule", id: saved.id, classification, draftVersion: 1, approvedVersion: null, etag: '"saved"',
        }] : [], next: null });
        return true;
      }
      return false;
    },
  }));
  const navigation = page.getByRole("navigation", { name: "Workspace" });
  await navigation.getByRole("link", { name: "Classification" }).click();
  await chooseOption(page.getByRole("combobox", { name: "Label group" }), "Tags");
  await page.getByRole("textbox", { name: "Label", exact: true }).fill("logging");
  await page.getByRole("button", { name: "Add label" }).click();
  await page.getByRole("status").getByText("Label added.", { exact: true }).waitFor();
  await navigation.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("textbox", { name: "ID", exact: true }).fill("team/check-boundaries");
  await page.getByRole("textbox", { name: "Summary", exact: true }).fill("Check boundary cases");
  await page.getByRole("tab", { name: "Details", exact: true }).click();
  const chooseClassification = async (container) => {
    const stack = container.getByRole("combobox", { name: "Tech stack" });
    await chooseOption(stack, "NestJS");
    await page.keyboard.press("Escape");
    const tags = container.getByRole("combobox", { name: "Tags" });
    await tags.click();
    const options = page.getByRole("listbox").getByRole("option");
    await options.filter({ hasText: /^logging$/ }).click();
    await options.filter({ hasText: /^testing$/ }).click();
    await page.keyboard.press("Escape");
  };
  await chooseClassification(page.getByRole("region", { name: "Classification", exact: true }));
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await toasts(page).getByText("Draft v1 saved", { exact: true }).waitFor();
  await navigation.getByRole("link", { name: "Library", exact: true }).click();
  const addFilter = page.getByRole("button", { name: "Add filter", exact: true });
  const picker = page.getByRole("dialog", { name: "Add filter", exact: true });
  await addFilter.focus();
  await page.keyboard.press("Enter");
  await picker.getByRole("checkbox", { name: "NestJS", exact: true }).check();
  await page.keyboard.press("Escape");
  await picker.waitFor({ state: "hidden" });
  assert.equal(await addFilter.evaluate((button) => button === document.activeElement), true);
  await addFilter.click();
  assert.equal(await picker.getByRole("checkbox", { name: "NestJS", exact: true }).isChecked(), false);
  await picker.getByRole("checkbox", { name: "NestJS", exact: true }).check();
  await picker.getByRole("checkbox", { name: "logging", exact: true }).check();
  await picker.getByRole("checkbox", { name: "testing", exact: true }).check();
  await picker.getByRole("button", { name: "Apply filters", exact: true }).press("Enter");
  await page.getByRole("link", { name: /^team\/check-boundaries Rule\b/ }).waitFor();
  await addFilter.and(page.locator(":focus")).waitFor();
  const query = () => new URLSearchParams(new URL(page.url()).hash.split("?")[1]);
  assert.equal(query().get("stacks"), "nestjs");
  assert.deepEqual(query().getAll("tags"), ["logging", "testing"]);
  await page.getByRole("button", { name: "Remove Tags: logging", exact: true }).press("Enter");
  await page.getByRole("button", { name: "Remove Tags: logging", exact: true }).waitFor({ state: "hidden" });
  await addFilter.and(page.locator(":focus")).waitFor();
  assert.equal(query().get("stacks"), "nestjs");
  assert.deepEqual(query().getAll("tags"), ["testing"]);
  await page.setViewportSize({ width: 320, height: 640 });
  await addFilter.click();
  const bounds = await picker.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("Library search runs as you type, clears in place and keeps the / shortcut", async (t) => {
  const queries = [];
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/items") return false;
      queries.push(url.searchParams.get("q"));
      reply(res, 200, { items: [], next: null });
      return true;
    },
  }));
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
  const search = page.getByRole("searchbox", { name: "Search library", exact: true });
  await page.keyboard.press("/");
  await search.and(page.locator(":focus")).waitFor();
  await page.keyboard.type("orders", { delay: 20 });
  await page.waitForURL(/#\/library\?q=orders$/);
  await page.getByText("No standards match “orders”.", { exact: true }).waitFor();
  assert.deepEqual(queries.filter(Boolean), ["orders"], "typing searches once it pauses, not on every key");
  await page.locator(".empty-state").getByRole("button", { name: "Clear search", exact: true }).click();
  await page.waitForURL(/#\/library$/);
  await search.and(page.locator(":focus")).waitFor();
  await page.waitForFunction(() => document.querySelector('input[type="search"]')?.value === "");
  await search.fill("bounds");
  await search.press("Enter");
  await page.waitForURL(/#\/library\?q=bounds$/);
  await page.getByText("No standards match “bounds”.", { exact: true }).waitFor();
  assert.equal(queries.filter((query) => query === "bounds").length, 1, "Enter searches at once and the pause adds nothing");
});

test("a member drafts a skill and submits it for review", async (t) => {
  const key = "skill:create-pr";
  const path = "/api/items/skill%3Acreate-pr";
  const changeId = "4f1d2a7e-31c6-4b8e-9d55-0c2f8e1a6b90";
  const skill = {
    kind: "skill", id: "create-pr", name: "Create a pull request",
    description: "Use when a step opens the pull request.",
    body: "Push one new branch from the approved base.\n\n- Open it with gh pr create.",
  };
  let saved;
  let submitted;
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === `${path}/draft` && req.method === "PUT") {
        const item = await body(req);
        if (req.headers["if-match"] !== "*" || JSON.stringify(item) !== JSON.stringify(skill)) {
          reply(res, 400, { error: "bad_draft_request" });
        } else {
          saved = { ...version(1, item), etag: '"create-pr-1"' };
          reply(res, 200, { key, draft: saved, warnings: [] });
        }
      } else if (url.pathname === path && saved) {
        const { item: _item, etag: _etag, ...info } = saved;
        reply(res, 200, { key, kind: "skill", id: skill.id, draft: saved, approved: null, review: null, versions: [info] });
      } else if (url.pathname === "/api/changes" && req.method === "POST") {
        const proposal = await body(req);
        if (proposal.title !== "Add the pull request skill" ||
          JSON.stringify(proposal.items) !== JSON.stringify([{ key, etag: '"create-pr-1"' }])) {
          reply(res, 400, { error: "bad_change_request" });
        } else {
          submitted = {
            id: changeId, title: proposal.title, status: "open", author: "member@example.test", reviewer: null, note: null,
            createdAt: saved.createdAt, items: [{ key, version: 1, before: null, after: saved.item }],
          };
          reply(res, 201, submitted);
        }
      } else if (url.pathname === `/api/changes/${changeId}` && submitted) {
        reply(res, 200, submitted);
      } else return false;
      return true;
    },
  }), { viewport: { width: 1440, height: 900 } });
  await page.getByRole("link", { name: "New draft" }).click();
  await chooseOption(page.getByRole("combobox", { name: "More kinds", exact: true }), "Skill");
  const editor = page.getByRole("form", { name: "Skill editor", exact: true });
  await editor.waitFor();
  await page.getByText("Teaches agents how to do a kind of work.", { exact: true }).waitFor();
  const name = editor.getByRole("textbox", { name: "Name", exact: true });
  const id = editor.getByRole("textbox", { name: "ID", exact: true });
  const draftBody = editor.getByRole("textbox", { name: "Body", exact: true });
  const monospace = (field) => field.evaluate((element) => getComputedStyle(element).fontFamily.includes("monospace"));
  await name.fill("Create a pull request");
  assert.equal(await id.inputValue(), "create-a-pull-request", "the ID follows the name until it is edited");
  await id.fill("create-pr");
  await name.fill("Create a pull request ");
  await name.fill(skill.name);
  assert.equal(await id.inputValue(), "create-pr", "an edited ID stays put when the name changes");
  assert.equal(await monospace(id), true, "the ID is shown in mono");
  await editor.getByRole("textbox", { name: "Description", exact: true }).fill(skill.description);
  await draftBody.fill(skill.body);
  assert.equal(await monospace(draftBody), true, "the body is edited in mono");
  await editor.getByText(`${skill.body.length} / 20,000 characters`, { exact: true }).waitFor();
  await editor.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v1 saved", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Open draft", exact: true }).click();
  await page.getByRole("heading", { name: skill.name, exact: true }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "Body", exact: true }).inputValue(), skill.body);
  await page.getByRole("textbox", { name: "Change title" }).fill("Add the pull request skill");
  await page.getByRole("button", { name: "Submit for review" }).click();
  await page.getByRole("heading", { name: "Add the pull request skill" }).waitFor();
  await page.getByRole("heading", { name: "skill:create-pr · v1" }).waitFor();
  const shownBody = page.getByRole("region", { name: "Skill body", exact: true });
  assert.equal(await shownBody.evaluate((element) => element.tagName), "PRE", "the body reads as preformatted text");
  assert.equal(await shownBody.textContent(), skill.body);
});

test("a member drafts a Command with an argument hint", async (t) => {
  const key = "command:review-pr";
  const path = "/api/items/command%3Areview-pr";
  const command = {
    kind: "command", id: "review-pr", name: "Review a pull request",
    description: "Review a pull request against the approved Rules.", argument_hint: "[pr-number]",
    body: "Review pull request $ARGUMENTS and list what to change.",
  };
  let saved;
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === `${path}/draft` && req.method === "PUT") {
        const item = await body(req);
        if (req.headers["if-match"] !== "*" || JSON.stringify(item) !== JSON.stringify(command)) {
          reply(res, 400, { error: "bad_draft_request" });
        } else {
          saved = { ...version(1, item), etag: '"review-pr-1"' };
          reply(res, 200, { key, draft: saved, warnings: [] });
        }
      } else if (url.pathname === path && saved) {
        const { item: _item, etag: _etag, ...info } = saved;
        reply(res, 200, { key, kind: "command", id: command.id, draft: saved, approved: null, review: null, versions: [info] });
      } else if (url.pathname === "/api/items" && saved) {
        const kind = url.searchParams.get("kind");
        const row = { key, kind: "command", id: command.id, summary: null, draftVersion: 1, approvedVersion: null };
        reply(res, 200, { items: !kind || kind === "command" ? [row] : [], next: null });
      } else return false;
      return true;
    },
  }), { viewport: { width: 1440, height: 900 } });
  await page.getByRole("link", { name: "New draft" }).click();
  await chooseOption(page.getByRole("combobox", { name: "More kinds", exact: true }), "Command");
  const editor = page.getByRole("form", { name: "Command editor", exact: true });
  await editor.waitFor();
  await editor.getByRole("textbox", { name: "Name", exact: true }).fill(command.name);
  assert.equal(await editor.getByRole("textbox", { name: "ID", exact: true }).inputValue(), "review-a-pull-request");
  await editor.getByRole("textbox", { name: "ID", exact: true }).fill(command.id);
  await editor.getByRole("textbox", { name: "Description", exact: true }).fill(command.description);
  const hint = editor.getByRole("textbox", { name: "Argument hint", exact: true });
  assert.equal(await hint.getAttribute("placeholder"), "e.g. [pr-number]");
  await hint.fill(command.argument_hint);
  await editor.getByRole("textbox", { name: "Prompt", exact: true }).fill(command.body);
  await editor.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v1 saved", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Open draft", exact: true }).click();
  await page.getByRole("heading", { name: command.name, exact: true }).waitFor();
  await page.getByText(key, { exact: true }).first().waitFor();
  await page.getByText("Command", { exact: true }).first().waitFor();
  assert.equal(await page.getByRole("textbox", { name: "Argument hint", exact: true }).inputValue(), "[pr-number]");
  await page.goto(new URL("#/library?kind=command", page.url()).href);
  const catalog = page.getByRole("region", { name: "Library catalog" });
  await catalog.getByRole("link", { name: /^review-pr Command/ }).waitFor();
});

test("the standards list filters templates", async (t) => {
  const skill = { key: "skill:create-pr", kind: "skill", id: "create-pr", summary: null, draftVersion: 1, approvedVersion: 1 };
  const template = {
    key: "template:pr-description", kind: "template", id: "pr-description", summary: null, draftVersion: 2, approvedVersion: 1,
  };
  const rule = { key: ruleKey, kind: "rule", id: ruleItem.id, summary: ruleItem.summary, draftVersion: 1, approvedVersion: 1 };
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/items") return false;
      const kind = url.searchParams.get("kind");
      reply(res, 200, { items: [rule, skill, template].filter((item) => !kind || item.kind === kind), next: null });
      return true;
    },
  }), { viewport: { width: 1440, height: 900 } });
  const catalog = page.getByRole("region", { name: "Library catalog" });
  const skillRow = catalog.getByRole("link", { name: /^create-pr Skill/ });
  const templateRow = catalog.getByRole("link", { name: /^pr-description Template/ });
  await skillRow.waitFor();
  await templateRow.waitFor();
  assert.equal(await skillRow.locator("svg.lucide-graduation-cap").count(), 1, "a Skill row carries the Skill icon");
  assert.equal(await templateRow.locator("svg.lucide-layout-template").count(), 1, "a Template row carries the Template icon");
  const more = catalog.getByRole("combobox", { name: "More kinds", exact: true });
  await more.click();
  await page.getByRole("listbox").waitFor();
  const options = page.getByRole("listbox").getByRole("option");
  assert.deepEqual(await options.allTextContents(), ["Stacks", "Kits", "Settings", "Fixtures", "Skills", "Templates", "Commands"]);
  await page.getByRole("listbox").getByRole("option", { name: "Templates", exact: true }).click();
  await page.waitForURL(/#\/library\?kind=template$/);
  await skillRow.waitFor({ state: "detached" });
  await templateRow.waitFor();
  await catalog.getByRole("link", { name: /^Check page bounds/ }).waitFor({ state: "detached" });
  await more.getByText("Templates", { exact: true }).waitFor();
  await page.goto(new URL("#/library?kind=skill", page.url()).href);
  await skillRow.waitFor();
  await templateRow.waitFor({ state: "detached" });
  await more.getByText("Skills", { exact: true }).waitFor();
});

test("a body over 20,000 characters cannot be saved", async (t) => {
  const page = await openConsole(t, identityFixture());
  await page.getByRole("link", { name: "New draft" }).click();
  await chooseOption(page.getByRole("combobox", { name: "More kinds", exact: true }), "Template");
  const editor = page.getByRole("form", { name: "Template editor", exact: true });
  await editor.waitFor();
  await editor.getByRole("textbox", { name: "Name", exact: true }).fill("Pull request description");
  assert.equal(await editor.getByRole("textbox", { name: "ID", exact: true }).inputValue(), "pull-request-description");
  await editor.getByRole("textbox", { name: "Description", exact: true }).fill("The description of a pull request.");
  const draftBody = editor.getByRole("textbox", { name: "Body", exact: true });
  const save = editor.getByRole("button", { name: "Save draft" });
  await draftBody.fill("x".repeat(20001));
  await editor.getByRole("region", { name: "Editor diagnostics" }).getByText(/body.*Limit to 20000 characters \(found 20001\)/).waitFor();
  assert.equal(await draftBody.getAttribute("aria-invalid"), "true");
  assert.match(await draftBody.evaluate((element) => element.getAttribute("aria-describedby").split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "").join(" ")), /20,001 \/ 20,000 characters/);
  assert.equal(await save.isDisabled(), true);
  await draftBody.fill("x".repeat(20000));
  await editor.getByRole("region", { name: "Editor diagnostics" }).waitFor({ state: "detached" });
  assert.equal(await draftBody.getAttribute("aria-invalid"), null);
  assert.equal(await save.isDisabled(), false);
});

const projectDraftUrl = "/api/items/project%3Aexample-app/draft";
const gitFlow = { base_branch: "develop", protected_branches: ["main", "develop", "release/*", "hotfix/*"] };
const shown = async (control) => (await control.innerText()).trim();
const monospace = (field) => field.evaluate((element) => getComputedStyle(element).fontFamily.includes("monospace"));

/** Opens a new Project draft whose saves are captured in `saves`. */
async function newProjectDraft(t, saves) {
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname !== projectDraftUrl || req.method !== "PUT") return false;
      const item = await body(req);
      saves.push(item);
      reply(res, 200, { key: "project:example-app", draft: { ...version(1, item), etag: '"example-app-1"' }, warnings: [] });
      return true;
    },
  }), { viewport: { width: 1440, height: 900 } });
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("radiogroup", { name: "What are you drafting?" }).getByRole("radio", { name: "Project", exact: true }).check();
  const editor = page.getByRole("form", { name: "Project editor", exact: true });
  await editor.getByRole("tab", { name: "Git workflow", exact: true }).click();
  const model = editor.getByRole("combobox", { name: "Git model", exact: true });
  await model.waitFor();
  return {
    page, editor, model,
    base: editor.getByRole("textbox", { name: "Base branch", exact: true }),
    branches: editor.getByRole("textbox", { name: "Protected branches", exact: true }),
    save: editor.getByRole("button", { name: "Save draft" }),
  };
}

test("choosing Git flow fills the base and protected branches", async (t) => {
  const saves = [];
  const { page, editor, model, base, branches, save } = await newProjectDraft(t, saves);
  assert.equal(await shown(model), "None", "a new Project has no Git workflow");
  assert.equal(await base.count(), 0);
  await editor.getByText(/Without a Git workflow, agents can.t push to main, master or the branch a run starts from\./).waitFor();
  await model.click();
  const models = page.getByRole("listbox").filter({ has: page.getByRole("option", { name: "GitHub flow", exact: true }) });
  await models.waitFor();
  assert.deepEqual(await models.getByRole("option").allTextContents(),
    ["None", "GitHub flow", "Git flow", "Release branches", "Custom"]);
  await models.getByRole("option", { name: "Git flow", exact: true }).click();
  assert.equal(await base.inputValue(), "develop");
  assert.equal(await branches.inputValue(), "main\ndevelop\nrelease/*\nhotfix/*");
  assert.equal(await monospace(base), true, "the base branch is edited in mono");
  assert.equal(await monospace(branches), true, "protected branches are edited in mono");
  await editor.getByText(/\* matches within one part of a branch name/).waitFor();
  const preview = editor.getByText(/^Agents can.t push to:/);
  assert.equal(await preview.textContent(), "Agents can’t push to: main, develop, release/*, hotfix/*.");

  await chooseOption(model, "GitHub flow");
  assert.equal(await base.inputValue(), "main");
  assert.equal(await branches.inputValue(), "main", "a preset replaces the protected list");
  assert.equal(await preview.textContent(), "Agents can’t push to: main.");
  await chooseOption(model, "Git flow");
  assert.equal(await shown(model), "Git flow");
  assert.equal(await editor.getByRole("region", { name: "Editor diagnostics" }).count(), 0);
  await save.click();
  await toasts(page).getByText("Draft v1 saved", { exact: true }).waitFor();
  assert.deepEqual(saves.at(-1).git, gitFlow);
});

test("editing a preset field shows Custom", async (t) => {
  const saves = [];
  const { page, editor, model, base, branches, save } = await newProjectDraft(t, saves);
  await chooseOption(model, "Release branches");
  assert.equal(await branches.inputValue(), "main\nrelease/*");
  await base.fill("trunk");
  assert.equal(await shown(model), "Custom");
  await editor.getByRole("region", { name: "Editor diagnostics" })
    .getByText(/git\.protected_branches.*Add the base branch "trunk" to the protected branches/).waitFor();
  assert.equal(await save.isDisabled(), false, "an unprotected base branch is a warning, not an error");
  await base.fill("main");
  assert.equal(await shown(model), "Release branches", "values that equal a preset show that preset");
  await branches.fill("release/*\nmain");
  assert.equal(await shown(model), "Release branches", "the order of protected branches does not matter");
  await branches.fill("release/*\nmain\nhotfix/**");
  assert.equal(await shown(model), "Custom");
  await editor.getByText(/^Agents can.t push to:/).getByText("hotfix/**", { exact: true }).waitFor();

  await chooseOption(model, "None");
  await base.waitFor({ state: "detached" });
  await chooseOption(model, "Custom");
  assert.equal(await shown(model), "Custom", "choosing Custom stays on Custom");
  assert.equal(await base.inputValue(), "main");
  assert.equal(await branches.inputValue(), "main");
  await save.click();
  await toasts(page).getByText("Draft v1 saved", { exact: true }).waitFor();
  assert.deepEqual(saves.at(-1).git, { base_branch: "main", protected_branches: ["main"] });
});

test("None removes the Git workflow", async (t) => {
  const key = "project:checkout";
  const path = "/api/items/project%3Acheckout";
  // Snapshots and approved versions store protected branches sorted; the preset is still recognised.
  const project = {
    kind: "project", id: "checkout", match: { remotes: [], roots: ["**/checkout"] }, mode: "observe",
    ungated: [], stack_overrides: {}, log_paths: false,
    git: { base_branch: "develop", protected_branches: ["develop", "hotfix/*", "main", "release/*"] },
  };
  let saved;
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === `${path}/draft` && req.method === "PUT") {
        saved = await body(req);
        reply(res, 200, { key, draft: { ...version(3, saved), etag: '"checkout-3"' }, warnings: [] });
      } else if (url.pathname === `${path}/versions/1`) {
        reply(res, 200, version(1, project));
      } else if (url.pathname === path) {
        const { item: _item, ...info } = version(2, project);
        reply(res, 200, { key, kind: "project", id: "checkout", review: null,
          draft: { ...version(2, project), etag: '"checkout-2"' }, approved: version(1, project),
          versions: [info, { ...info, version: 1 }] });
      } else return false;
      return true;
    },
  }), { viewport: { width: 1440, height: 900 }, initialHash: "#/library/items/project%3Acheckout" });
  const editor = page.getByRole("form", { name: "Project editor", exact: true });
  const gitTab = editor.getByRole("tab", { name: "Git workflow", exact: true });
  const model = editor.getByRole("combobox", { name: "Git model", exact: true });

  // The approved text is a page of its own, linked from the state strip.
  await page.getByRole("link", { name: "View approved text" }).click();
  const approved = page.getByRole("region", { name: "Saved version" });
  const baseShown = approved.locator("dt", { hasText: "Git workflow · Base branch" }).locator("+ dd");
  assert.equal(await baseShown.textContent(), "develop");
  assert.equal(await monospace(baseShown.locator("code")), true, "branch names are shown literally in mono");
  assert.equal(await approved.locator("dt", { hasText: "Git workflow · Protected branches" }).locator("+ dd").textContent(),
    "develop, hotfix/*, main, release/*");
  await page.goBack();
  await gitTab.click();
  await model.waitFor();
  assert.equal(await shown(model), "Git flow");

  await chooseOption(model, "None");
  await editor.getByRole("textbox", { name: "Base branch", exact: true }).waitFor({ state: "detached" });
  assert.equal(await editor.getByText(/^Agents can.t push to:/).count(), 0);
  await editor.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v3 saved", { exact: true }).waitFor();
  assert.equal("git" in saved, false, "the saved draft has no Git workflow");
  assert.equal(saved.id, "checkout");
});

test("an invalid branch pattern blocks saving with a message", async (t) => {
  const saves = [];
  const { page, editor, model, base, branches, save } = await newProjectDraft(t, saves);
  await chooseOption(model, "GitHub flow");
  const diagnostics = editor.getByRole("region", { name: "Editor diagnostics" });
  /** The error message a field's control is described by. */
  const errorOf = async (control) => {
    const id = (await control.getAttribute("aria-describedby"))?.split(" ").find((each) => each.endsWith("-error"));
    assert.ok(id, "the field describes its control with an error");
    return editor.locator(`[id="${id}"]`).textContent();
  };
  await branches.fill("main\nrefs/heads/release");
  await diagnostics.getByText(/git\.protected_branches\.1.*Use a short branch name, not starting with refs\//).waitFor();
  // The problem is marked on the field too, naming the entry it is about.
  assert.equal(await branches.getAttribute("aria-invalid"), "true");
  assert.equal(await errorOf(branches),
    "refs/heads/release: Use a short branch name, not starting with refs/, heads/, tags/ or remotes/.");
  assert.equal(await base.getAttribute("aria-invalid"), null);
  assert.equal(await save.isDisabled(), true);
  await editor.getByText("Fix the errors above to save.", { exact: true }).waitFor();
  await base.fill("HEAD");
  await diagnostics.getByText(/git\.base_branch.*"HEAD" is not a branch name\./).waitFor();
  assert.equal(await base.getAttribute("aria-invalid"), "true");
  assert.equal(await errorOf(base), "\"HEAD\" is not a branch name.");
  await base.fill("main");
  assert.equal(await base.getAttribute("aria-invalid"), null);
  await branches.fill("");
  await diagnostics.getByText(/git\.protected_branches.*Add at least one entry\./).waitFor();
  assert.equal(await errorOf(branches), "Add at least one entry.");
  assert.equal(await save.isDisabled(), true);
  await branches.fill("main\nrelease/*");
  await diagnostics.waitFor({ state: "detached" });
  assert.equal(await branches.getAttribute("aria-invalid"), null);
  assert.equal(await save.isDisabled(), false);
  await save.click();
  await toasts(page).getByText("Draft v1 saved", { exact: true }).waitFor();
  assert.deepEqual(saves.at(-1).git, { base_branch: "main", protected_branches: ["main", "release/*"] });
});

test("the Tech stack column appears only when a listed item has a Tech stack label", async (t) => {
  const row = (id, classification) => ({ key: `rule:${id}`, kind: "rule", id, summary: `Rule ${id}`, draftVersion: 1,
    approvedVersion: 1, etag: `"${id}"`, draftAuthor: null, inReview: false, classification });
  const rows = { current: [row("a", { roles: ["coder"] }), row("b", { tags: ["retry"] })] };
  const page = await openConsole(t, identityFixture({
    classificationEnabled: true,
    route(_req, res, url) {
      if (url.pathname !== "/api/items") return false;
      reply(res, 200, { items: rows.current, next: null });
      return true;
    },
  }), { initialHash: "#/library" });
  const catalog = page.getByRole("region", { name: "Library catalog" });
  await catalog.getByRole("link", { name: /^Rule a / }).waitFor();
  assert.equal(await catalog.getByText("Tech stack", { exact: true }).count(), 0);
  rows.current = [row("c", { stacks: ["nestjs"] }), row("d", {})];
  await page.reload();
  await catalog.getByRole("link", { name: /^Rule c / }).waitFor();
  await catalog.locator(".catalog-table-heading").getByText("Tech stack", { exact: true }).waitFor();
});

const bulkRules = (count) => Array.from({ length: count }, (_, index) => {
  const number = String(index + 1).padStart(4, "0");
  return { key: `rule:bulk/r${number}`, kind: "rule", id: `bulk/r${number}`, summary: `Bulk rule ${number}`,
    draftVersion: 1, approvedVersion: null, etag: `"bulk-${number}"` };
});
/** Serves rows through the cursor API, `size` at a time; the cursor is the offset of the next row. */
const bulkRoute = (rows, size = 50) => (_req, res, url) => {
  if (url.pathname !== "/api/items") return false;
  const start = Number(url.searchParams.get("after") ?? 0);
  reply(res, 200, { items: rows.slice(start, start + size), next: start + size < rows.length ? String(start + size) : null });
  return true;
};
const paginationOf = (page) => page.getByRole("navigation", { name: "Pagination", exact: true });
const listedRows = (page) => page.getByRole("list", { name: "Library items", exact: true }).getByRole("listitem");

// Task 10 (U1, U2): a review-state filter in the address, and Previous / Next on item pages.
const statusRows = [
  { key: "rule:s/approved", kind: "rule", id: "s/approved", summary: "Approved rule", approvedVersion: 1, draftVersion: 1, etag: '"a"', inReview: false },
  { key: "rule:s/draft", kind: "rule", id: "s/draft", summary: "Draft rule", approvedVersion: null, draftVersion: 1, etag: '"d"', inReview: false },
  { key: "rule:s/review", kind: "rule", id: "s/review", summary: "Review rule", approvedVersion: 1, draftVersion: 2, etag: '"r"', inReview: true },
];
const statusRoute = (_req, res, url) => {
  if (url.pathname === "/api/items") return reply(res, 200, { items: statusRows, next: null }), true;
  const row = statusRows.find((entry) => url.pathname === `/api/items/${encodeURIComponent(entry.key)}`);
  if (!row) return false;
  const detail = ruleDetail(row.draftVersion, { ...ruleItem, id: row.id, summary: row.summary }, row.approvedVersion);
  reply(res, 200, { ...detail, key: row.key, id: row.id });
  return true;
};

test("Library filters by review state, keeps it in the address and clears it", async (t) => {
  const page = await openConsole(t, identityFixture({ route: statusRoute }), { initialHash: "#/library", reducedMotion: "reduce" });
  const list = page.getByRole("list", { name: "Library items", exact: true });
  await list.getByRole("listitem").nth(2).waitFor();
  const status = page.getByRole("radiogroup", { name: "Status", exact: true });
  assert.equal(await status.getByRole("radio", { name: "All", exact: true }).isChecked(), true);
  await status.getByRole("radio", { name: "In review", exact: true }).click();
  await page.waitForURL(/#\/library\?status=review$/);
  await list.getByText("Draft rule").waitFor({ state: "detached" });
  await list.getByText("Review rule").waitFor();
  assert.equal(await list.getByRole("listitem").count(), 1);
  await status.getByRole("radio", { name: "Draft", exact: true }).click();
  await page.waitForURL(/status=draft$/);
  await list.getByText("Review rule").waitFor({ state: "detached" });
  await list.getByText("Draft rule").waitFor();
  assert.equal(await list.getByRole("listitem").count(), 1);
  await status.getByRole("radio", { name: "Approved", exact: true }).click();
  await page.waitForURL(/status=approved$/);
  await list.getByText("Draft rule").waitFor({ state: "detached" });
  await list.getByText("Approved rule").waitFor();
  assert.equal(await list.getByRole("listitem").count(), 1);
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await page.waitForURL(/#\/library$/);
  await list.getByRole("listitem").nth(2).waitFor();
  assert.equal(await status.getByRole("radio", { name: "All", exact: true }).isChecked(), true);
  // A deep link starts filtered.
  await page.goto(new URL("#/library?status=draft", page.url()).href);
  await page.reload();
  await list.getByText("Draft rule").waitFor();
  await list.getByText("Review rule").waitFor({ state: "detached" });
  assert.equal(await list.getByRole("listitem").count(), 1);
});

test("an item steps to the previous and next standard in the filtered list", async (t) => {
  const page = await openConsole(t, identityFixture({ route: statusRoute }),
    { initialHash: "#/library/items/rule%3As%2Fdraft", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const detail = page.getByRole("region", { name: "Item detail", exact: true });
  await detail.getByRole("link", { name: "Next", exact: true }).waitFor();
  await detail.getByRole("link", { name: "Previous", exact: true }).waitFor();
  await detail.getByRole("link", { name: "Next", exact: true }).click();
  await page.waitForURL(/items\/rule%3As%2Freview$/);
  await detail.getByRole("link", { name: "Next", exact: true }).waitFor({ state: "detached" });
  await detail.getByRole("link", { name: "Previous", exact: true }).waitFor();
  // With a filter, neighbours come from the filtered list and the hash keeps it.
  await page.goto(new URL("#/library/items/rule%3As%2Fdraft?status=approved", page.url()).href);
  await page.reload();
  await detail.getByRole("heading", { level: 1 }).waitFor();
  assert.equal(await detail.getByRole("link", { name: "Previous", exact: true }).count(), 0, "a filtered-out item has no neighbours");
  await page.goto(new URL("#/library/items/rule%3As%2Fapproved?status=approved", page.url()).href);
  await page.reload();
  await page.getByRole("link", { name: /^Approved rule/ }).waitFor();
  assert.equal(await detail.getByRole("link", { name: /^(Previous|Next)$/ }).count(), 0, "one match has no neighbours");
});

test("Library pages 10 at a time with numbered pages and a range", async (t) => {
  const page = await openConsole(t, identityFixture({ route: bulkRoute(bulkRules(60)) }), { viewport: { width: 1280, height: 900 } });
  const pagination = paginationOf(page);
  await pagination.getByText("1–10 of 60", { exact: true }).waitFor();
  assert.equal(await listedRows(page).count(), 10);
  assert.equal(await pagination.getByRole("link", { name: "Page 1", exact: true }).getAttribute("aria-current"), "page");
  assert.equal(await pagination.getByRole("link", { name: "Page 2", exact: true }).getAttribute("aria-current"), null);

  await pagination.getByRole("link", { name: "Next", exact: true }).click();
  await pagination.getByText("11–20 of 60", { exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/library?page=2");
  assert.equal(await pagination.getByRole("link", { name: "Page 2", exact: true }).getAttribute("aria-current"), "page");
  await page.getByRole("link", { name: /^Bulk rule 0011/ }).waitFor();

  await pagination.getByRole("link", { name: "Page 6", exact: true }).click();
  await pagination.getByText("51–60 of 60", { exact: true }).waitFor();
  assert.equal(await listedRows(page).count(), 10);
  assert.equal(await pagination.getByRole("link", { name: "Page 6", exact: true }).getAttribute("aria-current"), "page");

  await pagination.getByRole("link", { name: "Previous", exact: true }).click();
  await pagination.getByText("41–50 of 60", { exact: true }).waitFor();
  await page.goBack();
  await pagination.getByText("51–60 of 60", { exact: true }).waitFor();
});

test("a filter change returns to page 1", async (t) => {
  const page = await openConsole(t, identityFixture({ route: bulkRoute(bulkRules(60)) }),
    { initialHash: "#/library?page=2", viewport: { width: 1280, height: 900 } });
  const pagination = paginationOf(page);
  await pagination.getByText("11–20 of 60", { exact: true }).waitFor();
  await page.getByRole("radiogroup", { name: "Kind", exact: true }).getByRole("radio", { name: "Rules", exact: true }).check();
  await pagination.getByText("1–10 of 60", { exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/library?kind=rule");

  await page.goto(new URL("#/library?page=6", page.url()).href);
  await pagination.getByText("51–60 of 60", { exact: true }).waitFor();
  await page.getByRole("searchbox", { name: "Search library" }).fill("bulk");
  await pagination.getByText("1–10 of 60", { exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/library?q=bulk");
});

test("a deep link past the last page shows the last page", async (t) => {
  const page = await openConsole(t, identityFixture({ route: bulkRoute(bulkRules(60)) }),
    { initialHash: "#/library?page=9", viewport: { width: 1280, height: 900 } });
  const pagination = paginationOf(page);
  await pagination.getByText("51–60 of 60", { exact: true }).waitFor();
  assert.equal(await pagination.getByRole("link", { name: "Page 6", exact: true }).getAttribute("aria-current"), "page");
  assert.equal(await listedRows(page).count(), 10);
});

test("opening an item keeps the list on its page", async (t) => {
  const page = await openConsole(t, identityFixture({ route: bulkRoute(bulkRules(60)) }),
    { initialHash: "#/library?page=3", viewport: { width: 1440, height: 900 } });
  await page.getByRole("link", { name: /^Bulk rule 0030/ }).click();
  const pagination = paginationOf(page);
  await pagination.getByText("Page 3 of 6", { exact: true }).waitFor();
  assert.match(new URL(page.url()).hash, /^#\/library\/items\/rule%3Abulk%2Fr0030\?page=3$/);
  assert.equal(await page.getByRole("link", { name: /^Bulk rule 0030/ }).getAttribute("aria-current"), "page");
  assert.equal(await pagination.getByRole("link", { name: "Page 6", exact: true }).count(), 0, "the narrow list shows no number row");
  await pagination.getByRole("link", { name: "Next", exact: true }).click();
  await pagination.getByText("Page 4 of 6", { exact: true }).waitFor();
  assert.match(new URL(page.url()).hash, /^#\/library\/items\/rule%3Abulk%2Fr0030\?page=4$/);
  assert.equal(await page.getByRole("list", { name: "Library items" }).getByRole("listitem").count(), 10);
});

test("the pagination fits 320px", async (t) => {
  const page = await openConsole(t, identityFixture({ route: bulkRoute(bulkRules(300)) }),
    { initialHash: "#/library?page=15", viewport: { width: 320, height: 720 }, hasTouch: true });
  const pagination = paginationOf(page);
  await pagination.getByText("141–150 of 300", { exact: true }).waitFor();
  assert.equal(await pagination.getByRole("link", { name: "Page 30", exact: true }).count(), 1);
  assert.equal(await pagination.getByRole("link", { name: "Page 20", exact: true }).count(), 0, "gaps collapse to an ellipsis");
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${theme} reflow`);
    const range = pagination.getByText("141–150 of 300", { exact: true });
    assert.ok(await range.evaluate(contrastAgainstSurface, "color") >= 4.5, `${theme} range contrast`);
  }
});

test("more than 2,000 rows says to refine the search", async (t) => {
  const page = await openConsole(t, identityFixture({ route: bulkRoute(bulkRules(2100)) }), { viewport: { width: 1280, height: 900 } });
  await paginationOf(page).getByText("1–10 of 2000", { exact: true }).waitFor();
  await page.getByText("Showing the first 2,000. Refine the search to see the rest.", { exact: true }).waitFor();
  assert.equal(await paginationOf(page).getByRole("link", { name: "Page 200", exact: true }).count(), 1);
  assert.equal(await paginationOf(page).getByRole("link", { name: "Page 201", exact: true }).count(), 0);
});

test("Library empty search offers one Clear search", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/items") return false;
      reply(res, 200, { items: [], next: null });
      return true;
    },
  }), { initialHash: "#/library?q=zzzzqq" });
  await page.getByText("No standards match “zzzzqq”.", { exact: true }).waitFor();
  const empty = page.locator(".empty-state");
  assert.equal(await empty.getByRole("button", { name: "Clear search", exact: true }).count(), 1);
  assert.equal(await empty.getByRole("button").count(), 1, "one action in the empty state");
  assert.equal(await page.getByRole("button", { name: "Clear search", exact: true }).count(), 1,
    "the search field's own clear button steps aside for the empty state's");
  assert.equal(await page.getByRole("search").getByRole("button", { name: "Clear filters", exact: true }).count(), 0,
    "the toolbar Clear is hidden while the empty state offers its own");
  assert.equal(await empty.evaluate((node) => getComputedStyle(node).borderStyle !== "dashed" && node.querySelector("svg, img") === null),
    true, "no dashed frame and no illustration");
  await empty.getByRole("button", { name: "Clear search", exact: true }).click();
  await page.waitForURL(/#\/library$/);
});

test("Library emptied by the status filter alone offers one Clear filters", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/items") return false;
      // The server returns rows; only the console's status filter empties the list.
      reply(res, 200, { items: [{ key: "rule:a/approved", kind: "rule", id: "a/approved", summary: null, draftVersion: 1,
        approvedVersion: 1, etag: '"a"', draftAuthor: null, inReview: false }], next: null });
      return true;
    },
  }), { initialHash: "#/library?status=draft" });
  await page.getByText("No standards match these filters.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Clear filters", exact: true }).count(), 1, "one control named Clear filters");
  await page.locator(".empty-state").getByRole("button", { name: "Clear filters", exact: true }).click();
  await page.waitForURL(/#\/library$/);
  await page.getByRole("region", { name: "Library catalog" }).getByRole("link", { name: /^a\/approved / }).waitFor();
});


// Task 7 (L1, L2, I1-I8): one state strip and one pair of version columns tell draft and approved apart.
test("the Library list shows Approved and Draft columns, a quiet search and a right-aligned count", async (t) => {
  const row = (id, approvedVersion, draftVersion, inReview = false) => ({ key: `rule:${id}`, kind: "rule", id, summary: null,
    draftVersion, approvedVersion, etag: `"${id}"`, draftAuthor: null, inReview });
  const page = await openConsole(t, identityFixture({
    classificationEnabled: true,
    route(_req, res, url) {
      if (url.pathname === "/api/classification/labels") return reply(res, 200, { labels: [] }), true;
      if (url.pathname !== "/api/items") return false;
      reply(res, 200, { items: [row("a/both", 1, 2, true), row("b/draft-only", null, 1), row("c/approved", 3, 3)], next: null });
      return true;
    },
  }), { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const catalog = page.getByRole("region", { name: "Library catalog" });
  const both = catalog.getByRole("link", { name: "a/both Rule Approved v1 Draft v2 · in review", exact: true });
  const draftOnly = catalog.getByRole("link", { name: "b/draft-only Rule Not approved Draft v1", exact: true });
  const approvedOnly = catalog.getByRole("link", { name: "c/approved Rule Approved v3", exact: true });
  await both.waitFor();
  const heading = catalog.locator(".catalog-table-heading");
  await heading.getByText("Approved", { exact: true }).waitFor();
  await heading.getByText(/^Sorted by/).waitFor();
  const x = async (locator) => (await locator.boundingBox()).x;
  const approvedColumn = await x(heading.getByText("Approved", { exact: true }));
  const draftColumn = await x(heading.getByText("Draft", { exact: true }));
  for (const [link, approved] of [[both, "Approved v1"], [draftOnly, "Not approved"], [approvedOnly, "Approved v3"]]) {
    assert.ok(Math.abs(await x(link.getByText(approved, { exact: true })) - approvedColumn) <= 1, `${approved} sits under Approved`);
  }
  for (const [link, draft] of [[both, "Draft v2 · in review"], [draftOnly, "Draft v1"]]) {
    assert.ok(Math.abs(await x(link.getByText(draft, { exact: true })) - draftColumn) <= 1, `${draft} sits under Draft`);
  }

  const search = catalog.getByRole("searchbox", { name: "Search library", exact: true });
  assert.equal(await search.getAttribute("placeholder"), "Search");
  const label = await catalog.getByText("Search library", { exact: true }).boundingBox();
  assert.ok(label.width <= 1 && label.height <= 1, "the label is for assistive tech only");
  const status = catalog.locator(".catalog-result-status");
  assert.equal((await status.textContent()).replace(/\s/gu, " "), "3 standards");
  assert.equal(await status.evaluate((element) => getComputedStyle(element).textAlign), "end");

  // Narrow: Add filter shares the search row as an icon, and an empty label list says so without an Apply button.
  await page.setViewportSize({ width: 390, height: 844 });
  const addFilter = catalog.getByRole("button", { name: "Add filter", exact: true });
  const [searchBox, filterBox] = await Promise.all([search.boundingBox(), addFilter.boundingBox()]);
  assert.ok(Math.abs(searchBox.y + searchBox.height / 2 - (filterBox.y + filterBox.height / 2)) <= 2, "Add filter is on the search row");
  assert.ok(filterBox.width <= 48, "Add filter is icon-only at 390");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await addFilter.click();
  const picker = page.getByRole("dialog", { name: "Add filter", exact: true });
  await picker.getByText("No labels yet. An admin can add them in Classification.", { exact: true }).waitFor();
  assert.equal(await picker.getByRole("button", { name: "Apply filters" }).count(), 0);
});

test("an item page tells draft and approved apart in one strip under the title", async (t) => {
  const draft = { ...ruleItem, body: "Test missing, empty and final pages." };
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== ruleUrl) return false;
      reply(res, 200, { ...ruleDetail(2, draft), review: { changeId: "c-1", version: 2 } });
      return true;
    },
  }), { viewport: { width: 1280, height: 900 }, initialHash: `#/library/items/${encodeURIComponent(ruleKey)}` });
  const detail = page.getByRole("region", { name: "Item detail" });
  const title = detail.getByRole("heading", { level: 1, name: ruleItem.summary });
  await title.waitFor();
  const approved = detail.locator(".state-cell[data-side=approved]");
  const proposed = detail.locator(".state-cell[data-side=proposed]");
  await approved.getByRole("heading", { name: "Reaching agents today" }).waitFor();
  assert.ok((await approved.boundingBox()).y > (await title.boundingBox()).y, "the strip sits under the title");
  await approved.getByText("Approved v1", { exact: true }).waitFor();
  assert.equal(await approved.getByRole("link", { name: "View approved text" }).getAttribute("href"),
    `#/library/items/${encodeURIComponent(ruleKey)}/versions/1`);
  await proposed.getByText("Draft v2 · in review", { exact: true }).waitFor();
  assert.equal(await proposed.getByRole("link", { name: "Open the Change" }).getAttribute("href"), "#/changes/c-1");
  await proposed.getByText("Changes: Body", { exact: true }).waitFor();
  await proposed.getByRole("link", { name: "Preview where this applies" }).waitFor();
  await detail.getByRole("status").getByText("Approved v1", { exact: true }).waitFor();
  assert.equal(await detail.locator(".notice.warning").count(), 0, "no amber notice");
  assert.equal(await detail.getByRole("link", { name: "In review", exact: true }).count(), 0);
  assert.equal(await detail.locator(".detail-badges").count(), 0, "no header chips");
  assert.equal(await detail.getByText(/Changed from approved/).count(), 0);

  const tabs = detail.getByRole("tablist", { name: "Editor mode" });
  assert.deepEqual(await tabs.getByRole("tab").allTextContents(), ["Content", "Details", "Scope", "JSON"]);
  assert.equal(await tabs.locator("svg").count(), 0, "tabs carry no icons");
  assert.equal(await detail.getByRole("heading", { name: "Rule content" }).count(), 0, "no heading repeats the tab");
  await detail.getByText("Saving doesn’t publish.", { exact: true }).waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  for (const tab of await tabs.getByRole("tab").all()) {
    assert.equal(await tab.evaluate((element) => getComputedStyle(element).fontSize), "14px");
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  const history = detail.getByRole("button", { name: "Version history (2)" });
  await history.click();
  await detail.getByRole("region", { name: "Version history" }).waitFor();
  assert.equal(await history.getAttribute("aria-expanded"), "true");
  assert.equal(await detail.getByLabel("Body", { exact: true }).count(), 0);
  await tabs.getByRole("tab", { name: "Content, has changes", exact: true }).click();
  await detail.getByLabel("Body", { exact: true }).waitFor();
});

test("a Project draft groups its fields as Identity, Commands and Git workflow", async (t) => {
  const page = await openConsole(t, identityFixture(), { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("radiogroup", { name: "What are you drafting?" }).getByRole("radio", { name: "Project", exact: true }).check();
  const editor = page.getByRole("form", { name: "Project editor", exact: true });
  const tabs = editor.getByRole("tablist", { name: "Editor mode" });
  await tabs.waitFor();
  assert.deepEqual(await tabs.getByRole("tab").allTextContents(), ["Identity", "Commands", "Git workflow", "JSON"]);
  await editor.getByRole("textbox", { name: "Root globs" }).waitFor();
  assert.equal(await editor.getByRole("textbox", { name: "Test command" }).count(), 0);
  await tabs.getByRole("tab", { name: "Commands", exact: true }).click();
  await editor.getByRole("textbox", { name: "Test command" }).waitFor();
  await tabs.getByRole("tab", { name: "Git workflow", exact: true }).click();
  await editor.getByRole("combobox", { name: "Git model" }).waitFor();
});

test("a version page is titled by the item and says which version it is", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname === ruleUrl) reply(res, 200, ruleDetail(2, { ...ruleItem, summary: "Current draft summary" }));
      else if (url.pathname === `${ruleUrl}/versions/1`) reply(res, 200, { ...version(1), digest: "aa11bb22cc33" });
      else if (url.pathname === `${ruleUrl}/versions/2`) reply(res, 200, { ...version(2, { ...ruleItem, summary: "Current draft summary" }) });
      else return false;
      return true;
    },
  }), { viewport: { width: 1280, height: 900 }, initialHash: `#/library/items/${encodeURIComponent(ruleKey)}/versions/1` });
  const detail = page.getByRole("region", { name: "Item detail" });
  await detail.getByRole("heading", { level: 1, name: ruleItem.summary, exact: true }).waitFor();
  const kicker = detail.locator(".detail-kicker");
  await kicker.getByText("Version 1", { exact: true }).waitFor();
  await kicker.getByText("Approved v1", { exact: true }).waitFor();
  await kicker.getByText("Reaching agents today", { exact: true }).waitFor();
  assert.equal(await detail.getByRole("link", { name: /^View approved v/ }).count(), 0);
  assert.equal(await detail.getByText("2099-12-01", { exact: true }).count(), 0, "Review by is a readable date");

  await page.goto(new URL(`#/library/items/${encodeURIComponent(ruleKey)}/versions/2`, page.url()).href);
  await detail.getByRole("heading", { level: 1, name: "Current draft summary", exact: true }).waitFor();
  await kicker.getByText("Draft v2", { exact: true }).waitFor();
  await kicker.getByText("Proposed", { exact: true }).waitFor();
  assert.equal(await detail.getByRole("link", { name: "View approved v1", exact: true }).getAttribute("href"),
    `#/library/items/${encodeURIComponent(ruleKey)}/versions/1`);
});

test("the Library is the page name, its old address redirects, and it pages 10 at a time", async (t) => {
  const page = await openConsole(t, identityFixture({ route: bulkRoute(bulkRules(12)) }), { initialHash: "#/standards?kind=rule", viewport: { width: 1280, height: 900 } });
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/library?kind=rule", "the old address is replaced");
  assert.equal(await page.title(), "Library | Muster");
  const link = page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Library", exact: true });
  assert.equal(await link.getAttribute("aria-current"), "page");
  const pagination = paginationOf(page);
  await pagination.getByText("1–10 of 12", { exact: true }).waitFor();
  assert.equal(await listedRows(page).count(), 10);
  await pagination.getByRole("link", { name: "Next", exact: true }).click();
  await pagination.getByText("11–12 of 12", { exact: true }).waitFor();
  assert.equal(await listedRows(page).count(), 2);
});
