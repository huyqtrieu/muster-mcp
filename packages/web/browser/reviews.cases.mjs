import assert from "node:assert/strict";
import { test } from "node:test";
import { contrastAgainstSurface } from "./contrast.mjs";
import { changePage, reply, body, openConsole, identityFixture, endDemoSession } from "./harness.mjs";
import { ruleKey, ruleItem, createdAt, changeId, changeUrl, openChange } from "./fixtures.mjs";

test("the review diff marks text changes by field and keeps the full escaped source available", async (t) => {
  const { items, ...summary } = openChange;
  const [proposal] = items;
  const unsafe = "<em>New text\u202e\u0600</em>\n  Keep spaces.\t";
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname === "/api/changes") {
        reply(res, 200, changePage([summary], url));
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
  // The Removed and Added labels are read aloud only, so they sit between the words without a visible gap.
  assert.match(await summaryDiff.innerText(), /Check\s+Added\s+missing page bounds/);
  assert.match(await bodyDiff.innerText(), /Removed\s+Test missing and empty pages\./);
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
  const displayed = (await bodyDiff.innerText()).replace(/\s+/g, " ");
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
    ["Review by", "Dec 1, 2099"], ["ID", newRule.id]]) {
    assert.ok(fields.includes(`${term}\n${value}`), `the new item shows ${term}`);
  }
  assert.equal(await newItem.getByText("Added", { exact: true }).count(), 0, "a new item is marked once, not per field");
  assert.equal(await newItem.getByRole("heading", { name: /^Proposed v/ }).count(), 0);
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
  const before = summary.getByRole("heading", { name: "Approved v1", exact: true });
  const after = summary.getByRole("heading", { name: "Proposed v2", exact: true });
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
        reply(res, 200, changePage([summary], url));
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
  await page.getByText("You cannot review a change you submitted. Ask another maintainer or admin to review it.", { exact: true }).waitFor();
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
  await page.locator("[data-slot='badge']").filter({ hasText: /^Approved$/ }).waitFor();
  // The outcome is announced once, by the toast; the lasting note in the review panel takes focus.
  await page.getByRole("status", { name: "Notifications" }).getByText("Approval recorded", { exact: true }).waitFor();
  await page.getByRole("note").filter({ hasText: "Approval recorded." }).and(page.locator(":focus")).waitFor();
  assert.equal(reviewRequests, 1);
  await page.getByText(/Review note: The Rule reads clearly/).waitFor();
  await page.getByText(/It does not deploy or update agent configuration/).waitFor();
});

test("after a decision the reviewer can go on to the oldest open Change they can review", async (t) => {
  const summary = ({ items: _items, ...rest }) => rest;
  const later = (id, title, author, status, day) => ({ ...summary(openChange), id, title, author, status,
    createdAt: new Date(Date.UTC(2026, 7, day)).toISOString() });
  let list = [
    summary(openChange),
    later("own-open", "Mine, waiting on someone else", "admin@example.test", "open", 2),
    later("next-open", "Next in the queue", "member@example.test", "open", 5),
    later("last-open", "Last in the queue", "member@example.test", "open", 9),
    later("done", "Already decided", "member@example.test", "approved", 1),
  ];
  const page = await openConsole(t, identityFixture({
    persona: "admin",
    async route(req, res, url) {
      if (url.pathname === "/api/changes") return reply(res, 200, changePage(list, url)), true;
      if (url.pathname === changeUrl) return reply(res, 200, { ...openChange, status: list[0].status }), true;
      if (url.pathname === `${changeUrl}/review` && req.method === "POST") {
        list = [{ ...list[0], status: "approved", reviewer: "admin@example.test" }, ...list.slice(1)];
        return reply(res, 200, { ...openChange, status: "approved", reviewer: "admin@example.test" }), true;
      }
      return false;
    },
  }));
  await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
  assert.equal(await page.getByRole("link", { name: "Next open change", exact: true }).count(), 0, "not before a decision");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Approve this change?", exact: true })
    .getByRole("button", { name: "Confirm approval", exact: true }).click();
  const next = page.getByRole("link", { name: "Next open change", exact: true });
  await next.waitFor();
  assert.equal(await next.getAttribute("href"), "#/changes/next-open?status=open", "the oldest open Change that is not their own");
});

