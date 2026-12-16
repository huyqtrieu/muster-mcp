import assert from "node:assert/strict";
import { test } from "node:test";
import { reply, body, openConsole, identityFixture, chooseOption, toasts } from "./harness.mjs";
import { version } from "./fixtures.mjs";

/**
 * Skills, Commands and Agent Profiles link the Rules, Skills and Templates agents get with them. These cases run a small
 * synthetic workspace: each entry is one item with its approved and draft versions, served as list rows and details.
 */
const rule = (id, summary) => ({ kind: "rule", id, when: {}, level: "must", summary, body: summary + ".",
  owner: "member@example.test", review_by: "2099-12-01" });
const skill = (id, name, links = {}) => ({ kind: "skill", id, name, description: "Use when it fits.", body: "Do the work.", ...links });
const template = (id, name) => ({ kind: "template", id, name, description: "The output.", body: "## Summary" });
const command = (id, name, links = {}) => ({ kind: "command", id, name, description: "Run it.", body: "Run it.", ...links });
const agent = (id, links = {}) => ({ kind: "agent", id, instructions: "Review the change.", done: ["List the findings."],
  rules: [], kits: [], brief_cap: 6000, skip: false, ...links });

/** One workspace item: its approved version (or none) and its latest draft version, each with its own content. */
const entry = (item, { approved = 1, draft = approved ?? 1, draftItem = item } = {}) => ({ item, approved, draft, draftItem });
const keyOf = ({ item }) => item.kind + ":" + item.id;
const detail = (found) => {
  const key = keyOf(found);
  const approvedItem = found.approved === null ? null : found.item;
  const draftItem = found.draft === found.approved ? found.item : found.draftItem;
  const versions = [found.draft, found.approved].filter((n, i, all) => n !== null && all.indexOf(n) === i)
    .map((n) => { const { item: _item, ...info } = version(n, n === found.draft ? draftItem : approvedItem); return info; });
  return {
    key, kind: found.item.kind, id: found.item.id, review: null, versions,
    draft: found.draft === null ? null : { ...version(found.draft, draftItem), etag: '"' + found.item.id + "-" + found.draft + '"' },
    approved: approvedItem ? version(found.approved, approvedItem) : null,
  };
};
const row = (found) => ({
  key: keyOf(found), kind: found.item.kind, id: found.item.id, draftVersion: found.draft, approvedVersion: found.approved,
  etag: '"' + found.item.id + "-" + found.draft + '"', draftAuthor: "member@example.test", inReview: false,
  summary: found.item.kind === "rule" ? found.draftItem.summary : null,
});

/** The kinds that can link an item of each kind, and the field each links it in, as the servers answer "used by". */
const linkedFrom = {
  rule: { skill: "rules", command: "rules" },
  template: { skill: "templates", command: "templates", agent: "templates" },
  skill: { agent: "skills" },
};
/** What the servers answer for GET /api/items/:key/used-by, from the entries' approved versions and pending drafts. */
const usedByOf = (entries, key) => {
  const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  return entries.flatMap((found) => {
    const field = linkedFrom[kind]?.[found.item.kind];
    const approvedItem = found.approved === null ? null : found.item;
    const draftItem = found.draft === found.approved ? null : found.draftItem;
    const approved = !!field && !!approvedItem?.[field]?.includes(id);
    const draft = !!field && !!draftItem?.[field]?.includes(id);
    if (!approved && !draft) return [];
    return [{ key: keyOf(found), kind: found.item.kind, id: found.item.id, in: approved && draft ? "both" : approved ? "approved" : "draft",
      approvedVersion: found.approved, draftVersion: found.draft, title: (approved ? approvedItem : draftItem).name ?? null }];
  }).sort((a, b) => a.key < b.key ? -1 : 1);
};

/**
 * Serves list rows by kind, each item's detail, versions and what links it; `save` answers a draft save. Every request
 * path goes to `requests`; an item key in `failing` answers its detail with a server error.
 */
