import assert from "node:assert/strict";
import { test } from "node:test";
import { contrastAgainstSurface } from "./contrast.mjs";
import { reply, body, openConsole, identityFixture, endDemoSession } from "./harness.mjs";
import { ruleKey, ruleItem, createdAt, changeId, changeUrl, openChange } from "./fixtures.mjs";

test("the review diff marks text changes by field and keeps the full escaped source available", async (t) => {
  const { items, ...summary } = openChange;
  const [proposal] = items;
  const unsafe = "<em>New text\u202e\u0600</em>\n  Keep spaces.\t";
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname === "/api/changes") {
        reply(res, 200, { changes: [summary] });
      } else if (url.pathname === changeUrl) {
        reply(res, 200, { ...summary, items: [{ ...proposal, after: { ...proposal.after, body: unsafe } }] });
      } else return false;
      return true;
    },
  }));
  await page.getByRole("link", { name: "Changes", exact: true }).click();
  await page.getByRole("link", { name: openChange.title }).click();
  const summaryDiff = page.getByRole("region", { name: "Summary", exact: true });
  const bodyDiff = page.getByRole("region", { name: "Body", exact: true });
  await summaryDiff.getByText("Added", { exact: true }).waitFor();
  assert.match(await summaryDiff.innerText(), /Check Added missing page bounds/);
  assert.match(await bodyDiff.innerText(), /Removed Test missing and empty pages\./);
  assert.match(await bodyDiff.innerText(), /<em>New text\\u202E\\u0600<\/em>/);
  assert.equal(await bodyDiff.locator("em").count(), 0);
  assert.doesNotMatch(await bodyDiff.innerText(), /\u202e|\u0600/u);

  const beforeSource = page.getByRole("region", { name: "Full approved source", exact: true });
  const afterSource = page.getByRole("region", { name: "Full proposed source", exact: true });
  assert.equal(await afterSource.isVisible(), false);
  await page.getByText("Show full source", { exact: true }).click();
  await afterSource.waitFor();
  assert.match(await beforeSource.innerText(), /"body": "Test missing and empty pages\."/);
  assert.match(await afterSource.innerText(), /"body": "<em>New text\\u202E\\u0600<\/em>\\n  Keep spaces\.\\t"/);
  assert.match(await afterSource.innerText(), /"owner": "member@example.test"/, "unchanged fields are in the full source");
  assert.equal(await afterSource.locator("em").count(), 0);
  assert.doesNotMatch(await afterSource.innerText(), /\u202e|\u0600/u);
  await beforeSource.focus();
  await page.keyboard.press("Tab");
  assert.equal(await afterSource.evaluate((element) => element === document.activeElement), true);
});

test("the review diff distinguishes a tab from a literal escape", async (t) => {
  const [proposal] = openChange.items;
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== changeUrl) return false;
      reply(res, 200, { ...openChange, items: [{ ...proposal,
        before: { ...proposal.before, body: "Before\tAfter" },
        after: { ...proposal.after, body: String.raw`Before\u0009After` },
      }] });
      return true;
    },
  }));
  await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
  const bodyDiff = page.getByRole("region", { name: "Body", exact: true });
  const displayed = await bodyDiff.innerText();
  assert.ok(displayed.includes(String.raw`Removed Before\u0009After`));
  assert.ok(displayed.includes(String.raw`Added Before\\u0009After`), "a literal backslash stays distinguishable");
  await page.getByText("Show full source", { exact: true }).click();
  for (const [label, expected] of [
    ["Full approved source", String.raw`"body": "Before\tAfter"`],
    ["Full proposed source", String.raw`"body": "Before\\u0009After"`],
  ]) {
    assert.ok((await page.getByRole("region", { name: label, exact: true }).innerText()).includes(expected));
  }
});

