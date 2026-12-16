import assert from "node:assert/strict";
import { test } from "node:test";
import { contrastAgainstSurface } from "./contrast.mjs";
import { reply, body, openConsole, identityFixture, chooseOption, toasts } from "./harness.mjs";
import { ruleKey, ruleUrl, ruleItem, version, ruleDetail } from "./fixtures.mjs";

test("a member can fix a Rule length diagnostic and create a draft with a nested ID", async (t) => {
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname !== `${ruleUrl}/draft` || req.method !== "PUT") return false;
      const item = await body(req);
      if (req.headers["if-match"] !== "*" || item.kind !== "rule" || item.id !== "paging/orders"
        || item.summary !== "Check page bounds" || item.body !== "Test missing and empty pages.") {
        reply(res, 400, { error: "bad_draft_request" });
      } else {
        reply(res, 200, { key: ruleKey, draft: { ...version(1, item), etag: '"orders-1"' }, warnings: [{
          kind: "rule", id: "paging/orders", severity: "warning", code: "check_context",
          field: "when.paths", message: "Check that the Rule should apply to all paths.",
        }] });
      }
      return true;
    },
  }));
  await page.getByRole("link", { name: "New draft" }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByLabel("ID", { exact: true }).fill("paging/orders");
  await page.getByRole("tab", { name: "Details", exact: true }).click();
  await page.getByRole("tab", { name: "Scope", exact: true }).click();
  await page.getByRole("textbox", { name: "Path globs" }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
    "all section tabs fit at 320px");
  assert.equal(await page.getByText(/One entry per line; leave blank for none/).count(), 0);
  await page.getByRole("tab", { name: "Content", exact: true }).click();
  const summary = page.getByLabel("Summary", { exact: true });
  await summary.fill("Use cursors for collection endpoints, including pages with no results.");
  assert.equal(await summary.evaluate((element) => element instanceof HTMLTextAreaElement && element.scrollWidth <= element.clientWidth), true);
  await summary.fill("x".repeat(201));
  await page.getByRole("region", { name: "Editor diagnostics" }).getByText(/Limit to 200 characters \(found 201\)/).waitFor();
  const save = page.getByRole("button", { name: "Save draft" });
  assert.equal(await save.isDisabled(), true);
  await page.getByLabel("Summary", { exact: true }).fill("Check page bounds");
  await page.getByLabel("Body", { exact: true }).fill("Test missing and empty pages.");
  await save.click();
  await toasts(page).getByText("Draft v1 saved", { exact: true }).waitFor();
  await page.getByRole("region", { name: "Save warnings" }).getByText(/Check that the Rule should apply to all paths/).waitFor();
});

test("a stale Rule edit keeps the input until the member explicitly loads the latest draft", async (t) => {
  let editedElsewhere = false;
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === "/api/items") {
        reply(res, 200, { items: [{
          key: ruleKey, kind: "rule", id: ruleItem.id, draftVersion: 1, approvedVersion: 1, etag: '"orders-1"',
        }], next: null });
      } else if (url.pathname === ruleUrl) {
        reply(res, 200, editedElsewhere ? ruleDetail(2, { ...ruleItem, summary: "Updated from another tab" }) : ruleDetail(1));
      } else if (url.pathname === `${ruleUrl}/draft` && req.method === "PUT") {
        const draft = await body(req);
        const ifMatch = req.headers["if-match"];
        if (ifMatch === '"orders-1"' && draft.summary === "My changes") {
          editedElsewhere = true;
          reply(res, 412, { error: "stale_draft" });
        } else if (ifMatch === '"orders-2"' && draft.summary === "Merged edits") {
          reply(res, 200, { key: ruleKey, draft: ruleDetail(3, draft).draft, warnings: [] });
        } else {
          reply(res, 400, { error: "bad_draft_request" });
        }
      } else return false;
      return true;
    },
  }));
  await page.getByRole("link", { name: "paging/orders" }).click();
  const summary = page.getByLabel("Summary", { exact: true });
  await summary.fill("My changes");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("alert").getByText(/your edits are still here/i).waitFor();
  assert.equal(await summary.inputValue(), "My changes");
  await page.getByRole("button", { name: "Discard edits and load latest draft" }).click();
  assert.equal(await summary.inputValue(), "Updated from another tab");
  await summary.fill("Merged edits");
  await page.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v3 saved", { exact: true }).waitFor();
});

