import assert from "node:assert/strict";
import { test } from "node:test";
import { reply, openConsole, identityFixture, chooseOption } from "./harness.mjs";
import { ruleKey, ruleUrl, ruleItem, ruleDetail } from "./fixtures.mjs";

const settings = {
  kind: "settings", id: "settings", brief_chars: 6000, read_chars: 4000, pull_chars: 8000, compact_chars: 8000,
  inject_on_read: true, tasks: {},
};
const agent = {
  kind: "agent", id: "demo-coder", instructions: "Make focused changes.", done: [], rules: [], kits: [], brief_cap: 6000, skip: false,
};
const project = (id, extra = {}) => ({
  kind: "project", id, match: { remotes: [], roots: [] }, mode: "inject", ungated: [], stack_overrides: {}, log_paths: false, ...extra,
});
const rule = (id, summary, when = {}, level = "should") => ({
  kind: "rule", id, when, level, summary, body: "Follow it.", owner: "member@example.test", review_by: "2099-12-01",
});
const stack = { kind: "stack", id: "node", detect: [{ file: "package.json" }] };
const cursor = rule("api/cursor-pagination", "Use cursors for collection endpoints.", { paths: ["src/api/**"] });
const ledger = rule("billing/ledger", "Post ledger entries once.", { projects: ["billing"] });
const approved = [settings, agent, project("shop", { ungated: ["docs/**"] }), project("billing"), stack, cursor, ledger];
const entry = (item) => ({ key: `${item.kind}:${item.id}`, version: 1, digest: "0a10b21c32d4", item });
const entries = (items) => items.map(entry);

const approvedFixture = (items, options = {}) => identityFixture({
  ...options,
  async route(req, res, url, role) {
    if (url.pathname === "/api/standards/approved") {
      const all = entries(items);
      const after = url.searchParams.get("after");
      const catalog = options.catalog?.(after) ?? "c1";
      if (!after) reply(res, 200, { items: all.slice(0, 4), next: all.length > 4 ? all[3].key : null, catalog });
      else reply(res, 200, { items: all.slice(4), next: null, catalog });
      return true;
    }
    return options.extra?.(req, res, url, role) ?? false;
  },
});

const noHorizontalScroll = (page) => page.evaluate(() =>
  document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test("a Brief preview lists the Rules a Role would get in a Project and why", async (t) => {
  const page = await openConsole(t, approvedFixture(approved), { initialHash: "#/preview" });
  await page.getByRole("heading", { name: "Preview a Brief", exact: true }).waitFor();
  await chooseOption(page.getByRole("combobox", { name: "Role", exact: true }), "demo-coder");
  await chooseOption(page.getByRole("combobox", { name: "Project", exact: true }), "shop");
  await page.getByRole("textbox", { name: "File path" }).fill("src/api/orders.ts");
  const selected = page.getByRole("region", { name: /^\d+ Rules? for / });
  await selected.getByText("Use cursors for collection endpoints.").waitFor();
  await selected.getByText("rule:api/cursor-pagination", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "1 Rule for demo-coder in shop, src/api/orders.ts", exact: true }).waitFor();
  assert.equal(await selected.getByText("Post ledger entries once.").count(), 0);
  await page.waitForFunction(() => location.hash.includes("project=shop") && location.hash.includes("path=src%2Fapi%2Forders.ts"));

  await page.getByRole("button", { name: "Not selected (1)" }).click();
  await page.getByText("requires project billing").waitFor();
  await page.getByRole("radio", { name: "Brief", exact: true }).click();
  const brief = page.getByRole("region", { name: "Brief", exact: true });
  assert.match(await brief.textContent(), /Use cursors for collection endpoints\./);
  assert.match(await brief.textContent(), /\[standards brief\] role demo-coder \| project shop/);
  assert.equal(await noHorizontalScroll(page), true);
});

test("query parameters prefill the preview and an ungated path says why nothing applies", async (t) => {
  const page = await openConsole(t, approvedFixture(approved),
    { initialHash: "#/preview?role=demo-coder&project=shop&path=docs%2Freadme.md&task=fix%20a%20bug" });
  assert.equal(await page.getByRole("textbox", { name: "File path" }).inputValue(), "docs/readme.md");
  assert.equal(await page.getByRole("textbox", { name: "Task" }).inputValue(), "fix a bug");
  await page.getByRole("combobox", { name: "Project", exact: true }).getByText("shop").waitFor();
  await page.getByText("ungated by docs/**").waitFor();
});

