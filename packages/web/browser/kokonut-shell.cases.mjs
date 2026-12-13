import assert from "node:assert/strict";
import { test } from "node:test";
import { reply, openConsole, identityFixture, holdButton, toasts } from "./harness.mjs";
import { createdAt } from "./fixtures.mjs";

// The app shell's Kokonut UI components: theme switch, account menu, workspace search (⌘K), toasts, hold to confirm
// and empty states.

test("the theme switch toggles data-theme and works from the keyboard", async (t) => {
  const page = await openConsole(t, identityFixture());
  const toggle = page.getByRole("banner").getByRole("button", { name: "Dark theme", exact: true });
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  assert.equal(await toggle.locator('[data-part="ray"]').count(), 8, "the sun is drawn with its rays");
  await toggle.focus();
  await page.keyboard.press("Space");
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await toggle.and(page.locator('[aria-pressed="true"]')).waitFor();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.documentElement.dataset.theme === undefined);
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  assert.equal(await toggle.evaluate((button) => button === document.activeElement), true);
});

test("the account menu opens and closes with the keyboard and ends the demo session", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: null, devSignIn: true }));
  await page.getByRole("button", { name: "Continue as maintainer", exact: true }).click();
  const account = page.getByRole("banner").getByRole("button", { name: "Account", exact: true });
  const menu = page.getByRole("menu");
  await account.focus();
  await page.keyboard.press("Enter");
  await menu.getByText("maintainer@example.test", { exact: true }).waitFor();
  await menu.getByText("maintainer", { exact: true }).waitFor();
  assert.equal(await menu.getByRole("menuitemradio", { name: "Light", exact: true }).getAttribute("aria-checked"), "true");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  await account.and(page.locator(":focus")).waitFor();
  await page.keyboard.press("ArrowDown");
  await menu.getByRole("menuitemradio", { name: "Light", exact: true }).and(page.locator(":focus")).waitFor();
  await page.keyboard.press("End");
  await menu.getByRole("menuitem", { name: "End demo session", exact: true }).and(page.locator(":focus")).waitFor();
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Choose a demo identity" }).waitFor();
});

test("⌘K opens workspace search, finds approved standards and goes to Changes", async (t) => {
  const searches = [];
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname === "/api/changes") return reply(res, 200, { changes: [] }), true;
      if (url.pathname === "/api/items" && url.searchParams.get("q")) {
        searches.push(url.searchParams.get("q"));
        reply(res, 200, { next: null, items: [
          { key: "rule:paging/orders", kind: "rule", id: "paging/orders", draftVersion: 2, approvedVersion: 1, etag: null, summary: "Check page bounds" },
          { key: "rule:paging/draft-only", kind: "rule", id: "paging/draft-only", draftVersion: 1, approvedVersion: null, etag: null, summary: null },
        ] });
        return true;
      }
      return false;
    },
  }), { initialHash: "#/dashboard" });
  await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
  const search = page.getByRole("combobox", { name: "Search pages and approved standards", exact: true });
  await page.keyboard.press("ControlOrMeta+k");
  await search.and(page.locator(":focus")).waitFor();
  await page.keyboard.type("paging");
  const approved = page.getByRole("group", { name: "Approved standards", exact: true });
  await approved.getByRole("option", { name: /rule:paging\/orders/ }).waitFor();
  assert.equal(await approved.getByRole("option", { name: /draft-only/ }).count(), 0, "drafts never appear");
  assert.deepEqual(searches.at(-1), "paging");
  // ⌘K again closes it; the button and its shortcut open it again.
  await page.keyboard.press("ControlOrMeta+k");
  await search.waitFor({ state: "hidden" });
  const button = page.getByRole("banner").getByRole("button", { name: "Search workspace", exact: true });
  assert.ok((await button.getAttribute("aria-keyshortcuts")).endsWith("+K"));
  await button.click();
  await search.and(page.locator(":focus")).waitFor();
  assert.equal(await search.inputValue(), "", "a new search starts empty");
  await page.keyboard.type("chan");
  await page.getByRole("option", { name: "Changes" }).and(page.locator('[aria-selected="true"]')).waitFor();
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Changes", exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/changes");
  await search.waitFor({ state: "hidden" });
});