test("the Changes table filters by status and fits the narrow viewport", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      const author = "member@example.test";
      reply(res, 200, changePage([
        { id: "approved-demo", title: "Publish project and role guidance", status: "approved", author, reviewer: "admin@example.test", createdAt },
        { id: "approved-api", title: "Establish shared API conventions", status: "approved", author, reviewer: "admin@example.test", createdAt },
        { id: "open-demo", title: "Clarify tag matching", status: "open", author, reviewer: null, createdAt },
        { id: "open-ui", title: "Document UI loading states", status: "open", author, reviewer: null, createdAt },
        { id: "rejected-demo", title: "Add examples for review guidance", status: "rejected", author, reviewer: "admin@example.test", createdAt },
      ], url));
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

const manyChanges = (count, status = "open") => Array.from({ length: count }, (_, index) => ({
  id: `change-${index + 1}`, title: `Change number ${index + 1}`, status, author: "member@example.test",
  reviewer: status === "open" ? null : "admin@example.test", note: null, createdAt,
}));

test("the Changes queue pages 10 at a time and keeps status counts", async (t) => {
  const changes = [...manyChanges(40), ...manyChanges(5, "approved").map((change) => ({ ...change, id: `done-${change.id}`, title: `Done ${change.title}` }))];
  const requests = [];
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      requests.push(url.search);
      reply(res, 200, changePage(changes, url));
      return true;
    },
  }));
  const base = page.url().split("#")[0];
  await page.getByRole("link", { name: "Changes", exact: true }).click();
  const table = page.getByRole("table", { name: "Submitted changes" });
  await table.getByRole("link", { name: "Change number 1", exact: true }).waitFor();
  assert.equal(await table.getByRole("row").count(), 11, "a header and 10 rows");
  assert.ok(requests.includes("?limit=10&offset=0"), requests.join(" "));
  const pagination = page.getByRole("navigation", { name: "Pagination", exact: true });
  await pagination.getByText("1–10 of 45", { exact: true }).waitFor();
  for (const name of ["All 45", "Open 40", "Approved 5", "Rejected 0"]) {
    assert.equal(await page.getByRole("radio", { name, exact: true }).count(), 1, name);
  }
  await pagination.getByRole("link", { name: "Page 2", exact: true }).click();
  await page.waitForURL(`${base}#/changes?page=2`);
  await pagination.getByText("11–20 of 45", { exact: true }).waitFor();
  await table.getByRole("link", { name: "Change number 11", exact: true }).waitFor();
  assert.ok(requests.includes("?limit=10&offset=10"), requests.join(" "));
  assert.equal(await table.getByRole("row").count(), 11);
  assert.equal(await page.getByRole("radio", { name: "Open 40", exact: true }).count(), 1, "counts stay for the whole queue");
  await page.getByRole("radio", { name: "Open 40", exact: true }).click();
  await page.waitForURL(`${base}#/changes?status=open`);
  await pagination.getByText("1–10 of 40", { exact: true }).waitFor();
  assert.ok(requests.includes("?limit=10&offset=0&status=open"), requests.join(" "));
  await pagination.getByRole("link", { name: "Next", exact: true }).click();
  await page.waitForURL(`${base}#/changes?status=open&page=2`);
  await table.getByRole("link", { name: "Change number 11", exact: true }).click();
  await page.waitForURL(`${base}#/changes/change-11?status=open&page=2`);
  assert.equal(await page.getByRole("link", { name: "Back to changes", exact: true }).getAttribute("href"), "#/changes?status=open&page=2");
});