test("a Kind switch keeps edited draft fields until the author discards them", async (t) => {
  const page = await openConsole(t, identityFixture());
  await page.getByRole("link", { name: "New draft" }).click();
  const tray = page.getByRole("radiogroup", { name: "What are you drafting?" });
  const rule = tray.getByRole("radio", { name: "Rule", exact: true });
  const project = tray.getByRole("radio", { name: "Project", exact: true });
  const content = page.getByRole("tab", { name: "Content", exact: true });
  const id = page.getByRole("textbox", { name: "ID", exact: true });
  await id.fill("team/unsaved-rule");

  await project.click();
  const dialog = page.getByRole("alertdialog", { name: "Discard unsaved changes?" });
  const keepEditing = dialog.getByRole("button", { name: "Keep editing", exact: true });
  await keepEditing.and(page.locator(":focus")).waitFor();
  await keepEditing.click();
  await rule.and(page.locator(":focus")).waitFor();
  assert.equal(await rule.isChecked(), true);
  assert.equal(await content.getAttribute("aria-selected"), "true");
  assert.equal(await id.inputValue(), "team/unsaved-rule");

  await project.click();
  await dialog.getByRole("button", { name: "Discard and switch", exact: true }).click();
  await page.getByRole("tab", { name: "Commands", exact: true }).click();
  assert.equal(await page.getByRole("textbox", { name: "Test command", exact: true }).inputValue(), "pnpm test");
  assert.equal(await project.isChecked(), true);
});

test("Escape cancels a keyboard Kind switch without losing invalid JSON", async (t) => {
  const page = await openConsole(t, identityFixture(), { reducedMotion: "reduce" });
  await page.getByRole("link", { name: "New draft" }).press("Enter");
  await page.setViewportSize({ width: 320, height: 640 });
  const json = page.getByRole("tab", { name: "JSON", exact: true });
  await json.press("Enter");
  const source = page.getByRole("textbox", { name: "Authored JSON", exact: true });
  const starter = await source.inputValue();
  await source.press("ControlOrMeta+a");
  await page.keyboard.insertText("{");
  await page.getByRole("region", { name: "Editor diagnostics" }).getByText(/JSON:/).waitFor();

  // Arrow keys choose as they move along the tray, so moving off Rule asks before discarding.
  const rule = page.getByRole("radiogroup", { name: "What are you drafting?" }).getByRole("radio", { name: "Rule", exact: true });
  await rule.focus();
  await page.keyboard.press("ArrowRight");
  const dialog = page.getByRole("alertdialog", { name: "Discard unsaved changes?" });
  const keepEditing = dialog.getByRole("button", { name: "Keep editing", exact: true });
  await keepEditing.and(page.locator(":focus-visible")).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "opening the confirmation at 320px does not cause page overflow");
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
    for (const width of [320, 360, 1280]) {
      await page.setViewportSize({ width, height: 640 });
      assert.ok(await dialog.evaluate((element) => {
        const { left, right } = element.getBoundingClientRect();
        return left >= 0 && right <= innerWidth && element.scrollWidth <= element.clientWidth;
      }), `confirmation fits at ${width}px in ${theme}`);
    }
    assert.ok(await keepEditing.evaluate(contrastAgainstSurface, "color") >= 4.5, `${theme} button text`);
    assert.ok(await keepEditing.evaluate(contrastAgainstSurface, "outlineColor") >= 3, `${theme} focus ring`);
  }
  await page.keyboard.press("Escape");
  await rule.and(page.locator(":focus")).waitFor();
  assert.equal(await rule.isChecked(), true);
  assert.equal(await json.getAttribute("aria-selected"), "true");
  assert.equal(await source.inputValue(), "{");

  await source.fill(starter);
  await chooseOption(page.getByRole("combobox", { name: "More kinds", exact: true }), "Fixture");
  await page.getByRole("form", { name: "Fixture editor", exact: true }).waitFor();
});