test("the review diff marks list entries and keeps changed order visible", async (t) => {
  const [proposal] = openChange.items;
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== changeUrl) return false;
      reply(res, 200, { ...openChange, items: [{ ...proposal,
        before: { ...proposal.before, when: { paths: ["test/**", "legacy/**", "docs/**", "docs/**"] } },
        after: { ...proposal.after, when: { paths: ["docs/**", "test/**", "api/**"] } },
      }] });
      return true;
    },
  }));
  await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
  const paths = page.getByRole("region", { name: "Scope · Paths", exact: true });
  await paths.getByText("Order changed.", { exact: true }).waitFor();
  const lists = paths.getByRole("list");
  assert.deepEqual(await lists.nth(0).getByRole("listitem").allTextContents(),
    ["test/**", "Removed legacy/**", "docs/**", "Removed docs/**"]);
  assert.deepEqual(await lists.nth(1).getByRole("listitem").allTextContents(), ["docs/**", "test/**", "Added api/**"]);
});

test("the review diff marks an empty list that was added or removed", async (t) => {
  const [proposal] = openChange.items;
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== changeUrl) return false;
      reply(res, 200, { ...openChange, items: [{ ...proposal,
        before: { ...proposal.before, when: { stacks: [] } },
        after: { ...proposal.after, when: { projects: [] } },
      }] });
      return true;
    },
  }));
  await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
  const stacks = page.getByRole("region", { name: "Scope · Stacks", exact: true });
  const projects = page.getByRole("region", { name: "Scope · Projects", exact: true });
  await stacks.getByText("Removed Empty list.", { exact: true }).waitFor();
  await projects.getByText("Added Empty list.", { exact: true }).waitFor();
});

test("the review diff aligns duplicate list entries without inventing a reorder", async (t) => {
  const [proposal] = openChange.items;
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== changeUrl) return false;
      reply(res, 200, { ...openChange, items: [{ ...proposal,
        before: { ...proposal.before, when: { paths: ["a/**", "b/**"], stacks: ["b", "a", "b"], projects: ["a", "a", "b"] } },
        after: { ...proposal.after, when: { paths: ["b/**", "a/**", "b/**"], stacks: ["a", "b"], projects: ["b", "a", "b"] } },
      }] });
      return true;
    },
  }));
  await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
  for (const [label, before, after] of [
    ["Paths", ["a/**", "b/**"], ["Added b/**", "a/**", "b/**"]],
    ["Stacks", ["Removed b", "a", "b"], ["a", "b"]],
    ["Projects", ["a", "Removed a", "b"], ["Added b", "a", "b"]],
  ]) {
    const field = page.getByRole("region", { name: `Scope · ${label}`, exact: true });
    const lists = field.getByRole("list");
    await lists.nth(1).waitFor();
    assert.equal(await field.getByText("Order changed.", { exact: true }).count(), 0, label);
    assert.deepEqual(await lists.nth(0).getByRole("listitem").allTextContents(), before);
    assert.deepEqual(await lists.nth(1).getByRole("listitem").allTextContents(), after);
  }
});