const workspace = (entries, save, { requests = [], failing = new Set(), usedBy } = {}) => async (req, res, url) => {
  requests.push(url.pathname);
  if (url.pathname === "/api/items" && req.method === "GET") {
    const kind = url.searchParams.get("kind");
    reply(res, 200, { items: entries.filter(({ item }) => !kind || item.kind === kind).map(row), next: null });
    return true;
  }
  const match = /^\/api\/items\/([^/]+)(\/draft|\/used-by|\/versions\/(\d+))?$/u.exec(url.pathname);
  if (!match) return false;
  const key = decodeURIComponent(match[1]);
  if (match[2] === "/draft" && req.method === "PUT") {
    await save(key, await body(req), res);
    return true;
  }
  const found = entries.find((candidate) => keyOf(candidate) === key);
  if (!found) reply(res, 404, { error: "not_found" });
  else if (match[2] === "/used-by") await (usedBy ?? ((_key, answer) => answer()))(key, () => reply(res, 200, { key, usedBy: usedByOf(entries, key) }), res);
  else if (match[3]) {
    const number = Number(match[3]);
    reply(res, 200, version(number, number === found.draft ? found.draftItem : found.item));
  } else if (failing.has(key)) reply(res, 500, { error: "internal_error" });
  else reply(res, 200, detail(found));
  return true;
};
const item = (key) => "#/library/items/" + encodeURIComponent(key);
const savedDraft = (key, written, number) => ({ key, draft: { ...version(number, written), etag: '"saved-' + number + '"' }, warnings: [] });

const pagingRule = entry(rule("paging/orders", "Check page bounds"));
const draftRule = entry(rule("team/draft-rule", "Keep drafts small"), { approved: null });
const prTemplate = entry(template("pr-description", "Pull request description"));
const createPr = entry(skill("create-pr", "Create a pull request"));

test("a member links Rules to follow first and an Output format to a new Skill and saves them", async (t) => {
  let written;
  const page = await openConsole(t, identityFixture({
    route: workspace([pagingRule, draftRule, prTemplate], (key, item, res) => {
      written = item;
      reply(res, 200, savedDraft(key, item, 1));
    }),
  }), { viewport: { width: 1440, height: 900 } });
  await page.getByRole("link", { name: "New draft" }).click();
  await chooseOption(page.getByRole("combobox", { name: "More kinds", exact: true }), "Skill");
  const editor = page.getByRole("form", { name: "Skill editor", exact: true });
  await editor.getByRole("textbox", { name: "Name", exact: true }).fill("Ship it");
  await editor.getByRole("textbox", { name: "Description", exact: true }).fill("Use when the change is ready.");
  await editor.getByRole("textbox", { name: "Body", exact: true }).fill("Open the pull request.");
  await editor.getByText("Agents get the approved version of each, before they start.", { exact: true }).waitFor();
  const rules = editor.getByRole("group", { name: "Rules to follow first", exact: true });
  const output = editor.getByRole("group", { name: "Output format", exact: true });
  const approvedRule = rules.getByRole("checkbox", { name: "Check page bounds paging/orders", exact: true });
  const unapproved = rules.getByRole("checkbox", { name: "Keep drafts small team/draft-rule Not approved", exact: true });
  await approvedRule.check();
  await unapproved.check();
  const prDescription = output.getByRole("checkbox", { name: "Pull request description pr-description", exact: true });
  await prDescription.check();
  await prDescription.uncheck();
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  const source = JSON.parse(await page.getByRole("textbox", { name: "Authored JSON", exact: true }).inputValue());
  assert.deepEqual(source.rules, ["paging/orders", "team/draft-rule"]);
  assert.equal("templates" in source, false, "clearing every Template leaves the field out");
  await page.getByRole("tab", { name: "Fields", exact: true }).click();
  await prDescription.check();
  await editor.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v1 saved", { exact: true }).waitFor();
  assert.deepEqual([written.rules, written.templates], [["paging/orders", "team/draft-rule"], ["pr-description"]]);
});