test("restoring starter fields lets a Kind switch proceed without a warning", async (t) => {
  const page = await openConsole(t, identityFixture({
    classificationEnabled: true,
    route(_req, res, url) {
      if (url.pathname !== "/api/classification/labels") return false;
      reply(res, 200, { labels: [{ facet: "tags", value: "testing" }] });
      return true;
    },
  }));
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("tab", { name: "Details", exact: true }).click();
  await page.getByRole("combobox", { name: "Tags", exact: true }).click();
  const tag = page.getByRole("listbox").getByRole("option", { name: "testing", exact: true });
  await tag.click();
  await tag.click();
  await page.keyboard.press("Escape");

  await page.getByRole("radiogroup", { name: "What are you drafting?" }).getByRole("radio", { name: "Project", exact: true }).click();
  await page.getByRole("form", { name: "Project editor", exact: true }).waitFor();

  const protectedPaths = page.getByRole("textbox", { name: "Do not touch", exact: true });
  await page.getByRole("tab", { name: "Commands", exact: true }).click();
  await protectedPaths.fill("internal/**");
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  await page.getByRole("tab", { name: "Commands", exact: true }).click();
  assert.equal(await protectedPaths.inputValue(), "internal/**");
  await protectedPaths.fill("");
  await chooseOption(page.getByRole("combobox", { name: "More kinds", exact: true }), "Stack");
  await page.getByRole("form", { name: "Stack editor", exact: true }).waitFor();
});

test("a completed save dismisses a Kind warning for the draft being saved", async (t) => {
  const { promise: pendingSave, resolve: finishSave } = Promise.withResolvers();
  const key = "rule:team/check-boundaries";
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (req.method !== "PUT" || url.pathname !== `/api/items/${encodeURIComponent(key)}/draft`) return false;
      const item = await body(req);
      await pendingSave;
      reply(res, 200, { key, draft: { ...version(1, item), etag: '"saved"' }, warnings: [] });
      return true;
    },
  }));
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("textbox", { name: "ID", exact: true }).fill("team/check-boundaries");
  await page.getByRole("textbox", { name: "Summary", exact: true }).fill("Save my Rule");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  const dialog = page.getByRole("alertdialog", { name: "Discard unsaved changes?" });
  try {
    await page.getByRole("radiogroup", { name: "What are you drafting?" }).getByRole("radio", { name: "Project", exact: true }).click();
    await dialog.waitFor();
  } finally {
    finishSave();
  }
  await dialog.waitFor({ state: "hidden" });
  await toasts(page).getByText("Draft v1 saved", { exact: true }).waitFor();
});

test("a delayed save cannot replace edits after a confirmed Kind switch", async (t) => {
  const { promise: pendingSave, resolve: finishSave } = Promise.withResolvers();
  const ruleKey = "rule:team/check-boundaries";
  const projectKey = "project:example-app";
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (req.method !== "PUT") return false;
      const key = [ruleKey, projectKey].find((key) => url.pathname === `/api/items/${encodeURIComponent(key)}/draft`);
      if (!key) return false;
      const item = await body(req);
      if (key === ruleKey) await pendingSave;
      else assert.equal(item.config.test, "pnpm test:replacement");
      reply(res, 200, { key, draft: { ...version(1, item), etag: '"saved"' }, warnings: [] });
      return true;
    },
  }));
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("textbox", { name: "ID", exact: true }).fill("team/check-boundaries");
  await page.getByRole("textbox", { name: "Summary", exact: true }).fill("Save my Rule");
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  const previousResponse = page.waitForResponse((response) =>
    response.request().method() === "PUT" && response.url().endsWith(`/api/items/${encodeURIComponent(ruleKey)}/draft`));
  const command = page.getByRole("textbox", { name: "Test command", exact: true });
  try {
    await save.click();
    await page.getByRole("radiogroup", { name: "What are you drafting?" }).getByRole("radio", { name: "Project", exact: true }).click();
    await page.getByRole("alertdialog", { name: "Discard unsaved changes?" })
      .getByRole("button", { name: "Discard and switch", exact: true }).click();
    await page.getByRole("tab", { name: "Commands", exact: true }).click();
    await command.fill("pnpm test:replacement");
  } finally {
    finishSave();
  }
  await (await previousResponse).finished();
  await save.click();
  const savedLink = page.getByRole("link", { name: "Open draft", exact: true });
  assert.equal(await savedLink.getAttribute("href"), "#/library/items/project%3Aexample-app");
});