test("the review diff distinguishes new and unchanged items and offers full source for both", async (t) => {
  const newRule = { ...ruleItem, id: "paging/new" };
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== changeUrl) return false;
      reply(res, 200, { ...openChange, items: [
        { key: "rule:paging/new", version: 1, before: null, after: newRule },
        { key: ruleKey, version: 2, before: ruleItem, after: ruleItem },
      ] });
      return true;
    },
  }));
  await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
  const newItem = page.getByRole("region", { name: "rule:paging/new · v1", exact: true });
  const unchanged = page.getByRole("region", { name: "rule:paging/orders · v2", exact: true });
  await newItem.getByText("New in this Change", { exact: true }).waitFor();
  await newItem.getByText("No approved version yet. Everything below is proposed.", { exact: true }).waitFor();
  // A new item reads as one record: the summary as its heading, the body as text, then every other field once.
  await newItem.getByRole("heading", { name: newRule.summary, exact: true }).waitFor();
  await newItem.getByText(newRule.body, { exact: true }).waitFor();
  const fields = await newItem.locator("dl").innerText();
  for (const [term, value] of [["Level", "Should"], ["Applies to", "every task and file"], ["Owner", newRule.owner],
    ["Review by", newRule.review_by], ["ID", newRule.id]]) {
    assert.ok(fields.includes(`${term}\n${value}`), `the new item shows ${term}`);
  }
  assert.equal(await newItem.getByText("Added", { exact: true }).count(), 0, "a new item is marked once, not per field");
  assert.equal(await newItem.getByRole("heading", { name: "After · proposed", exact: true }).count(), 0);
  await unchanged.getByText("No authored fields changed.", { exact: true }).waitFor();
  assert.equal(await unchanged.getByRole("region", { name: "Summary", exact: true }).count(), 0);

  for (const [item, id] of [[newItem, "paging/new"], [unchanged, "paging/orders"]]) {
    await item.getByText("Show full source", { exact: true }).click();
    assert.ok((await item.getByRole("region", { name: "Full proposed source", exact: true }).innerText()).includes(`"id": "${id}"`));
  }
  assert.equal(await newItem.getByRole("region", { name: "Full approved source", exact: true }).count(), 0);
  await unchanged.getByRole("region", { name: "Full approved source", exact: true }).waitFor();
});