test("an Agent Profile links Skills and an Output format, and its page shows what agents get with it", async (t) => {
  const reviewer = entry(agent("reviewer"), { approved: null });
  let written;
  const page = await openConsole(t, identityFixture({
    route: workspace([reviewer, createPr, prTemplate, pagingRule], (key, item, res) => {
      written = item;
      reviewer.draft = 2;
      reviewer.draftItem = reviewer.item = item;
      reply(res, 200, savedDraft(key, item, 2));
    }),
  }), { initialHash: item("agent:reviewer"), viewport: { width: 1440, height: 900 } });
  const editor = page.getByRole("form", { name: "Agent Profile editor", exact: true });
  await editor.waitFor();
  assert.equal(await page.getByRole("region", { name: "What agents get with it", exact: true }).count(), 0,
    "a profile that links nothing has no such block");
  const skills = editor.getByRole("group", { name: "Skills", exact: true });
  await skills.getByRole("checkbox", { name: "Create a pull request create-pr", exact: true }).check();
  await editor.getByRole("group", { name: "Output format", exact: true })
    .getByRole("checkbox", { name: "Pull request description pr-description", exact: true }).check();
  assert.equal(await editor.getByRole("group", { name: "Rules to follow first" }).count(), 0, "a profile links Skills, not Rules");
  await editor.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v2 saved", { exact: true }).waitFor();
  assert.deepEqual([written.skills, written.templates], [["create-pr"], ["pr-description"]]);
  const given = page.getByRole("region", { name: "What agents get with it", exact: true });
  await given.getByText("Draft v2 links these. Agents get them once it is approved.", { exact: true }).waitFor();
  const skillEntry = given.getByRole("listitem").filter({ hasText: "create-pr" });
  await skillEntry.getByRole("link", { name: "Create a pull request", exact: true }).waitFor();
  await skillEntry.getByText("Approved v1", { exact: true }).waitFor();
  await given.getByRole("heading", { name: "Skills", exact: true }).waitFor();
  await given.getByRole("heading", { name: "Output format", exact: true }).waitFor();
});

test("a Skill page lists what agents get with it, with each link's approval state", async (t) => {
  const brokenRule = entry(rule("team/broken", "Breaks on load"));
  const shipIt = entry(skill("ship-it", "Ship it", {
    rules: ["paging/orders", "team/draft-rule", "team/gone", "team/broken"], templates: ["pr-description"],
  }));
  const page = await openConsole(t, identityFixture({ persona: "member", route: workspace([shipIt, pagingRule, draftRule, prTemplate, brokenRule],
    undefined, { failing: new Set(["rule:team/broken"]) }) }),
    { initialHash: item("skill:ship-it"), viewport: { width: 1440, height: 900 } });
  const given = page.getByRole("region", { name: "What agents get with it", exact: true });
  await given.getByText("Agents get the approved version of each with this Skill, before they start.", { exact: true }).waitFor();
  const rules = given.getByRole("list", { name: "Rules to follow first", exact: true });
  const approved = rules.getByRole("listitem").filter({ hasText: "paging/orders" });
  await approved.getByText("Approved v1", { exact: true }).waitFor();
  assert.equal(await approved.getByRole("link", { name: "Check page bounds", exact: true }).getAttribute("href"),
    item("rule:paging/orders"));
  const draftOnly = rules.getByRole("listitem").filter({ hasText: "team/draft-rule" });
  await draftOnly.getByText("Not approved yet — agents won’t get it until it is.", { exact: true }).waitFor();
  assert.equal(await draftOnly.getByRole("link", { name: "Keep drafts small", exact: true }).getAttribute("href"),
    item("rule:team/draft-rule"));
  const gone = rules.getByRole("listitem").filter({ hasText: "team/gone" });
  await gone.getByText("No Rule has this ID in this workspace, so agents won’t get it.", { exact: true }).waitFor();
  assert.equal(await gone.getByRole("link").count(), 0, "an ID with no item has nothing to link to");
  // A link whose approval state didn't load still goes to the item, named by its key.
  const broken = rules.getByRole("listitem").filter({ hasText: "team/broken" });
  await broken.getByText("Its approval state couldn’t load.", { exact: true }).waitFor();
  assert.equal(await broken.getByRole("link", { name: "rule:team/broken", exact: true }).getAttribute("href"), item("rule:team/broken"));
  assert.deepEqual(await rules.getByRole("listitem").evaluateAll((items) => items.map((entry) => entry.querySelector("code")?.textContent)),
    ["rule:paging/orders", "rule:team/draft-rule", "rule:team/gone", "rule:team/broken"], "links keep the order they were authored in");
  const output = given.getByRole("list", { name: "Output format", exact: true });
  await output.getByRole("listitem").filter({ hasText: "pr-description" }).getByText("Approved v1", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 320, height: 800 });
  await given.waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no horizontal scroll at 320px");
});