test("the nine draft kinds are available and an Agent Profile can be saved from corrected JSON", async (t) => {
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname !== "/api/items/agent%3Areviewer/draft" || req.method !== "PUT") return false;
      const item = await body(req);
      if (item.kind !== "agent" || !item.done.includes("Boundary cases are covered.")) {
        reply(res, 400, { error: "bad_agent_request" });
      } else {
        reply(res, 200, { key: "agent:reviewer", draft: { ...version(1, item), etag: '"reviewer-1"' }, warnings: [] });
      }
      return true;
    },
  }));
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("heading", { name: "New draft", exact: true }).waitFor();
  const tray = page.getByRole("radiogroup", { name: "What are you drafting?" });
  assert.deepEqual(await tray.getByRole("radio").allTextContents(), ["Rule", "Project", "Agent Profile"]);
  await page.getByRole("combobox", { name: "More kinds", exact: true }).click();
  const choices = page.getByRole("listbox");
  await choices.waitFor();
  assert.deepEqual(await choices.getByRole("option").allTextContents(), ["Stack", "Kit", "Settings", "Fixture", "Skill", "Template", "Command"]);
  await page.keyboard.press("Escape");
  await choices.waitFor({ state: "hidden" });
  await tray.getByRole("radio", { name: "Agent Profile", exact: true }).click();
  await page.getByRole("form", { name: "Agent Profile editor", exact: true }).waitFor();
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  const source = page.getByRole("textbox", { name: "Authored JSON", exact: true });
  const starter = JSON.parse(await source.inputValue());
  const originalHeight = await source.evaluate((element) => element.clientHeight);
  await source.fill("{");
  assert.ok(await source.evaluate((element) => element.clientHeight) < originalHeight,
    "short JSON should not take the same height as the longer starter");
  await page.getByRole("region", { name: "Editor diagnostics" }).getByText(/JSON:/).waitFor();
  assert.equal(await page.getByRole("button", { name: "Save draft" }).isDisabled(), true);
  await source.fill(JSON.stringify({ ...starter, id: "reviewer", done: ["Boundary cases are covered."] }));
  await page.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v1 saved", { exact: true }).waitFor();
});

test("an Agent Profile can set and clear Claude Code model and effort without losing other native settings", async (t) => {
  const key = "agent:reviewer";
  const path = "/api/items/agent%3Areviewer";
  const item = {
    kind: "agent", id: "reviewer", instructions: "Review boundaries.", done: ["Check behavior."],
    rules: [], kits: [], brief_cap: 6000, skip: false,
    native: { description: "Review changes.", tools: ["Read"], disallowedTools: ["Write"], omit_claude_md: false },
  };
  let written;
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === "/api/items") {
        reply(res, 200, { items: [{ key, kind: item.kind, id: item.id, draftVersion: 1, approvedVersion: null }], next: null });
      } else if (url.pathname === path) {
        reply(res, 200, { key, kind: item.kind, id: item.id, draft: { ...version(1, item), etag: '"reviewer-1"' },
          approved: null, versions: [version(1, item)] });
      } else if (url.pathname === `${path}/draft` && req.method === "PUT") {
        written = await body(req);
        reply(res, 200, { key, draft: { ...version(2, written), etag: '"reviewer-2"' }, warnings: [] });
      } else return false;
      return true;
    },
  }));
  await page.getByRole("link", { name: "reviewer Agent Profile Not approved Draft v1", exact: true }).click();
  const model = page.getByLabel("Model", { exact: true });
  const effort = page.getByLabel("Effort", { exact: true });
  await model.waitFor();
  assert.equal(await page.getByLabel("ID", { exact: true }).count(), 0, "the heading already shows the locked profile ID");
  const instructions = page.getByRole("textbox", { name: "Instructions", exact: true });
  const checklist = page.getByRole("textbox", { name: "Definition of done", exact: true });
  for (const editor of [instructions, checklist]) {
    assert.ok(await editor.evaluate((field) => {
      const style = getComputedStyle(field);
      return field.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
        >= 3 * parseFloat(style.lineHeight);
    }), "even short content leaves at least three writable lines");
  }
  const [prose, modelBox, effortBox, description] = await Promise.all([
    instructions.boundingBox(), model.boundingBox(), effort.boundingBox(),
    page.getByRole("textbox", { name: "Claude Code description", exact: true }).boundingBox(),
  ]);
  assert.ok(Math.abs(modelBox.width - effortBox.width) <= 1, "model and effort share the settings row evenly");
  assert.ok(Math.abs(modelBox.y - effortBox.y) <= 1, "the settings controls share a baseline");
  assert.ok(Math.abs(description.x - prose.x) <= 1 && Math.abs(description.width - prose.width) <= 1,
    "the description lines up with the fields above it");
  await page.setViewportSize({ width: 320, height: 800 });
  const narrowModel = await model.boundingBox();
  const narrowEffort = await effort.boundingBox();
  assert.ok(narrowEffort.y >= narrowModel.y + narrowModel.height, "settings stack in a narrow editor");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await chooseOption(model, "Sonnet (latest)");
  await chooseOption(effort, "High");
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  const source = page.getByRole("textbox", { name: "Authored JSON", exact: true });
  assert.deepEqual(JSON.parse(await source.inputValue()).native, { ...item.native, model: "sonnet", effort: "high" });
  await page.getByRole("tab", { name: "Fields", exact: true }).click();
  await chooseOption(page.getByRole("combobox", { name: "Effort", exact: true }), "Use Claude Code default");
  await page.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v2 saved", { exact: true }).waitFor();
  assert.deepEqual(written.native, { ...item.native, model: "sonnet" });
});

