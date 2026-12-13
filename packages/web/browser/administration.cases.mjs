import assert from "node:assert/strict";
import { test } from "node:test";
import { contrastAgainstSurface } from "./contrast.mjs";
import { reply, body, openConsole, identityFixture, endDemoSession, holdButton, toasts } from "./harness.mjs";
import { createdAt } from "./fixtures.mjs";

async function openAdminTokenFixture(t, { pendingIssue } = {}) {
  const credentials = "/api/mcp/tokens";
  const secret = "synthetic-token-for-browser-test-only";
  const token = { id: "token-test", name: "Laptop", recipientEmail: "member@example.test", prefix: "std_mcp_test", createdAt, expiresAt: "2099-12-01T00:00:00Z" };
  let active = false;
  const { promise: issueStarted, resolve: startIssue } = Promise.withResolvers();
  const page = await openConsole(t, identityFixture({
    persona: null, devSignIn: true, mcpConnect: true,
    async route(req, res, url, role) {
      if (url.pathname === "/api/members" && role === "admin") {
        reply(res, 200, { members: [
          { email: "member@example.test", role: "member", disabled: false },
          { email: "disabled@example.test", role: "member", disabled: true },
        ] });
        return true;
      }
      if (req.method === "GET" && url.pathname === credentials) {
        reply(res, 200, { tokens: active ? [token] : [] });
      } else if (req.method === "POST" && url.pathname === credentials) {
        assert.equal(role, "admin");
        assert.deepEqual(await body(req), { name: "Laptop", recipientEmail: "member@example.test" });
        startIssue();
        if (pendingIssue) await pendingIssue;
        active = true;
        reply(res, 201, { secret, token });
      } else if (req.method === "DELETE" && url.pathname === `${credentials}/${token.id}`) {
        assert.equal(role, "admin");
        active = false;
        reply(res, 204);
      } else return false;
      return true;
    },
  }));
  await page.getByRole("button", { name: "Continue as admin", exact: true }).click();
  return { page, secret, issueStarted };
}

test("an admin issues a token to the selected member and only the admin can manage it", async (t) => {
  const { page, secret } = await openAdminTokenFixture(t);
  await page.getByRole("link", { name: "Connect MCP", exact: true }).click();
  await page.getByRole("heading", { name: "Connect MCP", exact: true }).waitFor();
  const recipient = page.getByRole("combobox", { name: "Recipient", exact: true });
  await recipient.click();
  const choices = page.getByRole("listbox");
  await choices.waitFor();
  assert.equal(await choices.getByRole("option", { name: "disabled@example.test", exact: true }).count(), 0);
  await choices.getByRole("option", { name: "member@example.test", exact: true }).click();
  await page.keyboard.press("Tab");
  await recipient.focus();
  assert.equal(await recipient.evaluate((element) => {
    const style = getComputedStyle(element);
    return element.matches(":focus-visible") && style.outlineStyle === "solid"
      && parseFloat(style.outlineWidth) >= 2 && parseFloat(style.outlineOffset) <= 0;
  }), true, "the selector should have a visible focus ring without a detached second outline");
  await page.getByLabel("Token name", { exact: true }).fill("Laptop");
  await page.getByRole("button", { name: "Generate token", exact: true }).click();
  const revealed = page.getByRole("textbox", { name: "New MCP token", exact: true });
  assert.ok((await revealed.inputValue()) === secret);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await revealed.waitFor({ state: "detached" });
  await page.reload();
  await page.getByText("std_mcp_test", { exact: true }).waitFor();
  assert.equal(await revealed.count(), 0);
  await endDemoSession(page);
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  await page.getByRole("heading", { name: "Set up your MCP client", exact: true }).waitFor();
  await page.getByText("std_mcp_test", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Generate token", exact: true }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Hold to revoke Laptop", exact: true }).count(), 0);
  assert.equal(await revealed.count(), 0);
  await page.getByRole("button", { name: "View JSON", exact: true }).click();
  const config = await page.getByText(/Bearer \$\{MUSTER_MCP_TOKEN\}/).textContent();
  assert.ok(!config.includes(secret));
  await endDemoSession(page);
  await page.getByRole("button", { name: "Continue as admin", exact: true }).click();
  await holdButton(page.getByRole("button", { name: "Hold to revoke Laptop", exact: true }));
  await toasts(page).getByText("Token revoked", { exact: true }).waitFor();
  await page.getByText("No active tokens.", { exact: true }).waitFor();
});

