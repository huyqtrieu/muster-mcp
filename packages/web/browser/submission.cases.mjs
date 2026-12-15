import assert from "node:assert/strict";
import { test } from "node:test";
import { changePage, reply, body, openConsole, identityFixture, toasts } from "./harness.mjs";
import { ruleKey, ruleUrl, ruleItem, ruleDetail, changeId, changeUrl, openChange, overlapProblem } from "./fixtures.mjs";

test("submitting a saved draft opens a change for that exact version", async (t) => {
  let submitted;
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === "/api/items") {
        reply(res, 200, { items: [{
          key: ruleKey, kind: "rule", id: ruleItem.id, draftVersion: 2, approvedVersion: 1, etag: '"orders-2"',
        }], next: null });
      } else if (url.pathname === ruleUrl) {
        reply(res, 200, {
          ...ruleDetail(2, openChange.items[0].after),
          review: submitted ? { changeId, version: 2 } : null,
        });
      } else if (url.pathname === `${ruleUrl}/draft` && req.method === "PUT") {
        const draft = await body(req);
        if (req.headers["if-match"] !== '"orders-2"' || draft.summary !== "Refine the page bounds") {
          reply(res, 400, { error: "bad_draft_request" });
        } else {
          reply(res, 200, { key: ruleKey, draft: ruleDetail(3, draft).draft, warnings: [] });
        }
      } else if (url.pathname === "/api/changes" && req.method === "POST") {
        const proposal = await body(req);
        if (proposal.title !== "Clarify page tests" || proposal.items.length !== 1 ||
          proposal.items[0].key !== ruleKey || proposal.items[0].etag !== '"orders-2"') {
          reply(res, 400, { error: "bad_change_request" });
        } else {
          submitted = openChange;
          reply(res, 201, submitted);
        }
      } else if (url.pathname === changeUrl && submitted) {
        reply(res, 200, submitted);
      } else return false;
      return true;
    },
  }));
  await page.getByRole("link", { name: "paging/orders" }).click();
  await page.getByRole("textbox", { name: "Change title" }).fill("Clarify page tests");
  await page.getByRole("button", { name: "Submit for review" }).click();
  await page.getByRole("heading", { name: "Clarify page tests" }).waitFor();
  await page.locator("[data-slot='badge']").filter({ hasText: /^Open$/ }).waitFor();
  await page.getByRole("heading", { name: "rule:paging/orders · v2" }).waitFor();

  await page.goBack();
  const inReview = page.getByRole("link", { name: "Open the Change", exact: true });
  const submitButton = page.getByRole("button", { name: "Submit for review" });
  await inReview.waitFor();
  assert.equal(await inReview.getAttribute("href"), `#/changes/${changeId}`);
  assert.equal(await submitButton.count(), 0);

  await page.getByLabel("Summary", { exact: true }).fill("Refine the page bounds");
  await page.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v3 saved", { exact: true }).waitFor();
  assert.equal(await inReview.count(), 0);
  await submitButton.waitFor();
  await page.getByText(/Submits saved draft v3/).waitFor();
});

async function openOverlappingDraft(t, { item, title, change = openChange, retry = false }) {
  let submissions = 0;
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === ruleUrl) {
        item(res, submissions);
      } else if (url.pathname === "/api/changes" && req.method === "POST") {
        const proposed = await body(req);
        assert.deepEqual(proposed.items, [{ key: ruleKey, etag: '"orders-2"' }]);
        if (title) assert.equal(proposed.title, title);
        submissions++;
        if (retry && submissions > 1) reply(res, 200, change);
        else reply(res, 409, overlapProblem);
      } else if (url.pathname === changeUrl) {
        reply(res, 200, change);
      } else return false;
      return true;
    },
  }));
  await page.goto(`${page.url().split("#")[0]}#/standards/items/${encodeURIComponent(ruleKey)}`);
  return { page, submissionCount: () => submissions };
}