test("Agent Profile model and effort use the same picker", async (t) => {
  const key = "agent:reviewer";
  const path = "/api/items/agent%3Areviewer";
  const item = {
    kind: "agent", id: "reviewer", instructions: "Review boundaries.", done: ["Check behavior."],
    rules: [], kits: [], brief_cap: 6000, skip: false, native: { description: "Review changes.", model: "opus", effort: "xhigh" },
  };
  let written;
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === path) {
        reply(res, 200, { key, kind: item.kind, id: item.id, draft: { ...version(1, item), etag: '"reviewer-1"' },
          approved: null, versions: [version(1, item)] });
      } else if (url.pathname === `${path}/draft` && req.method === "PUT") {
        written = await body(req);
        reply(res, 200, { key, draft: { ...version(2, written), etag: '"reviewer-2"' }, warnings: [] });
      } else return false;
      return true;
    },
  }), { initialHash: "#/library/items/agent%3Areviewer" });
  const settings = page.getByRole("region", { name: "Claude Code settings" });
  const model = settings.getByRole("combobox", { name: "Model", exact: true });
  const effort = settings.getByRole("combobox", { name: "Effort", exact: true });
  await model.filter({ hasText: "Opus (latest)" }).waitFor();
  assert.equal(await effort.innerText(), "Extra high");
  assert.equal(await settings.getByRole("combobox", { name: "Provider" }).count(), 0, "a profile is always Claude Code");
  await settings.getByText("Checked against Claude Code docs on 2026-12-12").waitFor();

  await model.click();
  const list = page.getByRole("listbox");
  await list.getByRole("option").first().waitFor();
  assert.deepEqual(await list.getByRole("group").evaluateAll((groups) => groups.map((group) => group.getAttribute("aria-labelledby") &&
    document.getElementById(group.getAttribute("aria-labelledby")).textContent)), ["Latest (alias)", "Pinned", "Legacy"]);
  await list.getByRole("group", { name: "Legacy" }).getByRole("option", { name: "Claude Opus 4.6", exact: true }).click();
  await list.waitFor({ state: "detached" });
  await effort.filter({ hasText: "Use Claude Code default" }).waitFor();
  await settings.getByRole("status").filter({ hasText: "Claude Opus 4.6 doesn’t offer Extra high" }).waitFor({ state: "attached" });
  await effort.click();
  await list.getByRole("option").first().waitFor();
  assert.deepEqual(await list.getByRole("option").allTextContents(), ["Use Claude Code default", "Low", "Medium", "High", "Max"]);
  await list.getByRole("option", { name: "Max", exact: true }).click();

  // "opus" on the way to "opus-next" is a registry alias; the field keeps the typed text anyway.
  await chooseOption(model, "Custom model…");
  const custom = settings.getByRole("textbox", { name: "Custom model ID", exact: true });
  await custom.pressSequentially("opus-next ");
  assert.equal(await custom.inputValue(), "opus-next ");
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  assert.equal(JSON.parse(await page.getByRole("textbox", { name: "Authored JSON", exact: true }).inputValue()).native.model, "opus-next");
  await page.getByRole("tab", { name: "Fields", exact: true }).click();
  assert.equal(await custom.inputValue(), "opus-next");

  await chooseOption(model, "Default");
  await page.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v2 saved", { exact: true }).waitFor();
  assert.deepEqual(written.native, { description: "Review changes.", effort: "max" });
});