async function revealTokenByKeyboard(page) {
  await page.getByRole("link", { name: "Connect MCP", exact: true }).press("Enter");
  await page.getByText("No active tokens.", { exact: true }).waitFor();
  const recipient = page.getByRole("combobox", { name: "Recipient", exact: true });
  await recipient.and(page.locator(":enabled")).waitFor();
  await recipient.press("Enter");
  await page.getByRole("option", { name: "member@example.test", exact: true }).waitFor();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.getByRole("listbox").waitFor({ state: "hidden" });
  await recipient.and(page.locator(":focus")).waitFor();
  await page.keyboard.press("Tab");
  await page.getByLabel("Token name", { exact: true }).and(page.locator(":focus")).waitFor();
  await page.keyboard.type("Laptop");
  await page.keyboard.press("Tab");
  await page.getByRole("button", { name: "Generate token", exact: true }).and(page.locator(":focus")).waitFor();
  await page.keyboard.press("Enter");
}

test("staying during pending MCP token issuance preserves focus and the handoff", async (t) => {
  const { promise: pendingIssue, resolve: finishIssue } = Promise.withResolvers();
  const { page, secret, issueStarted } = await openAdminTokenFixture(t, { pendingIssue });
  const members = page.getByRole("link", { name: "Members", exact: true });
  const token = page.getByRole("textbox", { name: "New MCP token", exact: true });
  const status = page.getByRole("region", { name: "Issue an MCP token", exact: true }).getByRole("status");
  const pending = page.getByRole("alertdialog", { name: "Leave while issuing an MCP token?", exact: true });
  const stay = pending.getByRole("button", { name: "Stay here", exact: true });
  const focused = page.locator(":focus");
  try {
    await revealTokenByKeyboard(page);
    await issueStarted;
    await members.press("Enter");
    await stay.and(focused).waitFor();
    assert.match(await pending.textContent(), /may still be issued and stay active/i);
    await page.keyboard.press("Escape");
    await pending.waitFor({ state: "hidden" });
    await page.waitForURL(/#\/connect-mcp$/);
    await status.and(focused).getByText(/issuing MCP token/i).waitFor();
    assert.equal(await token.count(), 0);

    await page.setViewportSize({ width: 360, height: 640 });
    await endDemoSession(page, { keyboard: true });
    await stay.and(focused).waitFor();
  } finally {
    finishIssue();
  }
  const ready = page.getByRole("alertdialog", { name: "Leave this one-time token?", exact: true });
  await ready.getByRole("button", { name: "Keep token", exact: true }).and(focused).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Workspace navigation", exact: true }).waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "One-time MCP token", exact: true }).and(focused).waitFor();
  await status.getByText("MCP token ready to copy.", { exact: true }).waitFor();
  assert.ok((await token.inputValue()) === secret);
  await page.getByRole("button", { name: "Done", exact: true }).press("Enter");
  await page.setViewportSize({ width: 1280, height: 720 });
  await members.press("Enter");
  await page.getByRole("heading", { name: "Members", exact: true }).waitFor();
});

test("the admin can end the demo during a stalled token request without exposing its late result", async (t) => {
  const { promise: pendingIssue, resolve: finishIssue } = Promise.withResolvers();
  const { page, issueStarted } = await openAdminTokenFixture(t, { pendingIssue });
  const token = page.getByRole("textbox", { name: "New MCP token", exact: true });
  try {
    await revealTokenByKeyboard(page);
    await issueStarted;
    await endDemoSession(page, { keyboard: true });
    const leave = page.getByRole("alertdialog", { name: "Leave while issuing an MCP token?", exact: true });
    await leave.getByRole("button", { name: "Leave anyway", exact: true }).press("Enter");
    await page.getByRole("heading", { name: "Choose a demo identity", exact: true }).waitFor();
    assert.equal(await token.count(), 0);
    await page.getByRole("main").and(page.locator(":focus")).waitFor();
  } finally {
    finishIssue();
  }
  await page.getByRole("button", { name: "Continue as admin", exact: true }).press("Enter");
  await page.getByRole("list", { name: "Active MCP tokens", exact: true }).getByText("std_mcp_test", { exact: true }).waitFor();
  assert.equal(await token.count(), 0);
});

test("a keyboard token handoff announces readiness and allows manual selection after copy fails", async (t) => {
  const { page, secret } = await openAdminTokenFixture(t);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async () => { throw new Error("Clipboard unavailable in fixture"); } },
    });
  });
  await revealTokenByKeyboard(page);
  const focused = page.locator(":focus");
  const reveal = page.getByRole("region", { name: "One-time MCP token", exact: true });
  await reveal.getByRole("heading", { name: "One-time MCP token", exact: true }).and(focused).waitFor();
  const status = page.getByRole("region", { name: "Issue an MCP token", exact: true }).getByRole("status");
  await status.getByText("MCP token ready to copy.", { exact: true }).waitFor();
  assert.equal(await page.evaluate((secret) =>
    !location.href.includes(secret) && !JSON.stringify({ ...sessionStorage, ...localStorage }).includes(secret) &&
    [...document.querySelectorAll("[aria-live], [role=status], [role=alert]")].every((node) => !node.textContent.includes(secret)),
  secret), true);

  const token = reveal.getByRole("textbox", { name: "New MCP token", exact: true });
  await page.keyboard.press("Tab");
  await token.and(focused).waitFor();
  await page.keyboard.press("Tab");
  await reveal.getByRole("button", { name: "Copy token", exact: true }).and(focused).waitFor();
  await page.keyboard.press("Enter");
  await status.getByText("Clipboard unavailable. Select the text to copy it manually.", { exact: true }).waitFor();
  await page.keyboard.press("Shift+Tab");
  await token.and(focused).waitFor();
  assert.ok((await token.inputValue()) === secret);
  assert.equal(await token.evaluate((input) => input.selectionStart === 0 && input.selectionEnd === input.value.length), true);

  await reveal.getByRole("button", { name: "Done", exact: true }).press("Enter");
  await token.waitFor({ state: "detached" });
  await page.getByLabel("Token name", { exact: true }).and(focused).waitFor();
  await page.getByRole("link", { name: "Standards", exact: true }).press("Enter");
  await page.getByRole("heading", { name: "Standards", exact: true }).waitFor();
});