test("the preview reads every page and restarts when approvals land between pages", async (t) => {
  let bumped = false;
  const page = await openConsole(t, approvedFixture(approved, { catalog: (after) => {
    if (after && !bumped) { bumped = true; return "c2"; }
    return bumped ? "c2" : "c1";
  } }), { initialHash: "#/preview?role=demo-coder&project=shop&path=src%2Fapi%2Forders.ts" });
  await page.getByRole("region", { name: /^\d+ Rules? for / }).getByText("Use cursors for collection endpoints.").waitFor();
  assert.equal(bumped, true);
});

test("the preview fails with a retry when approvals keep changing while it loads", async (t) => {
  let count = 1;
  const page = await openConsole(t, approvedFixture(approved, { catalog: (after) => after ? `c${++count}` : `c${count}` }),
    { initialHash: "#/preview" });
  await page.getByText("The approved standards changed while loading.").waitFor();
  const retry = page.getByRole("button", { name: "Try again" });
  await retry.waitFor();
  assert.equal(await page.getByRole("combobox", { name: "Role", exact: true }).count(), 0);
});

test("the preview explains what to approve first when there is no approved Agent Profile or Project", async (t) => {
  const page = await openConsole(t, approvedFixture([settings, cursor]), { initialHash: "#/preview" });
  await page.getByText(/Approve an Agent Profile and a Project first/).waitFor();
  assert.equal(await page.getByRole("combobox", { name: "Role", exact: true }).count(), 0);
});

test("Preview where this applies opens the preview with the draft and says so", async (t) => {
  const draft = { ...ruleItem, summary: "Check missing page bounds", when: { paths: ["src/**"] } };
  const page = await openConsole(t, approvedFixture([settings, agent, project("shop"), { ...ruleItem, when: { paths: ["src/**"] } }], {
    extra: async (req, res, url) => {
      if (url.pathname === "/api/items") reply(res, 200, { items: [{
        key: ruleKey, kind: "rule", id: ruleItem.id, draftVersion: 2, approvedVersion: 1, etag: '"orders-2"',
        draftAuthor: "member@example.test", inReview: false, summary: draft.summary,
      }], next: null });
      else if (url.pathname === ruleUrl) reply(res, 200, { ...ruleDetail(2, draft), review: null });
      else return false;
      return true;
    },
  }), { initialHash: `#/standards/items/${encodeURIComponent(ruleKey)}` });
  const link = page.getByRole("link", { name: "Preview where this applies" });
  await link.click();
  await page.getByText("Includes unapproved draft v2 of rule:paging/orders").waitFor();
  await page.getByRole("textbox", { name: "File path" }).fill("src/orders.ts");
  await page.getByRole("region", { name: /^\d+ Rules? for / }).getByText("Check missing page bounds").waitFor();
});

test("the preview fits a 320px screen", async (t) => {
  const page = await openConsole(t, approvedFixture(approved),
    { initialHash: "#/preview?role=demo-coder&project=shop&path=src%2Fapi%2Forders%2Fa-very-long-file-name-that-goes-on-and-on.ts",
      viewport: { width: 320, height: 640 } });
  await page.getByRole("region", { name: /^\d+ Rules? for / }).getByText("Use cursors for collection endpoints.").waitFor();
  await page.getByRole("radio", { name: "Brief", exact: true }).click();
  await page.getByRole("region", { name: "Brief", exact: true }).waitFor();
  assert.equal(await noHorizontalScroll(page), true);
});