test("an overlapping submission reveals the existing Change without replacing unfinished JSON", async (t) => {
  const batch = {
    ...openChange, title: "Review paging rules",
    items: [...openChange.items, {
      key: "rule:paging/shipping", version: 1, before: null,
      after: { ...ruleItem, id: "paging/shipping", summary: "Check shipping page bounds" },
    }],
  };
  const { page } = await openOverlappingDraft(t, {
    title: "Review the order Rule",
    change: batch,
    item(res, submissions) {
      reply(res, 200, { ...ruleDetail(2, batch.items[0].after), review: submissions ? { changeId, version: 2 } : null });
    },
  });
  const itemUrl = page.url();
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  const json = page.getByRole("textbox", { name: "Authored JSON", exact: true });
  const unfinished = '{ "summary": "Still writing';
  await json.fill(unfinished);
  await page.getByRole("textbox", { name: "Change title" }).fill("Review the order Rule");
  await page.getByRole("button", { name: "Submit for review" }).press("Enter");

  const inReview = page.getByRole("link", { name: "Open the Change", exact: true });
  await inReview.waitFor();
  assert.equal(await inReview.getAttribute("href"), `#/changes/${changeId}`);
  assert.equal(await page.getByRole("heading", { name: "Send to review" }).count(), 0);
  assert.equal(await json.inputValue(), unfinished);
  assert.equal(page.url(), itemUrl);
  await inReview.press("Enter");
  await page.getByRole("heading", { name: batch.title, exact: true }).waitFor();
});

test("submission recovery shows an approval without replacing unfinished JSON", async (t) => {
  for (const [outcome, problem] of [
    ["overlapping submission", overlapProblem],
    ["already approved", { error: "already_approved", detail: "Select a draft that is not already approved." }],
  ]) {
    await t.test(outcome, async (t) => {
      let submissions = 0;
      const page = await openConsole(t, identityFixture({
        route(req, res, url) {
          if (url.pathname === "/api/items") {
            const { key, kind, id } = ruleDetail(2);
            reply(res, 200, { items: [{ key, kind, id, draftVersion: 2, approvedVersion: 1 }], next: null });
          } else if (url.pathname === ruleUrl) {
            reply(res, 200, { ...ruleDetail(2, openChange.items[0].after, submissions ? 2 : 1), review: null });
          } else if (url.pathname === "/api/changes" && req.method === "POST") {
            submissions++;
            reply(res, 409, problem);
          } else return false;
          return true;
        },
      }), { viewport: { width: 1440, height: 900 } });
      await page.goto(`${page.url().split("#")[0]}#/standards/items/${encodeURIComponent(ruleKey)}`);
      const itemUrl = page.url();
      await page.getByRole("tab", { name: "JSON", exact: true }).click();
      const source = page.getByRole("textbox", { name: "Authored JSON", exact: true });
      const unfinished = '{ "summary": "Keep these edits';
      await source.fill(unfinished);
      await page.getByRole("textbox", { name: "Change title" }).fill("Review the saved draft");
      await page.getByRole("button", { name: "Submit for review" }).press("Enter");

      const detail = page.getByRole("region", { name: "Item detail" });
      await detail.getByRole("status").getByText("Approved v2", { exact: true }).waitFor();
      const catalog = page.getByRole("region", { name: "Standards catalog" });
      await catalog.getByRole("link", { name: "paging/orders Rule Approved v2", exact: true }).waitFor();
      assert.equal(await detail.getByText("Draft v2", { exact: true }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "Submit for review" }).count(), 0);
      assert.equal(await page.getByRole("link", { name: "Open the Change", exact: true }).count(), 0);
      assert.equal(await source.inputValue(), unfinished);
      assert.equal(page.url(), itemUrl);
      assert.equal(submissions, 1);
      await page.getByRole("button", { name: "Version history (2)", exact: true }).click();
      await page.getByRole("link", { name: "Version 2 Approved", exact: true }).waitFor();
    });
  }
});