test("the workflow editor keeps ⌘K, so workspace search stays closed there", async (t) => {
  const page = await openConsole(t, identityFixture(), { initialHash: "#/workflows/items/workflow%3Amissing" });
  await page.getByRole("alert").waitFor({ timeout: 10000 });
  await page.keyboard.press("ControlOrMeta+k");
  await page.waitForTimeout(300);
  assert.equal(await page.getByRole("combobox", { name: "Search pages and approved standards" }).count(), 0);
});

test("a toast follows a save to its outcome and is announced", async (t) => {
  let release;
  const saved = new Promise((resolve) => { release = resolve; });
  const page = await openConsole(t, identityFixture({
    persona: "admin",
    async route(req, res, url) {
      if (url.pathname === "/api/members" && req.method === "GET") {
        reply(res, 200, { members: [{ email: "admin@example.test", role: "admin", disabled: false },
          { email: "teammate@example.test", role: "member", disabled: false }] });
        return true;
      }
      if (url.pathname === "/api/members/teammate%40example.test" && req.method === "PATCH") {
        await saved;
        reply(res, 204);
        return true;
      }
      return false;
    },
  }), { initialHash: "#/members", viewport: { width: 1280, height: 800 } });
  const row = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "teammate@example.test" }) });
  await row.getByRole("combobox", { name: "Role", exact: true }).click();
  await page.getByRole("listbox").getByRole("option", { name: "Maintainer", exact: true }).click();
  await row.getByRole("button", { name: "Save permissions", exact: true }).click();
  const region = toasts(page);
  await region.getByText("Saving permissions", { exact: true }).waitFor();
  release();
  await region.getByText("Permissions saved", { exact: true }).waitFor();
  await region.getByText("teammate@example.test", { exact: true }).first().waitFor();
  assert.equal(await region.getAttribute("aria-label"), "Notifications");
  await region.getByRole("button", { name: "Dismiss notification", exact: true }).click();
  await region.getByText("Permissions saved", { exact: true }).waitFor({ state: "detached" });
});

test("hold to revoke needs a full hold and has a keyboard path", async (t) => {
  let deletes = 0;
  let active = true;
  const token = { id: "token-test", name: "Laptop", recipientEmail: "member@example.test", prefix: "std_mcp_test", createdAt, expiresAt: "2099-12-01T00:00:00Z" };
  const page = await openConsole(t, identityFixture({
    persona: "admin", mcpConnect: true,
    route(req, res, url) {
      if (url.pathname === "/api/members") return reply(res, 200, { members: [{ email: "member@example.test", role: "member", disabled: false }] }), true;
      if (url.pathname === "/api/mcp/tokens" && req.method === "GET") return reply(res, 200, { tokens: active ? [token] : [] }), true;
      if (url.pathname === "/api/mcp/tokens/token-test" && req.method === "DELETE") {
        deletes += 1;
        active = false;
        reply(res, 204);
        return true;
      }
      return false;
    },
  }), { initialHash: "#/connect-mcp" });
  const revoke = page.getByRole("button", { name: "Hold to revoke Laptop", exact: true });
  await revoke.waitFor();
  assert.match(await revoke.evaluate((button) => button.getAttribute("aria-describedby").split(" ")
    .map((id) => document.getElementById(id).textContent).join(" ")), /hold Enter or Space/);
  await holdButton(revoke, { ms: 300 });
  await holdButton(revoke, { keyboard: true, ms: 300 });
  await page.waitForTimeout(400);
  assert.equal(deletes, 0, "a short press or tap never revokes");
  await holdButton(revoke, { keyboard: true });
  await toasts(page).getByText("Token revoked", { exact: true }).waitFor();
  assert.equal(deletes, 1);
  await page.getByText("No active tokens.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Choose a recipient", exact: true }).click();
  await page.getByRole("combobox", { name: "Recipient", exact: true }).and(page.locator(":focus")).waitFor();
});

test("empty Changes shows the empty state with a working action", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== "/api/changes") return false;
      reply(res, 200, { changes: [] });
      return true;
    },
  }), { initialHash: "#/changes?status=open", viewport: { width: 320, height: 640 } });
  await page.getByText("No changes match this status.", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Show all changes", exact: true }).click();
  await page.getByText("No changes have been submitted yet.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole("link", { name: "New draft", exact: true }).click();
  await page.waitForURL(/#\/standards\/new$/);
});