test("a Rule page lists the Skills and Commands that link it, with drafts labelled, from one request", async (t) => {
  const linked = entry(skill("create-pr", "Create a pull request", { rules: ["paging/orders"] }));
  const draftLink = entry(skill("ship-it", "Ship it", { rules: ["team/other", "paging/orders"] }), { approved: null });
  const unrelated = entry(skill("other", "Unrelated skill", { rules: ["team/other"] }));
  const commandDraft = entry(command("review-pr", "Review a pull request"), {
    approved: 1, draft: 2, draftItem: command("review-pr", "Review a pull request", { rules: ["paging/orders"] }),
  });
  const dropped = entry(command("tidy", "Tidy up", { rules: ["paging/orders"] }), { approved: 1, draft: 2, draftItem: command("tidy", "Tidy up") });
  const requests = [];
  const page = await openConsole(t, identityFixture({
    route: workspace([pagingRule, linked, draftLink, unrelated, commandDraft, dropped, prTemplate], undefined, { requests }),
  }), { initialHash: item("rule:paging/orders"), viewport: { width: 1440, height: 900 } });
  const usedBy = page.getByRole("region", { name: "Used by", exact: true });
  const entries = usedBy.getByRole("listitem");
  await entries.filter({ hasText: "skill:create-pr" }).getByText("Approved v1", { exact: true }).waitFor();
  await entries.filter({ hasText: "skill:ship-it" }).getByText("Draft v1", { exact: true }).waitFor();
  await entries.filter({ hasText: "command:review-pr" }).getByText("Draft v2", { exact: true }).waitFor();
  assert.equal(await entries.filter({ hasText: "command:review-pr" }).getByRole("link", { name: "Review a pull request", exact: true })
    .getAttribute("href"), item("command:review-pr"));
  // Agents still get it with the approved Command whose draft drops the link.
  const tidy = entries.filter({ hasText: "command:tidy" });
  await tidy.getByText("Approved v1", { exact: true }).waitFor();
  await tidy.getByText("Draft v2 removes this link.", { exact: true }).waitFor();
  assert.equal(await entries.count(), 4, "an item that doesn't link the Rule isn't listed");
  await usedBy.getByText("Draft links reach agents once the draft is approved.", { exact: true }).waitFor();
  // One request answers it: no list of Skills or Commands, and no item read one by one.
  assert.deepEqual(requests.filter((path) => path.endsWith("/used-by")), ["/api/items/rule%3Apaging%2Forders/used-by"]);
  assert.deepEqual(requests.filter((path) => /^\/api\/items\/(skill|command)/u.test(path)), []);
});

test("Used by holds its place while it loads, says when nothing links the item, and offers to try again when it fails", async (t) => {
  let answers = 0;
  const held = Promise.withResolvers();
  t.after(() => held.resolve());
  const page = await openConsole(t, identityFixture({
    route: workspace([pagingRule, prTemplate], undefined, {
      usedBy: async (_key, answer, res) => {
        answers += 1;
        if (answers === 1) await held.promise;
        if (answers === 2) reply(res, 500, { error: "internal_error" });
        else answer();
      },
    }),
  }), { initialHash: item("rule:paging/orders"), viewport: { width: 1440, height: 900 } });
  const usedBy = page.getByRole("region", { name: "Used by", exact: true });
  await usedBy.getByText("Finding what links this Rule…", { exact: true }).waitFor();
  const editor = page.getByRole("form", { name: "Rule editor", exact: true });
  await editor.waitFor();
  const widthWhileLoading = (await editor.boundingBox()).width;
  held.resolve();
  await usedBy.getByText("No Skill or Command links this Rule yet.", { exact: true }).waitFor();
  assert.equal((await editor.boundingBox()).width, widthWhileLoading, "the editor keeps its width when the list arrives");

  // A failure is shown, not hidden, and trying again asks once more.
  await page.evaluate((hash) => { location.hash = hash; }, item("template:pr-description"));
  const failed = page.getByRole("region", { name: "Used by", exact: true });
  await failed.getByRole("alert").getByText("What links this couldn’t load.", { exact: true }).waitFor();
  await failed.getByRole("button", { name: "Try again", exact: true }).click();
  await failed.getByText("No Skill, Command or Agent Profile links this Template yet.", { exact: true }).waitFor();
  assert.equal(answers, 3);
});