test("a Project's page shows the Rules scoped to it, its Fixtures and a link to preview a Brief there", async (t) => {
  const api = project("demo-api");
  const scoped = rule("api/demo-only", "Version every demo endpoint.", { projects: ["demo-api"] });
  const blank = rule("api/blank-summary", "", { projects: ["demo-api"] });
  const other = rule("billing/ledger-only", "Post ledger entries once.", { projects: ["billing"] });
  const fixture = {
    kind: "fixture", id: "demo-api-versioning", project: "demo-api", role: "demo-coder", path: "src/api/orders.ts", stacks: [],
    expect: ["api/demo-only"],
  };
  const bare = project("bare");
  const detail = (item) => ({
    key: `project:${item.id}`, kind: "project", id: item.id,
    draft: { version: 1, item, digest: "0a10b21c32d4", author: "member@example.test", createdAt: "2026-08-03T08:30:00Z", etag: `"${item.id}-1"` },
    approved: { version: 1, item, digest: "0a10b21c32d4", author: "member@example.test", createdAt: "2026-08-03T08:30:00Z" },
    versions: [{ version: 1, digest: "0a10b21c32d4", author: "member@example.test", createdAt: "2026-08-03T08:30:00Z" }],
    review: null,
  });
  const fixtureFor = (items) => approvedFixture(items, {
    extra: async (req, res, url) => {
      const match = /^\/api\/items\/project%3A(.+)$/.exec(url.pathname);
      const item = match && [api, bare].find(({ id }) => id === decodeURIComponent(match[1]));
      if (!item) return false;
      reply(res, 200, detail(item));
      return true;
    },
  });
  const page = await openConsole(t, fixtureFor([settings, agent, api, bare, stack, scoped, blank, other, fixture]),
    { initialHash: "#/standards/items/project%3Ademo-api" });
  const usage = page.getByRole("region", { name: "Used by this Project" });
  await usage.getByRole("link", { name: /Version every demo endpoint\./ }).waitFor();
  assert.match(await usage.getByRole("link", { name: /Version every demo endpoint\./ }).getAttribute("href"), /rule%3Aapi%2Fdemo-only/);
  assert.equal(await usage.getByText("Post ledger entries once.").count(), 0);
  await usage.getByText("demo-api-versioning").waitFor();
  await usage.getByRole("link", { name: "rule:api/blank-summary", exact: true }).waitFor();
  assert.equal(await usage.getByRole("link", { name: "Preview a Brief in this Project" }).getAttribute("href"), "#/preview?project=demo-api");
  assert.equal(await page.getByRole("link", { name: "Preview where this applies" }).getAttribute("href"), "#/preview?project=demo-api&with=project%3Ademo-api");
  assert.equal(await noHorizontalScroll(page), true);

  await page.goto(page.url().split("#")[0] + "#/standards/items/project%3Abare");
  const empty = page.getByRole("region", { name: "Used by this Project" });
  await empty.getByText("None").first().waitFor();
  assert.equal(await empty.getByText("None").count(), 2);
});

const itemDetail = (item, version) => ({
  key: `${item.kind}:${item.id}`, kind: item.kind, id: item.id,
  draft: { version, item, digest: "0a10b21c32d4", author: "member@example.test", createdAt: "2026-08-03T08:30:00Z", etag: `"${item.id}-${version}"` },
  approved: { version: 1, item, digest: "0a10b21c32d4", author: "member@example.test", createdAt: "2026-08-03T08:30:00Z" },
  versions: [{ version, digest: "0a10b21c32d4", author: "member@example.test", createdAt: "2026-08-03T08:30:00Z" }],
  review: null,
});

test("Preview where this applies on an Agent Profile selects that Role", async (t) => {
  const other = { ...agent, id: "aaa-first" };
  const page = await openConsole(t, approvedFixture([settings, other, agent, project("shop")], {
    extra: async (req, res, url) => {
      if (url.pathname === "/api/items/agent%3Ademo-coder") return reply(res, 200, itemDetail(agent, 1)), true;
      return false;
    },
  }), { initialHash: "#/standards/items/agent%3Ademo-coder" });
  const link = page.getByRole("link", { name: "Preview where this applies" });
  assert.equal(await link.getAttribute("href"), "#/preview?role=demo-coder&with=agent%3Ademo-coder");
  await link.click();
  await page.getByRole("combobox", { name: "Role", exact: true }).getByText("demo-coder").waitFor();
});

test("a draft that doesn't compile is blamed, not the approved standards", async (t) => {
  const draft = { ...ruleItem, level: "must", keywords: ["pagination"] };
  const page = await openConsole(t, approvedFixture([settings, agent, project("shop"), ruleItem], {
    extra: async (req, res, url) => {
      if (url.pathname === ruleUrl) return reply(res, 200, { ...ruleDetail(2, draft), review: null }), true;
      return false;
    },
  }), { initialHash: `#/preview?with=${encodeURIComponent(ruleKey)}` });
  const alert = page.getByRole("alert");
  await alert.getByText(/Draft v2 of rule:paging\/orders doesn’t compile with the approved standards/).waitFor();
  assert.equal(await page.getByText("The approved standards don’t compile yet").count(), 0);
});

test("a key that isn't found previews the approved standards and says so", async (t) => {
  const page = await openConsole(t, approvedFixture(approved, {
    extra: async (req, res, url) => {
      if (url.pathname.startsWith("/api/items/")) return reply(res, 404, { error: "not_found" }), true;
      return false;
    },
  }), { initialHash: "#/preview?with=rule%3Anope&role=demo-coder&project=shop&path=src%2Fapi%2Forders.ts" });
  await page.getByText("was found, so this preview has no draft in it.").waitFor();
  await page.getByRole("region", { name: /^\d+ Rules? for / }).getByText("Use cursors for collection endpoints.").waitFor();
});