test("a failed submission overlap check can be retried without resubmitting or losing edits", async (t) => {
  let unavailable = true;
  const { page, submissionCount } = await openOverlappingDraft(t, {
    item(res, submissions) {
      if (submissions && unavailable) {
        unavailable = false;
        reply(res, 503, { error: "unavailable" });
      } else {
        reply(res, 200, { ...ruleDetail(2), review: submissions ? { changeId, version: 2 } : null });
      }
    },
  });
  const summary = page.getByLabel("Summary", { exact: true });
  const title = page.getByRole("textbox", { name: "Change title" });
  await summary.fill("My unsaved summary");
  await title.fill("Review the saved summary");
  await page.getByRole("button", { name: "Submit for review" }).click();

  await page.getByRole("alert").getByText(/couldn.t check for an open Change/i).waitFor();
  assert.equal(await summary.inputValue(), "My unsaved summary");
  assert.equal(await title.inputValue(), "Review the saved summary");
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 640 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `review recovery should reflow at ${width}px`);
  }
  await page.getByRole("button", { name: "Check review again" }).press("Enter");
  // The live draft badge announces the review found; the link to it sits in the strip, outside the live region.
  await page.getByRole("status").getByText(/^Draft v\d+ · in review$/u).waitFor();
  const inReview = page.locator(".state-strip").getByRole("link", { name: "Open the Change", exact: true });
  await inReview.waitFor();
  assert.equal(await inReview.getAttribute("href"), `#/changes/${changeId}`);
  assert.equal(await summary.inputValue(), "My unsaved summary");
  assert.equal(submissionCount(), 1, "checking again must not POST another submission");
});

test("when a submission overlap has cleared, the author can retry the saved draft without losing edits", async (t) => {
  const { page } = await openOverlappingDraft(t, {
    title: "Retry page review",
    retry: true,
    item(res) {
      reply(res, 200, { ...ruleDetail(2, openChange.items[0].after), review: null });
    },
  });
  const summary = page.getByLabel("Summary", { exact: true });
  const submit = page.getByRole("button", { name: "Submit for review" });
  await summary.fill("Keep these unsaved edits");
  await page.getByRole("textbox", { name: "Change title" }).fill("Retry page review");
  await submit.click();

  await page.getByRole("status").filter({ hasText: /no open Change was found for this saved draft/i }).waitFor();
  assert.equal(await summary.inputValue(), "Keep these unsaved edits");
  assert.equal(await page.getByRole("link", { name: "Open the Change", exact: true }).count(), 0);
  await submit.click();
  await page.getByRole("heading", { name: openChange.title, exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, `#/changes/${changeId}`);
});

test("a stale draft cannot be resubmitted", async (t) => {
  for (const [outcome, status, problem] of [
    ["stale ETag", 412, { error: "draft_conflict", detail: "Reload the selected drafts." }],
    ["superseded overlap", 409, overlapProblem],
  ]) {
    await t.test(outcome, async (t) => {
      let submissions = 0;
      const page = await openConsole(t, identityFixture({
        async route(req, res, url) {
          if (url.pathname === ruleUrl) {
            reply(res, 200, submissions ? {
              ...ruleDetail(3, { ...ruleItem, summary: "Saved in another tab" }),
              review: { changeId, version: 3 },
            } : ruleDetail(2));
          } else if (url.pathname === "/api/changes" && req.method === "POST") {
            assert.deepEqual((await body(req)).items, [{ key: ruleKey, etag: '"orders-2"' }]);
            submissions++;
            reply(res, status, problem);
          } else return false;
          return true;
        },
      }));
      await page.goto(`${page.url().split("#")[0]}#/standards/items/${encodeURIComponent(ruleKey)}`);
      const itemUrl = page.url();
      await page.getByRole("tab", { name: "JSON", exact: true }).click();
      const source = page.getByRole("textbox", { name: "Authored JSON", exact: true });
      const unfinished = '{ "summary": "Keep these edits';
      await source.fill(unfinished);
      const title = page.getByRole("textbox", { name: "Change title" });
      await title.fill("Review the saved draft");
      const submit = page.getByRole("button", { name: "Submit for review" });
      await submit.click();

      const notice = await page.getByRole("status").filter({ hasText: /copy .*edits/i }).innerText();
      assert.match(notice, /this saved draft is no longer current/i);
      assert.match(notice, /copy .*edits before reopening/i);
      assert.doesNotMatch(notice, /try submitting again/i);
      assert.equal(await submit.isDisabled(), true);
      assert.equal(await source.inputValue(), unfinished);
      assert.equal(await title.inputValue(), "Review the saved draft");
      await title.press("Enter");
      assert.equal(await page.getByRole("link", { name: "Open the Change", exact: true }).count(), 0);
      assert.equal(page.url(), itemUrl);
      assert.equal(submissions, 1);
    });
  }
});

const mine = "member@example.test";
const draftRow = (id, extra = {}) => ({
  key: `rule:${id}`, kind: "rule", id, draftVersion: 2, approvedVersion: 1, etag: `"${id}-2"`,
  draftAuthor: mine, inReview: false, summary: `Summary of ${id}`, ...extra,
});
const batchRows = () => [
  draftRow("mine/update"),
  draftRow("mine/new", { draftVersion: 1, approvedVersion: null, etag: '"mine/new-1"', summary: null }),
  draftRow("team/theirs", { draftAuthor: "maintainer@example.test" }),
  draftRow("mine/reviewing", { inReview: true }),
  draftRow("mine/approved", { draftVersion: 1, approvedVersion: 1 }),
];

async function openBatch(t, { rows = batchRows, onPost, pages, viewport } = {}) {
  const posts = [];
  let opened = openChange;
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === "/api/items") {
        if (pages) return reply(res, 200, pages(url.searchParams.get("after"))), true;
        reply(res, 200, { items: rows(), next: null });
      } else if (url.pathname === "/api/changes" && req.method === "POST") {
        const proposal = await body(req);
        posts.push(proposal);
        if (onPost?.(res, proposal, posts.length)) return true;
        opened = { ...openChange, title: proposal.title };
        reply(res, 201, opened);
      } else if (url.pathname === changeUrl) {
        reply(res, 200, opened);
      } else return false;
      return true;
    },
  }), { initialHash: "#/changes/new", ...(viewport ? { viewport } : {}) });
  return { page, posts };
}