test("the All tab lists open Changes first even when reviewed ones are newer", async (t) => {
  const reviewed = manyChanges(5, "approved").map((change) => ({ ...change, id: `done-${change.id}`, title: `Done ${change.title}` }));
  const changes = [...reviewed, ...manyChanges(10)];
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      reply(res, 200, changePage(changes, url));
      return true;
    },
  }), { initialHash: "#/changes" });
  const table = page.getByRole("table", { name: "Submitted changes" });
  await table.getByRole("link", { name: "Change number 1", exact: true }).waitFor();
  assert.equal(await table.getByRole("link", { name: "Change number 10", exact: true }).count(), 1, "every open Change is on page 1");
  assert.equal(await table.getByRole("link", { name: "Done Change number 1", exact: true }).count(), 0, "reviewed Changes follow on page 2");
  await page.getByRole("navigation", { name: "Pagination", exact: true }).getByRole("link", { name: "Next", exact: true }).click();
  await table.getByRole("link", { name: "Done Change number 1", exact: true }).waitFor();
});

test("approving the last Change on a page moves back a page", async (t) => {
  let changes = manyChanges(11);
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname === "/api/changes") reply(res, 200, changePage(changes, url));
      else if (url.pathname === "/api/changes/change-11") reply(res, 200, { ...changes[10], items: openChange.items });
      else return false;
      return true;
    },
  }), { initialHash: "#/changes?status=open&page=2" });
  const base = page.url().split("#")[0];
  const table = page.getByRole("table", { name: "Submitted changes" });
  await page.getByRole("navigation", { name: "Pagination", exact: true }).getByText("11–11 of 11", { exact: true }).waitFor();
  await table.getByRole("link", { name: "Change number 11", exact: true }).click();
  await page.waitForURL(`${base}#/changes/change-11?status=open&page=2`);
  const back = page.getByRole("link", { name: "Back to changes", exact: true });
  await back.waitFor();
  // Approving it leaves 10 open Changes, so page 2 no longer exists.
  changes = changes.map((change) => change.id === "change-11" ? { ...change, status: "approved", reviewer: "admin@example.test" } : change);
  await back.click();
  await table.getByRole("link", { name: "Change number 10", exact: true }).waitFor();
  await page.waitForURL(`${base}#/changes?status=open`);
  assert.equal(await page.getByRole("navigation", { name: "Pagination", exact: true }).count(), 0, "one page needs no control");
});

test("the Changes queue keeps its status through detail links, workspace navigation and browser history", async (t) => {
  const { items: _items, ...openSummary } = openChange;
  const approved = { ...openSummary, id: "approved-demo", title: "Publish the Rule", status: "approved" };
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname === "/api/changes") {
        reply(res, 200, changePage([openSummary, approved], url));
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

const tokenColor = (page, token) => page.evaluate((token) => {
  const probe = document.body.appendChild(document.createElement("span"));
  probe.style.color = `var(${token})`;
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}, token);

test("tab counts are plain text and only open counts take the accent", async (t) => {
  const author = "member@example.test";
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      reply(res, 200, changePage([
        { id: "approved-demo", title: "Publish guidance", status: "approved", author, reviewer: "admin@example.test", note: null, createdAt },
        { id: "open-demo", title: "Clarify tag matching", status: "open", author, reviewer: null, note: null, createdAt },
      ], url));
      return true;
    },
  }), { initialHash: "#/changes" });
  const filters = page.getByRole("radiogroup", { name: "Filter changes by status", exact: true });
  await filters.getByRole("radio", { name: "Open 1", exact: true }).waitFor();
  const count = (name) => filters.getByRole("radio", { name, exact: true }).locator(".change-count");
  const style = (locator) => locator.evaluate((element) => {
    const { backgroundColor, color } = getComputedStyle(element);
    return { backgroundColor, color };
  });
  const accent = await tokenColor(page, "--accent");
  assert.equal((await style(count("Approved 1"))).backgroundColor, "rgba(0, 0, 0, 0)", "counts have no fill");
  assert.equal((await style(count("Open 1"))).backgroundColor, "rgba(0, 0, 0, 0)");
  assert.equal((await style(count("Open 1"))).color, accent, "an open count above zero takes the accent");
  assert.notEqual((await style(count("Approved 1"))).color, accent, "other counts stay quiet");
});

