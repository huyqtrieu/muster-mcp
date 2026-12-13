import assert from "node:assert/strict";
import { test } from "node:test";
import { reply, body, openConsole, identityFixture } from "./harness.mjs";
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
  await page.getByRole("region", { name: "Review", exact: true }).getByText("Open", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "rule:paging/orders · v2" }).waitFor();

  await page.goBack();
  const inReview = page.getByRole("link", { name: "In review", exact: true });
  const submitButton = page.getByRole("button", { name: "Submit for review" });
  await inReview.waitFor();
  assert.equal(await inReview.getAttribute("href"), `#/changes/${changeId}`);
  assert.equal(await submitButton.count(), 0);

  await page.getByLabel("Summary", { exact: true }).fill("Refine the page bounds");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Draft v3 saved.", { exact: true }).waitFor();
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

  const inReview = page.getByRole("link", { name: "In review", exact: true });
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
      assert.equal(await page.getByRole("link", { name: "In review", exact: true }).count(), 0);
      assert.equal(await source.inputValue(), unfinished);
      assert.equal(page.url(), itemUrl);
      assert.equal(submissions, 1);
      await page.getByRole("tab", { name: "History", exact: true }).click();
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
  const inReview = page.getByRole("status").getByRole("link", { name: "In review", exact: true });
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
  assert.equal(await page.getByRole("link", { name: "In review", exact: true }).count(), 0);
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
      assert.equal(await page.getByRole("link", { name: "In review", exact: true }).count(), 0);
      assert.equal(page.url(), itemUrl);
      assert.equal(submissions, 1);
    });
  }
});