test("Done preserves the one-time token while a pending clipboard write can still fail", async (t) => {
  const { page, secret } = await openAdminTokenFixture(t);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => new Promise((_resolve, reject) => {
        window.rejectTokenCopy = () => reject(new Error("Clipboard unavailable in fixture"));
      }) },
    });
  });
  await revealTokenByKeyboard(page);
  const reveal = page.getByRole("region", { name: "One-time MCP token", exact: true });
  const token = reveal.getByRole("textbox", { name: "New MCP token", exact: true });
  const copy = reveal.getByRole("button", { name: "Copy token", exact: true });
  const done = reveal.getByRole("button", { name: "Done", exact: true });
  const status = page.getByRole("region", { name: "Issue an MCP token", exact: true }).getByRole("status");
  await copy.press("Enter");
  await page.waitForFunction(() => typeof window.rejectTokenCopy === "function");
  await page.keyboard.press("Tab");
  await done.and(page.locator(":focus")).waitFor();
  await page.keyboard.press("Enter");
  assert.equal(await token.count(), 1, "Done must not hide a token while copying");
  await done.and(page.locator(":focus")).waitFor();
  await status.getByText(/copying MCP token/i).waitFor();

  await page.evaluate(() => window.rejectTokenCopy());
  await status.getByText("Clipboard unavailable. Select the text to copy it manually.", { exact: true }).waitFor();
  await done.and(page.locator(":focus")).waitFor();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await token.and(page.locator(":focus")).waitFor();
  assert.ok((await token.inputValue()) === secret);
  assert.equal(await token.evaluate((input) => input.selectionStart === 0 && input.selectionEnd === input.value.length), true);

  await done.press("Enter");
  await token.waitFor({ state: "detached" });
  await page.getByLabel("Token name", { exact: true }).and(page.locator(":focus")).waitFor();
});