test("several of your drafts go into one Change", async (t) => {
  const { page, posts } = await openBatch(t);
  await page.getByRole("heading", { name: "Submit drafts" }).waitFor();
  const boxes = page.getByRole("checkbox");
  await page.getByRole("checkbox", { name: /Summary of mine\/update/ }).waitFor();
  // Select all plus the two drafts: a teammate's, an in-review and an approved-only item are absent.
  assert.equal(await boxes.count(), 3);
  assert.equal(await page.getByText("team/theirs").count(), 0);
  assert.equal(await page.getByText("mine/reviewing").count(), 0);
  assert.equal(await page.getByText("mine/approved").count(), 0);
  await page.getByRole("checkbox", { name: /Summary of mine\/update/ }).check();
  await page.getByRole("checkbox", { name: /mine\/new/ }).check();
  const title = page.getByRole("textbox", { name: "Change title" });
  assert.equal(await title.inputValue(), "");
  await page.getByText("2 selected", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Submit 2 drafts for review", exact: true }).waitFor();
  await page.getByRole("button", { name: /^Submit \d+ drafts? for review$/ }).click();
  await page.getByText("Enter a Change title", { exact: false }).waitFor();
  assert.equal(posts.length, 0);
  await title.fill("Tighten paging rules");
  await page.getByRole("button", { name: /^Submit \d+ drafts? for review$/ }).click();
  await page.getByRole("heading", { name: "Tighten paging rules" }).waitFor();
  assert.deepEqual(posts, [{ title: "Tighten paging rules", items: [
    { key: "rule:mine/update", etag: '"mine/update-2"' }, { key: "rule:mine/new", etag: '"mine/new-1"' },
  ] }]);
});

test("one ticked draft prefills the title", async (t) => {
  const { page } = await openBatch(t);
  const title = page.getByRole("textbox", { name: "Change title" });
  await page.getByRole("checkbox", { name: /Summary of mine\/update/ }).check();
  assert.equal(await title.inputValue(), "Update Summary of mine/update");
  await page.getByRole("checkbox", { name: /Summary of mine\/update/ }).uncheck();
  assert.equal(await title.inputValue(), "");
  await page.getByRole("checkbox", { name: /mine\/new/ }).check();
  assert.equal(await title.inputValue(), "Add mine/new");
  await title.fill("My own words");
  await page.getByRole("checkbox", { name: /Summary of mine\/update/ }).check();
  assert.equal(await title.inputValue(), "My own words");
});

test("select all ticks every listed draft", async (t) => {
  const { page } = await openBatch(t);
  await page.getByRole("checkbox", { name: "Select all" }).check();
  assert.equal(await page.getByRole("checkbox", { checked: true }).count(), 3);
});

for (const [status, problem] of [[412, { error: "draft_conflict", detail: "Reload the selected drafts." }],
  [409, { error: "draft_already_in_review", detail: "Reload the item to find its open Change." }]]) {
  test(`a draft that changed before submitting is named and the list reloads (${status})`, async (t) => {
    let changed = false;
    const { page, posts } = await openBatch(t, {
      rows: () => changed ? [draftRow("mine/update", { draftVersion: 3, etag: '"mine/update-3"' }), batchRows()[1]] : batchRows(),
      onPost(res, _proposal, count) {
        if (count > 1) return false;
        changed = true;
        reply(res, status, problem);
        return true;
      },
    });
    await page.getByRole("checkbox", { name: /Summary of mine\/update/ }).check();
    await page.getByRole("checkbox", { name: /mine\/new/ }).check();
    await page.getByRole("textbox", { name: "Change title" }).fill("Batch");
    await page.getByRole("button", { name: /^Submit \d+ drafts? for review$/ }).click();
    const notice = page.getByRole("alert").filter({ hasText: "changed before you submitted" });
    await notice.waitFor();
    assert.match(await notice.innerText(), /mine\/update/);
    assert.doesNotMatch(await notice.innerText(), /mine\/new/);
    await page.getByText("Edits approved v1", { exact: true }).waitFor();
    // The retry sends the reloaded etag.
    changed = true;
    await page.getByRole("button", { name: /^Submit \d+ drafts? for review$/ }).click();
    await page.getByRole("heading", { name: "Batch" }).waitFor();
    assert.equal(posts[1].items[0].etag, '"mine/update-3"');
  });
}

test("the list follows catalog pages", async (t) => {
  const { page } = await openBatch(t, { pages: (after) => after
    ? { items: [draftRow("second/page")], next: null }
    : { items: [draftRow("first/page")], next: "cursor-1" } });
  await page.getByRole("checkbox", { name: /second\/page/ }).waitFor();
  assert.equal(await page.getByRole("checkbox", { name: /first\/page/ }).count(), 1);
});

test("the submit page is named Changes in the title, breadcrumb and navigation", async (t) => {
  const { page } = await openBatch(t);
  await page.getByRole("heading", { name: "Submit drafts", exact: true }).waitFor();
  assert.equal(await page.title(), "Changes | Muster");
  assert.equal(await page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Changes" }).getAttribute("aria-current"), "page");
});

test("nothing selected leaves Submit off and the title alone", async (t) => {
  const { page, posts } = await openBatch(t);
  await page.getByRole("checkbox", { name: /Summary of mine\/update/ }).waitFor();
  const button = page.getByRole("button", { name: "Select drafts to submit", exact: true });
  assert.equal(await button.isDisabled(), true);
  await page.getByRole("textbox", { name: "Change title" }).press("Enter");
  assert.equal(await page.getByRole("textbox", { name: "Change title" }).getAttribute("aria-invalid"), null);
  assert.equal(await page.getByRole("alert").count(), 0);
  assert.equal(posts.length, 0);
});

test("the submit page has no horizontal scroll at 320px", async (t) => {
  const { page } = await openBatch(t, { viewport: { width: 320, height: 640 } });
  await page.getByRole("checkbox", { name: /Summary of mine\/update/ }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
});

test("the item page prefills the Change title", async (t) => {
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === "/api/items") reply(res, 200, { items: [], next: null });
      else if (url.pathname === ruleUrl) reply(res, 200, ruleDetail(2, openChange.items[0].after));
      else return false;
      return true;
    },
  }), { initialHash: `#/standards/items/${encodeURIComponent(ruleKey)}` });
  const title = page.getByRole("textbox", { name: "Change title" });
  await title.waitFor();
  assert.match(await title.inputValue(), /^Update /);
});