const queueChanges = [
  { id: "newer", title: "Newer open", status: "open", author: "member@example.test", reviewer: null, note: null, createdAt: "2026-08-05T08:30:00Z" },
  { id: "older", title: "Older open", status: "open", author: "member@example.test", reviewer: null, note: null, createdAt: "2026-08-03T08:30:00Z" },
  { id: "done", title: "Done change", status: "approved", author: "member@example.test", reviewer: "admin@example.test", note: null, createdAt: "2026-08-04T08:30:00Z" },
];
const queueConsole = (t, persona) => openConsole(t, identityFixture({
  persona,
  route(_req, res, url) {
    if (url.pathname !== "/api/changes") return false;
    reply(res, 200, changePage(queueChanges, url));
    return true;
  },
}), { initialHash: "#/changes" });

test("a reviewer with open Changes lands on Open, oldest first, and can still choose All", async (t) => {
  const page = await queueConsole(t, "maintainer");
  const table = page.getByRole("table", { name: "Submitted changes" });
  await table.getByRole("link", { name: "Older open", exact: true }).waitFor();
  await page.getByRole("radio", { name: "Open 2", exact: true }).and(page.locator('[aria-checked="true"]')).waitFor();
  await table.getByRole("columnheader", { name: "Submitted, oldest first", exact: true }).waitFor();
  assert.deepEqual(await table.getByRole("rowheader").locator("a").allTextContents(), ["Older open", "Newer open"]);
  assert.equal(await table.getByRole("link", { name: "Done change", exact: true }).count(), 0);
  await page.getByRole("radio", { name: "All 3", exact: true }).click();
  await table.getByRole("link", { name: "Done change", exact: true }).waitFor();
  assert.match(page.url(), /#\/changes\?status=all$/);
  await page.getByRole("radio", { name: "All 3", exact: true }).and(page.locator('[aria-checked="true"]')).waitFor();
  await table.getByRole("columnheader", { name: "Submitted", exact: true }).waitFor();
});

test("a member keeps the All tab, newest first, and a reviewer with nothing open does too", async (t) => {
  const member = await queueConsole(t, "member");
  await member.getByRole("table", { name: "Submitted changes" }).getByRole("link", { name: "Done change", exact: true }).waitFor();
  await member.getByRole("radio", { name: "All 3", exact: true }).and(member.locator('[aria-checked="true"]')).waitFor();
  assert.match(member.url(), /#\/changes$/);
  assert.equal(await member.getByRole("columnheader", { name: "Submitted, oldest first" }).count(), 0);

  const idle = await openConsole(t, identityFixture({
    persona: "admin",
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      reply(res, 200, changePage(queueChanges.filter(({ status }) => status !== "open"), url));
      return true;
    },
  }), { initialHash: "#/changes" });
  await idle.getByRole("table", { name: "Submitted changes" }).getByRole("link", { name: "Done change", exact: true }).waitFor();
  assert.match(idle.url(), /#\/changes$/);
});

test("a reviewer whose only open Change is their own keeps the All tab", async (t) => {
  const own = queueChanges.map((change) => change.status === "open" ? { ...change, author: "maintainer@example.test" } : change);
  const page = await openConsole(t, identityFixture({
    persona: "maintainer",
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      reply(res, 200, changePage(own, url, "maintainer@example.test"));
      return true;
    },
  }), { initialHash: "#/changes" });
  await page.getByRole("table", { name: "Submitted changes" }).getByRole("link", { name: "Done change", exact: true }).waitFor();
  await page.getByRole("radio", { name: "All 3", exact: true }).and(page.locator('[aria-checked="true"]')).waitFor();
  assert.match(page.url(), /#\/changes$/, "nothing waits for this reviewer, so the list stays on All");
});

test("an approved Change names its versions as approved and previously approved", async (t) => {
  const page = await openConsole(t, identityFixture({
    persona: "maintainer",
    route(_req, res, url) {
      if (url.pathname !== changeUrl) return false;
      reply(res, 200, { ...openChange, status: "approved", reviewer: "admin@example.test", reviewedAt: createdAt });
      return true;
    },
  }));
  await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
  const diff = page.getByRole("region", { name: "rule:paging/orders · v2", exact: true });
  await diff.getByRole("heading", { name: "Approved v2", exact: true }).first().waitFor();
  assert.ok(await diff.getByRole("heading", { name: "Previously approved v1", exact: true }).count() > 0);
  assert.equal(await diff.getByRole("heading", { name: /^Proposed v/ }).count(), 0, "an approved Change no longer proposes");
});

test("a Change reads approved against proposed by side, with one legend and one status", async (t) => {
  const second = { ...openChange.items[0], key: "rule:paging/second", after: { ...ruleItem, id: "paging/second", summary: "Check page limits" },
    before: { ...ruleItem, id: "paging/second" } };
  const page = await openConsole(t, identityFixture({
    persona: "maintainer",
    route(_req, res, url) {
      if (url.pathname !== changeUrl) return false;
      reply(res, 200, { ...openChange, items: [openChange.items[0], second] });
      return true;
    },
  }));
  await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
  const first = page.getByRole("region", { name: "rule:paging/orders · v2", exact: true });
  await first.waitFor();
  assert.equal(await page.getByText("Removed text is struck through. Added text is underlined.", { exact: true }).count(), 1);
  assert.equal(await first.getByText(/1 field differs/).count(), 1);
  // The key is code, and the status is said once, in the heading.
  assert.equal(await first.getByRole("heading", { level: 2 }).locator("a code").count(), 1);
  assert.equal(await page.locator("[data-slot='badge']").filter({ hasText: /^Open$/ }).count(), 1);
  assert.equal(await page.getByText("Submitted on", { exact: true }).count(), 1);
  await page.getByRole("heading", { name: "Items in this Change" }).waitFor();
  const colors = await first.evaluate((section) => {
    const resolve = (token) => {
      const probe = document.createElement("div");
      probe.style.background = `var(${token})`;
      section.append(probe);
      const value = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return value;
    };
    const side = (name) => section.querySelector(`.diff-value[data-side="${name}"]`);
    return {
      before: getComputedStyle(side("before")).backgroundColor, after: getComputedStyle(side("after")).backgroundColor,
      beforeHeading: getComputedStyle(side("before").querySelector("h4")).color, afterHeading: getComputedStyle(side("after").querySelector("h4")).color,
      shadow: getComputedStyle(side("after")).boxShadow, radius: getComputedStyle(side("after")).borderRadius,
      sage: resolve("--sage-tint"), plum: resolve("--accent-tint"),
    };
  });
  assert.equal(colors.before, colors.sage, "the approved side is sage");
  assert.equal(colors.after, colors.plum, "the proposed side is plum");
  assert.notEqual(colors.before, colors.after);
  assert.equal(colors.shadow, "none");
  assert.equal(colors.radius, "12px");
  await first.getByRole("heading", { name: "Approved v1", exact: true }).waitFor();
  await first.getByRole("heading", { name: "Proposed v2", exact: true }).waitFor();
});

test("a Change with one item has no list of its items", async (t) => {
  const page = await openConsole(t, identityFixture({
    persona: "maintainer",
    route(_req, res, url) {
      if (url.pathname !== changeUrl) return false;
      reply(res, 200, openChange);
      return true;
    },
  }));
  await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
  await page.getByRole("region", { name: "rule:paging/orders · v2", exact: true }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Items in this Change" }).count(), 0);
});