test("hiding an unacknowledged token can be canceled with Escape", async (t) => {
  const { page, secret } = await openAdminTokenFixture(t);
  await revealTokenByKeyboard(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  const focused = page.locator(":focus");
  const token = page.getByRole("textbox", { name: "New MCP token", exact: true });
  const hide = page.getByRole("button", { name: "Hide token", exact: true });
  const dialog = page.getByRole("alertdialog", { name: "Hide this one-time token?", exact: true });
  const keep = dialog.getByRole("button", { name: "Keep token", exact: true });
  await hide.press("Enter");
  await keep.and(focused).waitFor();
  assert.equal(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
  assert.ok(await keep.evaluate(contrastAgainstSurface, "color") >= 4.5);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await hide.and(focused).waitFor();
  assert.ok((await token.inputValue()) === secret);

  await hide.press("Enter");
  await dialog.getByRole("button", { name: "Discard token", exact: true }).press("Enter");
  await token.waitFor({ state: "detached" });
  await page.getByLabel("Token name", { exact: true }).and(focused).waitFor();
});

test("the one-time reveal survives canceled workspace links, hash changes, and Back", async (t) => {
  const { page, secret } = await openAdminTokenFixture(t);
  await page.getByRole("link", { name: "Members", exact: true }).press("Enter");
  await page.getByRole("heading", { name: "Members", exact: true }).waitFor();
  await revealTokenByKeyboard(page);
  const reveal = page.getByRole("region", { name: "One-time MCP token", exact: true });
  const token = reveal.getByRole("textbox", { name: "New MCP token", exact: true });
  const dialog = page.getByRole("alertdialog", { name: "Leave this one-time token?", exact: true });
  const keep = dialog.getByRole("button", { name: "Keep token", exact: true });
  const focused = page.locator(":focus");
  await token.waitFor();

  const stay = async (key) => {
    await keep.and(focused).waitFor();
    await page.keyboard.press(key);
    await dialog.waitFor({ state: "hidden" });
    await page.waitForURL(/#\/connect-mcp$/);
    await reveal.getByRole("heading", { name: "One-time MCP token", exact: true }).and(focused).waitFor();
    assert.ok((await token.inputValue()) === secret);
  };
  await page.setViewportSize({ width: 360, height: 640 });
  await page.getByRole("button", { name: "Open workspace menu", exact: true }).press("Enter");
  const menu = page.getByRole("dialog", { name: "Workspace navigation", exact: true, includeHidden: true });
  await menu.getByRole("link", { name: "Standards", exact: true }).press("Enter");
  await stay("Escape");
  await menu.waitFor({ state: "detached" });
  await page.setViewportSize({ width: 1280, height: 720 });
  await endDemoSession(page, { keyboard: true });
  await stay("Escape");
  await page.evaluate(() => { location.hash = "#/standards"; });
  await stay("Enter");
  await page.evaluate(() => { history.back(); });
  await stay("Enter");

  await page.evaluate(() => { history.back(); });
  await dialog.getByRole("button", { name: "Discard token and leave", exact: true }).press("Enter");
  await page.getByRole("heading", { name: "Members", exact: true }).waitFor();
  await page.waitForURL(/#\/members$/);
  await page.evaluate(() => { history.forward(); });
  await page.getByRole("heading", { name: "Connect MCP", exact: true }).waitFor();
  assert.equal(await reveal.count(), 0);
});

test("keeping a one-time token brings the focused reveal back into view", async (t) => {
  const { page } = await openAdminTokenFixture(t);
  await revealTokenByKeyboard(page);
  const heading = page.getByRole("heading", { name: "One-time MCP token", exact: true });
  await heading.and(page.locator(":focus")).waitFor();
  await page.setViewportSize({ width: 360, height: 320 });
  await page.evaluate(() => window.scrollTo(0, 0));
  assert.ok(await heading.evaluate((element) => element.getBoundingClientRect().top >= innerHeight),
    "the reveal starts below the viewport");

  await page.evaluate(() => { location.hash = "#/members"; });
  const dialog = page.getByRole("alertdialog", { name: "Leave this one-time token?", exact: true });
  await dialog.getByRole("button", { name: "Keep token", exact: true }).press("Enter");
  await dialog.waitFor({ state: "hidden" });
  await heading.and(page.locator(":focus")).waitFor();
  assert.ok(await heading.evaluate((element) => {
    const { top, bottom, left } = element.getBoundingClientRect();
    return top >= 0 && bottom <= innerHeight && element.contains(document.elementFromPoint(left + 8, (top + bottom) / 2));
  }), "the focused reveal is within the viewport and not covered");
});

test("canceling Back without the Navigation API preserves the previous page and the one-time reveal", async (t) => {
  const { page, secret } = await openAdminTokenFixture(t);
  await page.addInitScript(() => { Object.defineProperty(window, "navigation", { value: undefined }); });
  await page.reload();
  assert.equal(await page.evaluate(() => window.navigation), undefined);
  await page.getByRole("link", { name: "Members", exact: true }).press("Enter");
  await page.getByRole("heading", { name: "Members", exact: true }).waitFor();
  const previous = page.url();
  await revealTokenByKeyboard(page);
  const revealUrl = page.url();
  const token = page.getByRole("textbox", { name: "New MCP token", exact: true });
  await token.waitFor();
  const dialog = page.getByRole("alertdialog", { name: "Leave this one-time token?", exact: true });

  await page.evaluate(() => { history.back(); });
  await dialog.waitFor();
  assert.equal(page.url(), previous);
  await dialog.getByRole("button", { name: "Keep token", exact: true }).press("Enter");
  await page.waitForURL(revealUrl, { timeout: 2500 });
  assert.ok((await token.inputValue()) === secret);

  await page.evaluate(() => { history.back(); });
  await page.waitForURL(previous, { timeout: 2500 });
  await dialog.getByRole("button", { name: "Discard token and leave", exact: true }).press("Enter");
  await page.getByRole("heading", { name: "Members", exact: true }).waitFor();
  await page.getByRole("main").and(page.locator(":focus")).waitFor();
  await page.evaluate(() => { history.forward(); });
  await page.waitForURL(revealUrl, { timeout: 2500 });
  await page.getByRole("heading", { name: "Connect MCP", exact: true }).waitFor();
  assert.equal(await token.count(), 0);
});

test("the Members table lets an admin edit teammate rows without enabling changes to admin rows", async (t) => {
  const teammate = "qa+reviewer@example.test";
  const page = await openConsole(t, identityFixture({
    persona: "admin",
    async route(req, res, url) {
      if (url.pathname === "/api/members" && req.method === "GET") {
        reply(res, 200, { members: [
          { email: "admin@example.test", role: "admin", disabled: false },
          { email: teammate, role: "member", disabled: false },
        ] });
      } else if (url.pathname === "/api/members/qa%2Breviewer%40example.test" && req.method === "PATCH") {
        const patch = await body(req);
        if (patch.role !== "maintainer" || patch.disabled !== true) reply(res, 400, { error: "bad_membership_patch" });
        else reply(res, 204);
      } else return false;
      return true;
    },
  }));
  await page.getByRole("link", { name: "Members", exact: true }).click();
  const table = page.getByRole("table", { name: "Workspace members" });
  const memberRow = (email) => table.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: email, exact: true }),
  });
  const admin = memberRow("admin@example.test");
  await admin.getByText("Admin permissions are managed outside this page.").waitFor();
  assert.equal(await admin.getByRole("button").count(), 0);
  const row = memberRow(teammate);
  await row.getByRole("combobox", { name: "Role", exact: true }).click();
  await page.getByRole("listbox").getByRole("option", { name: "Maintainer", exact: true }).click();
  await row.getByRole("checkbox", { name: "Disable access" }).check();
  // Disabling access is confirmed by holding its button; the consequences describe it.
  const disable = row.getByRole("button", { name: `Hold to disable access for ${teammate}`, exact: true });
  assert.match(await disable.evaluate((button) => button.getAttribute("aria-describedby").split(" ")
    .map((id) => document.getElementById(id).textContent).join(" ")), /MCP tokens issued to them stop working/);
  await holdButton(disable);
  await toasts(page).getByText("Permissions saved", { exact: true }).waitFor();
  await row.getByText("Disabled", { exact: true }).waitFor();
});