test("the preview uses the Stacks a Project sets for the path", async (t) => {
  const node = rule("lang/node-only", "Pin Node versions.", { stacks: ["node"] });
  const page = await openConsole(t, approvedFixture([settings, agent, project("pinned", { stack_overrides: { ".": ["node"] } }), project("free"), stack, node]),
    { initialHash: "#/preview?role=demo-coder&project=pinned&path=src%2Fa.ts" });
  const selected = page.getByRole("region", { name: /^\d+ Rules? for / });
  await selected.getByText("Pin Node versions.").waitFor();
  await page.getByText(/This Project sets the Stacks for this path \(\.\): node\./).waitFor();
  await chooseOption(page.getByRole("combobox", { name: "Project", exact: true }), "free");
  await page.getByText("No approved Rule applies to this Role, Project and file.").waitFor();
  assert.equal(await page.getByText(/This Project sets the Stacks/).count(), 0);
});

test("the file path is read as std reads it, and stacks= prefills the Stacks", async (t) => {
  const node = rule("lang/node-only", "Pin Node versions.", { stacks: ["node"] });
  const page = await openConsole(t, approvedFixture([settings, agent, project("shop"), stack, cursor, node]),
    { initialHash: "#/preview?role=demo-coder&project=shop&stacks=node&path=.%5Csrc%5Capi%5Corders.ts" });
  const selected = page.getByRole("region", { name: /^\d+ Rules? for / });
  await selected.getByText("Use cursors for collection endpoints.").waitFor();
  await selected.getByText("Pin Node versions.").waitFor();
});

test("following a Preview link while on the page resets the inputs", async (t) => {
  const page = await openConsole(t, approvedFixture(approved), { initialHash: "#/preview?role=demo-coder&project=shop&task=first" });
  await page.getByRole("textbox", { name: "Task" }).waitFor();
  await page.evaluate(() => { location.hash = "#/preview"; });
  await page.waitForFunction(() => document.querySelector("textarea")?.value === "");
});

test("selected Rules are grouped by level and say what they share once", async (t) => {
  const must = rule("api/must-have", "Never log secrets.", {}, "must");
  const another = rule("api/another", "Name things plainly.", {}, "should");
  const page = await openConsole(t, approvedFixture([settings, { ...agent, rules: [] }, project("shop"), stack, must, another, cursor]),
    { initialHash: "#/preview?role=demo-coder&project=shop&path=src%2Fapi%2Forders.ts" });
  const heading = page.getByRole("heading", { name: "3 Rules for demo-coder in shop, src/api/orders.ts", exact: true });
  await heading.waitFor();
  await page.getByRole("heading", { name: "Must (1)", exact: true }).waitFor();
  await page.getByRole("heading", { name: "Should (2)", exact: true }).waitFor();
  const selected = page.getByRole("region", { name: /^\d+ Rules? for / });
  assert.equal(await selected.locator("[data-slot='badge']").count(), 0, "rows carry no level badge");
  await page.getByRole("radiogroup", { name: "Show", exact: true }).waitFor();
  await page.getByRole("radio", { name: "Brief", exact: true }).click();
  assert.equal(await page.getByRole("heading", { name: "Must (1)", exact: true }).count(), 0);
  await page.getByRole("radio", { name: "Rules", exact: true }).click();
  await page.getByRole("heading", { name: "Must (1)", exact: true }).waitFor();
});

test("a reason every selected Rule shares appears once above the groups", async (t) => {
  const first = rule("api/first", "First rule.", { projects: ["shop"] });
  const second = rule("api/second", "Second rule.", { projects: ["shop"] }, "must");
  const third = rule("api/third", "Third rule.", { projects: ["shop"], paths: ["src/**"] });
  const page = await openConsole(t, approvedFixture([settings, agent, project("shop"), first, second, third]),
    { initialHash: "#/preview?role=demo-coder&project=shop&path=src%2Fa.ts" });
  await page.getByText("Matched through project shop", { exact: true }).waitFor();
  assert.equal(await page.getByText(/^Matches project shop/).count(), 0, "the shared reason is not repeated per row");
  await page.getByText("Matches path matches src/**", { exact: true }).waitFor();
});