test("review diffs keep each field's before and after together at narrow and desktop widths", async (t) => {
  const [proposal] = openChange.items;
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== changeUrl) return false;
      reply(res, 200, { ...openChange, items: [{ ...proposal, after: { ...proposal.after, body: "longword".repeat(40) } }] });
      return true;
    },
  }));
  await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
  const summary = page.getByRole("region", { name: "Summary", exact: true });
  const bodyDiff = page.getByRole("region", { name: "Body", exact: true });
  const before = summary.getByRole("heading", { name: "Before · approved", exact: true });
  const after = summary.getByRole("heading", { name: "After · proposed", exact: true });
  // Each side keeps its own heading; measure the value pane that heading names.
  const beforePane = before.locator("xpath=..");
  const afterPane = after.locator("xpath=..");
  const columns = summary.locator("xpath=..").locator(".diff-columns > span");
  await after.waitFor();
  for (const theme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: theme });
    await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
    for (const width of [320, 360, 1024, 1440]) {
      await page.setViewportSize({ width, height: 820 });
      await page.evaluate(() => document.fonts.ready);
      const [label, first, second, nextField] = await Promise.all([summary.getByRole("heading", { name: "Summary", exact: true }).boundingBox(),
        beforePane.boundingBox(), afterPane.boundingBox(), bodyDiff.boundingBox()]);
      assert.ok(label && first && second && nextField && second.y + second.height <= nextField.y, `paired values at ${width}px`);
      assert.ok(width === 1440 ? first.x + first.width <= second.x : first.y + first.height <= second.y,
        `paired values ${width === 1440 ? "side by side" : "stacked"} at ${width}px`);
      if (width === 1440) {
        assert.ok(label.x + label.width <= first.x, "the field label sits in its own column beside the values");
        const [headBefore, headAfter] = await Promise.all([columns.nth(1).boundingBox(), columns.nth(2).boundingBox()]);
        assert.ok(headBefore && headAfter && Math.abs(headBefore.x - first.x) < 1 && Math.abs(headAfter.x - second.x) < 1 &&
          headBefore.y + headBefore.height <= first.y, "one column header names the before and after sides");
      } else {
        assert.ok(await before.isVisible() && (await before.boundingBox()).width > 1, `each side is labelled at ${width}px`);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no page overflow at ${width}px`);
    }
    for (const marker of ["Removed", "Added"]) {
      assert.ok(await bodyDiff.getByText(marker, { exact: true }).evaluate(contrastAgainstSurface, "color") >= 4.5,
        `${marker} label has text contrast in ${theme}`);
    }
  }
});

test("approval confirmation describes workspace approval and mentions MCP only when available", async (t) => {
  for (const mcpConnect of [false, true]) {
    await t.test(mcpConnect ? "MCP enabled" : "authoring only", async (t) => {
      const page = await openConsole(t, identityFixture({
        persona: "maintainer", mcpConnect,
        route(_req, res, url) {
          if (url.pathname !== changeUrl) return false;
          reply(res, 200, openChange);
          return true;
        },
      }));
      await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
      await page.getByRole("button", { name: "Approve", exact: true }).press("Enter");
      const confirmation = await page.getByRole("alertdialog", { name: "Approve this change?", exact: true }).innerText();
      assert.equal(/\bMCP\b/.test(confirmation), mcpConnect);
      assert.match(confirmation, /become the approved standards in this workspace/);
      assert.match(confirmation, /does not deploy or update agent configuration/);
    });
  }
});

test("the author cannot approve their change, but a different reviewer can approve it with a note", async (t) => {
  const secondRule = { ...ruleItem, id: "paging/limits" };
  let change = { ...openChange, author: "maintainer@example.test", items: [
    ...openChange.items, { key: "rule:paging/limits", version: 3, before: secondRule, after: secondRule },
  ] };
  let reviewRequests = 0;
  const page = await openConsole(t, identityFixture({
    persona: null, devSignIn: true,
    async route(req, res, url, role) {
      if (!role) return false;
      if (url.pathname === "/api/changes") {
        const { items: _items, ...summary } = change;
        reply(res, 200, { changes: [summary] });
      } else if (url.pathname === changeUrl) {
        reply(res, 200, change);
      } else if (url.pathname === `${changeUrl}/review` && req.method === "POST") {
        reviewRequests += 1;
        const review = await body(req);
        if (role !== "admin" || review.decision !== "approve" || review.note !== "The Rule reads clearly.") {
          reply(res, 403, { error: "review_not_allowed" });
        } else {
          change = { ...change, status: "approved", reviewer: "admin@example.test", note: review.note };
          reply(res, 200, change);
        }
      } else return false;
      return true;
    },
  }));
  await page.getByRole("button", { name: "Continue as maintainer" }).click();
  await page.getByRole("link", { name: "Changes", exact: true }).click();
  await page.getByRole("link", { name: openChange.title }).click();
  await page.getByText("You cannot review a change you submitted.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Approve", exact: true }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Reject", exact: true }).count(), 0);
  await endDemoSession(page);
  await page.getByRole("button", { name: "Continue as admin" }).click();
  const detailUrl = page.url();
  const review = page.getByRole("region", { name: "Review", exact: true });
  const jump = page.getByRole("link", { name: "Go to review actions", exact: true });
  const diff = page.getByRole("region", { name: "Summary", exact: true });
  await review.getByRole("button", { name: "Approve", exact: true }).waitFor();
  const [diffBox, reviewBox] = await Promise.all([diff.boundingBox(), review.boundingBox()]);
  assert.ok(diffBox && reviewBox && diffBox.x + diffBox.width <= reviewBox.x, "the review sits beside the diffs when wide");
  assert.equal(await jump.isVisible(), false, "no jump is needed while the review is beside the diffs");
  assert.ok(await diff.evaluate((element) => {
    const decision = document.getElementById("review-heading");
    return !!(element.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING);
  }), "the diff should precede the review in reading order");
  await page.setViewportSize({ width: 1024, height: 720 });
  await jump.click();
  assert.equal(await page.evaluate(() => document.activeElement?.id), "review-heading");
  assert.equal(page.url(), detailUrl);
  assert.equal(reviewRequests, 0);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole("textbox", { name: "Review note" }).fill("The Rule reads clearly.");
  for (const [decision, consequence] of [
    ["Reject", "The change closes without changing any approved version."],
    ["Approve", "This does not deploy or update agent configuration."],
  ]) {
    const trigger = page.getByRole("button", { name: decision, exact: true });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("alertdialog", { name: `${decision} this change?`, exact: true });
    await dialog.getByText(openChange.title, { exact: true }).waitFor();
    await dialog.getByText("2 submitted versions", { exact: true }).waitFor();
    await dialog.getByText(consequence, { exact: false }).waitFor();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).and(page.locator(":focus")).waitFor();
    assert.ok(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth), "decision context reflows");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await trigger.and(page.locator(":focus")).waitFor();
    assert.equal(reviewRequests, 0);
  }
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  const confirmation = page.getByRole("alertdialog", { name: "Approve this change?", exact: true });
  await approve.click();
  await confirmation.getByRole("button", { name: "Confirm approval", exact: true }).click();
  await review.getByText("Approved", { exact: true }).waitFor();
  // The outcome is announced once, by the toast; the lasting note in the review panel takes focus.
  await page.getByRole("status", { name: "Notifications" }).getByText("Approval recorded", { exact: true }).waitFor();
  await page.getByRole("note").filter({ hasText: "Approval recorded." }).and(page.locator(":focus")).waitFor();
  assert.equal(reviewRequests, 1);
  await page.getByText(/Review note: The Rule reads clearly/).waitFor();
  await page.getByText(/It does not deploy or update agent configuration/).waitFor();
});

test("the Changes table filters by status and fits the narrow viewport", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      const author = "member@example.test";
      reply(res, 200, { changes: [
        { id: "approved-demo", title: "Publish project and role guidance", status: "approved", author, reviewer: "admin@example.test", createdAt },
        { id: "approved-api", title: "Establish shared API conventions", status: "approved", author, reviewer: "admin@example.test", createdAt },
        { id: "open-demo", title: "Clarify tag matching", status: "open", author, reviewer: null, createdAt },
        { id: "open-ui", title: "Document UI loading states", status: "open", author, reviewer: null, createdAt },
        { id: "rejected-demo", title: "Add examples for review guidance", status: "rejected", author, reviewer: "admin@example.test", createdAt },
      ] });
      return true;
    },
  }));
  await page.getByRole("link", { name: "Changes", exact: true }).click();
  const table = page.getByRole("table", { name: "Submitted changes" });
  const approved = table.getByRole("link", { name: "Publish project and role guidance", exact: true });
  await approved.waitFor();
  await table.getByRole("link", { name: "Add examples for review guidance", exact: true }).waitFor();
  // A row is one click target: its title link stretches over the row, and the title stands out by weight, not color.
  const opensFromStatus = await table.getByRole("row")
    .filter({ has: page.getByRole("link", { name: "Publish project and role guidance", exact: true }) }).getByRole("cell").first().evaluate((cell) => {
    const box = cell.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest("a")?.textContent;
  });
  assert.equal(opensFromStatus, "Publish project and role guidance", "any point of a row opens its change");
  assert.ok(Number(await approved.evaluate((element) => getComputedStyle(element).fontWeight)) >= 600,
    "change titles are identifiable without using color or hovering");
  const filters = page.getByRole("radiogroup", { name: "Filter changes by status", exact: true });
  for (const name of ["All 5", "Open 2", "Approved 2", "Rejected 1"]) {
    assert.equal(await filters.getByRole("radio", { name, exact: true }).count(), 1, "filter names include the visible count");
  }
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => document.fonts.ready);
    for (const title of ["Publish project and role guidance", "Add examples for review guidance"]) {
      const badge = table.getByRole("row").filter({ has: page.getByRole("link", { name: title, exact: true }) })
        .getByRole("cell").locator("[data-slot='badge']");
      const lineCount = await badge.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getClientRects().length;
      });
      assert.equal(lineCount, 1, `Status for "${title}" must fit on one line at ${width}px`);
    }
    assert.equal(await table.evaluate((element) => {
      const scroller = element.parentElement;
      return scroller.scrollWidth === scroller.clientWidth;
    }), true, `Changes table must fit at ${width}px`);
  }
  const open = filters.getByRole("radio", { name: "Open 2", exact: true });
  await open.click();
  await open.and(page.locator('[aria-checked="true"]')).waitFor();
  await table.getByRole("link", { name: "Clarify tag matching", exact: true }).waitFor();
  assert.equal(await approved.count(), 0);
  await page.setViewportSize({ width: 320, height: 640 });
  await table.getByRole("rowheader").filter({ hasText: "Clarify tag matching" }).getByText(/member@example\.test/).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("the Changes queue keeps its status through detail links, workspace navigation and browser history", async (t) => {
  const { items: _items, ...openSummary } = openChange;
  const approved = { ...openSummary, id: "approved-demo", title: "Publish the Rule", status: "approved" };
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname === "/api/changes") {
        reply(res, 200, { changes: [openSummary, approved] });
      } else if (url.pathname === changeUrl) {
        reply(res, 200, openChange);
      } else return false;
      return true;
    },
  }));
  const base = page.url().split("#")[0];
  const all = page.getByRole("radio", { name: "All 2", exact: true });
  const open = page.getByRole("radio", { name: "Open 1", exact: true });
  const change = page.getByRole("link", { name: openChange.title, exact: true });
  const approvedChange = page.getByRole("link", { name: approved.title, exact: true });
  const back = page.getByRole("link", { name: "Back to changes", exact: true });
  const queue = page.getByRole("navigation", { name: "Workspace", exact: true }).getByRole("link", { name: "Changes", exact: true });

  await queue.click();
  await approvedChange.waitFor();
  await open.click();
  await page.waitForURL(`${base}#/changes?status=open`);
  await open.and(page.locator('[aria-checked="true"]')).waitFor();
  assert.equal(await approvedChange.count(), 0);

  await page.goBack();
  await all.and(page.locator('[aria-checked="true"]')).waitFor();
  await approvedChange.waitFor();
  await page.goForward();
  await open.and(page.locator('[aria-checked="true"]')).waitFor();
  await change.click();
  await page.waitForURL(`${base}#/changes/${changeId}?status=open`);
  await page.getByRole("heading", { name: openChange.title, exact: true }).waitFor();
  await back.focus();
  await page.evaluate((id) => { location.hash = `#/changes/${id}?status=approved`; }, changeId);
  await back.and(page.locator('[href="#/changes?status=approved"]:focus')).waitFor();
  await queue.and(page.locator('[href="#/changes?status=approved"]')).waitFor();
  await page.goBack();
  await back.and(page.locator('[href="#/changes?status=open"]:focus')).waitFor();
  await queue.and(page.locator('[href="#/changes?status=open"]')).waitFor();
  await back.click();
  await open.and(page.locator('[aria-checked="true"]')).waitFor();
  assert.equal(await approvedChange.count(), 0);
  await page.goBack();
  await back.waitFor();
  assert.equal(await back.getAttribute("href"), "#/changes?status=open");
  await page.goForward();
  await open.and(page.locator('[aria-checked="true"]')).waitFor();

  await page.goBack();
  await back.waitFor();
  await queue.click();
  assert.equal(new URL(page.url()).hash, "#/changes?status=open");
  await open.and(page.locator('[aria-checked="true"]')).waitFor();
  assert.equal(await approvedChange.count(), 0);

  for (const suffix of ["", "?status=unknown"]) {
    await page.goto(`${base}#/changes/${changeId}${suffix}`);
    await back.click();
    await all.and(page.locator('[aria-checked="true"]')).waitFor();
    assert.equal(new URL(page.url()).hash, "#/changes");
    await approvedChange.waitFor();
  }
});