test("narrow Members rows expose current access and editable permissions by keyboard", async (t) => {
  const teammate = "long-address-for-the-review-team@example.test";
  const firstSave = Promise.withResolvers();
  const secondSave = Promise.withResolvers();
  let attempts = 0;
  const page = await openConsole(t, identityFixture({
    persona: "admin",
    async route(req, res, url) {
      if (url.pathname === "/api/members" && req.method === "GET") {
        reply(res, 200, { members: [
          { email: "admin@example.test", role: "admin", disabled: false },
          { email: teammate, role: "member", disabled: false },
          { email: "disabled@example.test", role: "maintainer", disabled: true },
        ] });
      } else if (url.pathname === `/api/members/${encodeURIComponent(teammate)}` && req.method === "PATCH") {
        assert.deepEqual(await body(req), { role: "maintainer", disabled: true });
        if (++attempts === 1) {
          await firstSave.promise;
          reply(res, 409, { detail: "Permissions could not be saved. Try again." });
        } else {
          await secondSave.promise;
          reply(res, 204);
        }
      } else return false;
      return true;
    },
  }), { viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
  await page.evaluate(() => { location.hash = "#/members"; });
  const region = page.getByRole("region", { name: "Member permissions" });
  const rowFor = (email) => region.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: email, exact: true }),
  });
  const row = rowFor(teammate);
  const edit = row.getByRole("button", { name: `Edit permissions for ${teammate}`, exact: true });
  const group = row.getByRole("group", { name: `Permissions for ${teammate}`, exact: true });
  await edit.waitFor();
  await row.getByText("Member", { exact: true }).filter({ visible: true }).waitFor();
  await row.getByText("Active", { exact: true }).waitFor();
  assert.equal(await rowFor("admin@example.test").getByRole("button").count(), 0);
  await rowFor("disabled@example.test").getByText("Disabled", { exact: true }).waitFor();
  assert.equal(await group.count(), 0);
  assert.ok((await edit.boundingBox()).height >= 44);

  await edit.press("Enter");
  await group.waitFor();
  assert.equal(await edit.getAttribute("aria-expanded"), "true");
  const role = group.getByRole("combobox", { name: "Role", exact: true });
  const access = group.getByRole("checkbox", { name: "Disable access", exact: true });
  const save = group.getByRole("button", { name: `Hold to disable access for ${teammate}`, exact: true });
  const focused = page.locator(":focus");
  await page.keyboard.press("Tab");
  await role.and(focused).waitFor();
  await page.keyboard.press("Enter");
  await page.getByRole("option", { name: "Maintainer", exact: true }).waitFor();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.getByRole("listbox").waitFor({ state: "hidden" });
  await role.and(focused).waitFor();
  await page.keyboard.press("Tab");
  await access.and(focused).waitFor();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await save.and(focused).waitFor();
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 640 });
    if (width === 360) await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    assert.equal(await region.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    for (const control of [role, access, save]) {
      const { x, width: targetWidth } = await control.boundingBox();
      assert.ok(x >= 0 && x + targetWidth <= width, "editing controls fit without horizontal scrolling");
    }
    for (const target of [role, group.getByText("Disable access", { exact: true }), save]) {
      // Round away sub-pixel layout noise (43.99997px is a 44px target).
      assert.ok(Math.round((await target.boundingBox()).height) >= 44, "editing actions have touch-sized targets");
    }
  }
  await holdButton(save, { keyboard: true });
  try {
    await toasts(page).getByText("Saving permissions", { exact: true }).waitFor();
    await row.getByText("Active", { exact: true }).waitFor();
    await edit.press("Enter");
    await group.waitFor({ state: "hidden" });
  } finally {
    firstSave.resolve();
  }
  await row.getByRole("alert").getByText("Permissions could not be saved. Try again.").waitFor();
  await edit.press("Enter");
  assert.equal(await role.innerText(), "Maintainer");
  assert.equal(await access.isChecked(), true);
  await holdButton(save, { keyboard: true });
  try {
    await edit.press("Enter");
    await group.waitFor({ state: "hidden" });
    await toasts(page).getByText("Saving permissions", { exact: true }).waitFor();
  } finally {
    secondSave.resolve();
  }
  await toasts(page).getByText("Permissions saved", { exact: true }).waitFor();
  await toasts(page).getByText(teammate, { exact: true }).first().waitFor();
  await row.getByText("Disabled", { exact: true }).waitFor();
  assert.equal(attempts, 2);
});