test("a Project editor preserves its config when switching views and shows server validation on save", async (t) => {
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname !== "/api/items/project%3Aexample-app/draft" || req.method !== "PUT") return false;
      const item = await body(req);
      if (item.config.test === "pnpm test:browser" && item.match.roots[0] === "**/console") {
        reply(res, 422, { error: "invalid_item", diagnostics: [{
          kind: "project", id: item.id, severity: "error", code: "missing_script",
          field: "config.test", message: "Use a command available in this project.",
        }] });
      } else {
        reply(res, 400, { error: "bad_project_request" });
      }
      return true;
    },
  }));
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("heading", { name: "New draft", exact: true }).waitFor();
  await page.getByRole("radiogroup", { name: "What are you drafting?" }).getByRole("radio", { name: "Project", exact: true }).click();
  await page.getByRole("textbox", { name: "Root globs" }).fill("**/console");
  await page.getByRole("tab", { name: "Commands", exact: true }).click();
  await page.getByRole("textbox", { name: "Test command" }).fill("pnpm test:browser");
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  const json = JSON.parse(await page.getByRole("textbox", { name: "Authored JSON" }).inputValue());
  assert.equal(json.config.test, "pnpm test:browser");
  assert.equal(json.match.roots[0], "**/console");
  await page.getByRole("tab", { name: "Commands", exact: true }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("region", { name: "Server diagnostics" }).getByText(/Use a command available in this project/).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "Test command" }).inputValue(), "pnpm test:browser");
});

test("item history opens the selected immutable version rather than the current draft", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname === "/api/items") {
        reply(res, 200, { items: [{
          key: ruleKey, kind: "rule", id: ruleItem.id, draftVersion: 2, approvedVersion: 1, etag: '"orders-2"',
        }], next: null });
      } else if (url.pathname === ruleUrl) {
        reply(res, 200, ruleDetail(2, { ...ruleItem, summary: "Current draft summary" }));
      } else if (url.pathname === `${ruleUrl}/versions/1`) {
        reply(res, 200, { ...version(1, { ...ruleItem, summary: "Original version summary" }), digest: "aa11bb22cc33" });
      } else return false;
      return true;
    },
  }));
  await page.getByRole("link", { name: "paging/orders" }).click();
  await page.getByRole("button", { name: "Version history (2)", exact: true }).click();
  const history = page.getByRole("region", { name: "Version history" });
  await history.getByRole("link", { name: "Version 2 Draft", exact: true }).waitFor();
  await history.getByRole("link", { name: "Version 1 Approved", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "Original version summary", exact: true }).waitFor();
  await page.locator(".detail-kicker").getByText("Version 1", { exact: true }).waitFor();
  await page.getByText("aa11bb22cc33", { exact: true }).waitFor();
  await page.getByText(/Original version summary/).waitFor();
  assert.equal(await page.getByText(/Current draft summary/).count(), 0);
  const source = page.getByRole("region", { name: "Saved version source", exact: true });
  assert.equal(await source.isVisible(), false);
  await page.getByRole("button", { name: "View JSON", exact: true }).click();
  await source.waitFor();
});

test("editing a Kit file can refresh the UTF-8 bytes and hash needed to save it", async (t) => {
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname !== "/api/items/kit%3Areview/draft" || req.method !== "PUT") return false;
      const item = await body(req);
      const file = item.files[0];
      if (file.body !== "Café checklist.\n" || file.bytes !== 17 ||
        file.sha256 !== "5101a9e687c3a347ccca68a2a8cd7b81c8ec8c6595d505f20ff16c15b529e0bf") {
        reply(res, 422, { error: "metadata_mismatch" });
      } else {
        reply(res, 200, { key: "kit:review", draft: { ...version(1, item), etag: '"kit-1"' }, warnings: [] });
      }
      return true;
    },
  }));
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("heading", { name: "New draft", exact: true }).waitFor();
  await chooseOption(page.getByRole("combobox", { name: "More kinds", exact: true }), "Kit");
  const json = page.getByRole("textbox", { name: "Authored JSON" });
  const starter = JSON.parse(await json.inputValue());
  starter.files = [{ path: "checklist.md", body: "Café checklist.\n" }];
  await json.fill(JSON.stringify(starter));
  await page.getByRole("button", { name: "Refresh Kit file metadata" }).click();
  await page.getByText("Refreshed Kit file metadata.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Save draft" }).click();
  await toasts(page).getByText("Draft v1 saved", { exact: true }).waitFor();
});