test("What agents get with it shows the approved links, and what a pending draft changes them to", async (t) => {
  const shipIt = entry(skill("ship-it", "Ship it", { rules: ["paging/orders"] }), {
    approved: 1, draft: 2, draftItem: skill("ship-it", "Ship it", { rules: ["paging/orders", "team/draft-rule"], templates: ["pr-description"] }),
  });
  const page = await openConsole(t, identityFixture({ route: workspace([shipIt, pagingRule, draftRule, prTemplate]) }),
    { initialHash: item("skill:ship-it"), viewport: { width: 1440, height: 900 } });
  const given = page.getByRole("region", { name: "What agents get with it", exact: true });
  await given.getByText("Agents get the approved version of each with this Skill, before they start.", { exact: true }).waitFor();
  const now = given.getByRole("list", { name: "Rules to follow first", exact: true });
  assert.deepEqual(await now.locator("code").allTextContents(), ["rule:paging/orders"], "agents get the approved version's links now");
  await given.getByText("Your draft changes this to:", { exact: true }).waitFor();
  const drafted = given.getByRole("list", { name: "Your draft changes this to: Rules to follow first", exact: true });
  await drafted.getByRole("listitem").filter({ hasText: "team/draft-rule" }).getByText("Not approved", { exact: true }).waitFor();
  assert.deepEqual(await drafted.locator("code").allTextContents(), ["rule:paging/orders", "rule:team/draft-rule"]);
  await given.getByRole("list", { name: "Your draft changes this to: Output format", exact: true })
    .getByText("Approved v1", { exact: true }).waitFor();
  assert.equal(await given.getByRole("list", { name: "Output format", exact: true }).count(), 0, "the approved version links no Template");
});

test("a version page shows a Skill's linked Rule IDs literally", async (t) => {
  const shipIt = entry(skill("ship-it", "Ship it", { rules: ["paging/orders", "team/draft-rule"], templates: ["pr-description"] }));
  const page = await openConsole(t, identityFixture({ route: workspace([shipIt, pagingRule, draftRule, prTemplate]) }),
    { initialHash: "#/library/items/" + encodeURIComponent("skill:ship-it") + "/versions/1", viewport: { width: 1440, height: 900 } });
  const record = page.getByRole("region", { name: "Saved version", exact: true });
  const rules = record.getByRole("definition").filter({ has: page.locator("code", { hasText: "paging/orders" }) });
  await rules.waitFor();
  assert.deepEqual(await rules.locator("code").allTextContents(), ["paging/orders", "team/draft-rule"]);
  await record.getByRole("term").getByText("Rules to follow first", { exact: true }).waitFor();
});

test("a draft save that links an ID no item has shows the server's lint message", async (t) => {
  const dangling = entry(skill("ship-it", "Ship it", { rules: ["team/gone"] }), { approved: null });
  const page = await openConsole(t, identityFixture({
    route: workspace([dangling, pagingRule], (_key, saved, res) => reply(res, 422, {
      error: "invalid_item", detail: "Resolve the lint errors before saving.",
      diagnostics: saved.rules.flatMap((id, index) => id === pagingRule.item.id ? [] : [{ severity: "error", code: "skill_rule_unknown",
        kind: "skill", id: "ship-it", field: "rules." + index, message: "No Rule " + id + " in this workspace." }]),
    })),
  }), { initialHash: item("skill:ship-it"), viewport: { width: 1440, height: 900 } });
  const editor = page.getByRole("form", { name: "Skill editor", exact: true });
  const rules = editor.getByRole("group", { name: "Rules to follow first", exact: true });
  await rules.getByRole("checkbox", { name: "team/gone Not in this workspace", exact: true }).waitFor();
  await rules.getByRole("checkbox", { name: "Check page bounds paging/orders", exact: true }).check();
  await editor.getByRole("button", { name: "Save draft" }).click();
  const diagnostics = page.getByRole("region", { name: "Server diagnostics", exact: true });
  await diagnostics.getByText(/No Rule team\/gone in this workspace\./u).waitFor();
  assert.equal(await diagnostics.getByText(/paging\/orders/u).count(), 0);
});