test("the Changes page links authors to Submit drafts", async (t) => {
  const page = await openConsole(t, identityFixture({ route: async (req, res, url) => {
    if (url.pathname === "/api/changes") return reply(res, 200, changePage([], url)), true;
    return false;
  } }), { initialHash: "#/changes" });
  await page.getByRole("link", { name: "Submit drafts" }).click();
  await page.getByRole("heading", { name: "Submit drafts" }).waitFor();
});

test("Submit drafts empty state sends authors to a new draft", async (t) => {
  const { page } = await openBatch(t, { rows: () => [] });
  await page.getByText("No drafts ready to submit.", { exact: true }).waitFor();
  const link = page.locator(".empty-state").getByRole("link", { name: "New draft", exact: true });
  assert.equal(await link.getAttribute("href"), "#/standards/new");
  assert.equal(await link.evaluate((el) => el.className.includes("bg-primary")), true);
  await link.click();
  await page.waitForURL(/#\/standards\/new$/);
});

test("Submit drafts counts the selection and says whether each draft is new or edits an approved version", async (t) => {
  const { page } = await openBatch(t, { rows: () => [draftRow("mine/update", { approvedVersion: 3, draftVersion: 4 }), ...batchRows().slice(1, 2)] });
  await page.getByRole("heading", { name: "Submit drafts", exact: true }).waitFor();
  await page.getByText("0 selected", { exact: true }).waitFor();
  const button = page.getByRole("button", { name: "Select drafts to submit", exact: true });
  assert.equal(await button.isDisabled(), true);
  const update = page.getByRole("listitem").filter({ hasText: "mine/update" });
  const added = page.getByRole("listitem").filter({ hasText: "mine/new" });
  await update.getByText("Edits approved v3", { exact: true }).waitFor();
  assert.equal(await added.getByText("New", { exact: true }).count(), 1);
  assert.equal(await page.getByText(/draft v\d/).count(), 0);
  assert.equal(await update.getByRole("link", { name: /^Open draft/ }).getAttribute("href"), "#/standards/items/rule%3Amine%2Fupdate");
  await page.getByRole("checkbox", { name: /Summary of mine\/update/ }).check();
  await page.getByText("1 selected", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Submit 1 draft for review", exact: true }).waitFor();
  await page.getByRole("checkbox", { name: "Select all" }).check();
  await page.getByRole("button", { name: "Submit 2 drafts for review", exact: true }).waitFor();
});

test("the Submit drafts bar stays in view below a long list", async (t) => {
  const rows = () => Array.from({ length: 40 }, (_, index) => draftRow(`mine/long-${index}`));
  const { page } = await openBatch(t, { rows, viewport: { width: 1280, height: 700 } });
  await page.getByRole("checkbox", { name: /Summary of mine\/long-0/ }).check();
  const bar = page.locator(".submit-bar");
  await bar.waitFor();
  const gap = await bar.evaluate((element) => innerHeight - element.getBoundingClientRect().bottom);
  assert.ok(gap >= 0 && gap <= 32, `the bar sits at the foot of the screen (gap ${gap}px)`);
  assert.equal(await bar.evaluate((element) => getComputedStyle(element).position), "sticky");
  assert.equal(await bar.evaluate((element) => getComputedStyle(element).borderRadius), "22px");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});