test("a teammate can edit a collaborative draft but cannot submit somebody else’s saved version", async (t) => {
  const page = await openConsole(t, identityFixture({
    persona: "maintainer",
    route(_req, res, url) {
      if (url.pathname === "/api/items") {
        reply(res, 200, { items: [{
          key: ruleKey, kind: "rule", id: ruleItem.id, draftVersion: 2, approvedVersion: 1, etag: '"orders-2"',
        }], next: null });
      } else if (url.pathname === ruleUrl) {
        reply(res, 200, ruleDetail(2));
      } else return false;
      return true;
    },
  }));
  await page.getByRole("link", { name: "paging/orders" }).click();
  await page.locator(".state-cell[data-side=proposed]").getByText(/Only the author of the saved draft can submit it for review\./).waitFor();
  assert.equal(await page.getByRole("button", { name: "Submit for review" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Save draft" }).isEnabled(), true);
});

const changedDraft = { ...ruleItem, body: "Test missing, empty and final pages." };
const approvedRoute = (draft) => (_req, res, url) => {
  if (url.pathname === "/api/items") {
    reply(res, 200, { items: [{ key: ruleKey, kind: "rule", id: ruleItem.id, draftVersion: 2, approvedVersion: 1, etag: '"orders-2"' }], next: null });
  } else if (url.pathname === ruleUrl) {
    reply(res, 200, ruleDetail(2, draft));
  } else return false;
  return true;
};

test("the editor lists the fields that differ from the approved version as you type", async (t) => {
  const page = await openConsole(t, identityFixture({ route: approvedRoute(changedDraft) }));
  await page.getByRole("link", { name: "paging/orders" }).click();
  // What differs is said once, in the state strip's Proposed cell.
  const proposed = page.locator(".state-cell[data-side=proposed]");
  await proposed.getByText("Changes: Body", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "Content, has changes", exact: true }).waitFor();
  assert.equal(await page.getByRole("tab", { name: "Scope", exact: true }).count(), 1);
  await page.getByLabel("Summary", { exact: true }).fill("Check every page bound");
  await proposed.getByText("Changes: Summary, Body", { exact: true }).waitFor();
  await page.getByLabel("Summary", { exact: true }).fill(ruleItem.summary);
  await page.getByLabel("Body", { exact: true }).fill(ruleItem.body);
  await page.getByRole("tab", { name: "Content", exact: true }).waitFor();
  assert.equal(await proposed.getByText(/^Changes:/).count(), 0);
});

test("invalid JSON hides the change line instead of failing", async (t) => {
  const page = await openConsole(t, identityFixture({ route: approvedRoute(changedDraft) }));
  await page.getByRole("link", { name: "paging/orders" }).click();
  await page.getByText("Changes: Body", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  await page.getByRole("textbox", { name: "Authored JSON" }).fill("{ not json");
  await page.getByRole("region", { name: "Editor diagnostics" }).waitFor();
  assert.equal(await page.getByText(/^Changes:/).count(), 0);
});

test("a new item shows no change line", async (t) => {
  const page = await openConsole(t, identityFixture());
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByLabel("ID", { exact: true }).waitFor();
  assert.equal(await page.getByText(/^Changes:/).count(), 0);
});


test("New draft asks what you are drafting in a tray with a line about the kind", async (t) => {
  const page = await openConsole(t, identityFixture(), { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("heading", { level: 1, name: "New draft", exact: true }).waitFor();
  const tray = page.getByRole("radiogroup", { name: "What are you drafting?" });
  assert.deepEqual(await tray.getByRole("radio").allTextContents(), ["Rule", "Project", "Agent Profile"]);
  assert.equal(await tray.getByRole("radio", { name: "Rule", exact: true }).isChecked(), true);
  await page.getByText("What are you drafting?", { exact: true }).waitFor();
  await page.getByText(/^Guidance an agent follows when the scope matches\./).waitFor();
  assert.match(await page.getByRole("textbox", { name: "ID", exact: true }).getAttribute("placeholder"), /^e\.g\. /);
  assert.match(await page.getByRole("textbox", { name: "Summary", exact: true }).getAttribute("placeholder"), /^e\.g\. /);
  await chooseOption(page.getByRole("combobox", { name: "More kinds", exact: true }), "Skill");
  await page.getByRole("form", { name: "Skill editor", exact: true }).waitFor();
  await page.getByText("Teaches agents how to do a kind of work.", { exact: true }).waitFor();
  assert.equal(await tray.getByRole("radio", { checked: true }).count(), 0);
});
