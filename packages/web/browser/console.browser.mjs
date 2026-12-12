import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, rm } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = fileURLToPath(new URL(`../node_modules/.browser-test-${process.pid}`, import.meta.url));
const chrome = process.env.CHROME_EXECUTABLE ||
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : null);
let browser;
const originalTmp = process.env.TMPDIR;

before(async () => {
  if (!chrome) throw new Error("Set CHROME_EXECUTABLE to a locally installed Chromium or Google Chrome executable.");
  await mkdir(scratch, { recursive: true });
  process.env.TMPDIR = scratch;
  browser = await chromium.launch({ executablePath: chrome });
});

after(async () => {
  await browser?.close();
  if (originalTmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = originalTmp;
  await rm(scratch, { recursive: true, force: true });
});

function reply(res, status, value, headers) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(value === undefined ? undefined : JSON.stringify(value));
}

async function body(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function openConsole(t, routeApi, contextOptions) {
  const vite = await createServer({
    root,
    cacheDir: `${scratch}vite-cache`,
    logLevel: "error",
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [{
      name: "synthetic-authoring-api",
      configureServer(vite) {
        vite.middlewares.use((req, res, next) => {
          const url = new URL(req.url, "http://127.0.0.1");
          if (!url.pathname.startsWith("/api/")) return next();
          routeApi(req, res, url).catch(next);
        });
      },
    }],
  });
  const server = createHttpServer(vite.middlewares);
  t.after(async () => {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await Promise.all([closed, vite.close()]);
  });
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await listening;
  const origin = `http://127.0.0.1:${server.address().port}`;
  const context = await browser.newContext(contextOptions);
  t.after(() => context.close());
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(2500);
  await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 10000 });
  return page;
}

function identityFixture({ devSignIn = false, persona = "member", mcpConnect = false, classificationEnabled = false, route } = {}) {
  return async (req, res, url) => {
    const cookieRole = req.headers.cookie?.match(/\bpersona=(member|maintainer|admin)(?:;|$)/)?.[1];
    const role = cookieRole ?? persona;
    if (url.pathname === "/api/me") {
      if (role) return reply(res, 200, {
        email: `${role}@example.test`, role,
        ...(devSignIn && cookieRole ? { demo: true } : {}), ...(mcpConnect ? { mcpConnect: true } : {}),
        ...(classificationEnabled ? { classificationEnabled: true } : {}),
      });
      return reply(res, 401, { error: "unauthenticated", devSignIn });
    }
    if (url.pathname === "/api/dev/session" && req.method === "POST" && devSignIn) {
      const { persona } = await body(req);
      if (!["member", "maintainer", "admin"].includes(persona)) return reply(res, 400, { error: "unknown_persona" });
      return reply(res, 200, { email: `${persona}@example.test`, role: persona }, {
        "Set-Cookie": `persona=${persona}; Path=/; HttpOnly; SameSite=Lax`,
      });
    }
    if (url.pathname === "/api/dev/session" && req.method === "DELETE" && devSignIn
      && req.headers["content-type"] === "application/json") {
      return reply(res, 204, undefined, { "Set-Cookie": "persona=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax" });
    }
    if (route && await route(req, res, url, role)) return;
    if (url.pathname === "/api/items" && role) return reply(res, 200, { items: [], next: null });
    return reply(res, 404, { error: "fixture_unexpected_request" });
  };
}

const chooseOption = async (control, name) => {
  await control.click();
  await control.page().getByRole("listbox").getByRole("option", { name, exact: true }).click();
};

test("server-enabled demo sign-in opens the empty Standards workspace", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: null, devSignIn: true }));
  await page.getByText("Local demo identities are not a login or security configuration for deployment.", { exact: true })
    .waitFor();
  const checkLogo = async (container) => {
    const logo = container.locator("img");
    await logo.waitFor();
    assert.equal(await logo.getAttribute("alt"), "");
    assert.equal(await logo.evaluate(async (image) => {
      await image.decode();
      const favicon = document.querySelector('link[rel="icon"]');
      return image.naturalWidth > 0 && image.naturalWidth === image.naturalHeight
        && favicon && new URL(image.currentSrc).pathname === new URL(favicon.href).pathname;
    }), true);
  };
  await checkLogo(page.getByRole("main"));
  const request = page.waitForRequest((req) => req.url().endsWith("/api/dev/session"));
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  assert.deepEqual((await request).postDataJSON(), { persona: "member" });
  await page.getByRole("heading", { name: "Standards", exact: true }).waitFor();
  await page.getByText("No standards items yet.", { exact: true }).waitFor();
  await page.getByText("member@example.test", { exact: true }).waitFor();
  await checkLogo(page.getByRole("complementary"));
});

test("a demo session can be ended from another tab", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: null, devSignIn: true }));
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  await page.getByText("member@example.test", { exact: true }).waitFor();
  const tab = await page.context().newPage();
  tab.setDefaultTimeout(2500);
  await tab.goto(page.url());
  await tab.getByRole("button", { name: "End demo session", exact: true }).click();
  await tab.getByRole("heading", { name: "Choose a demo identity" }).waitFor();
});

test("an admin issues a token to the selected member and only the admin can manage it", async (t) => {
  const credentials = "/api/mcp/tokens";
  const secret = "synthetic-token-for-browser-test-only";
  const token = { id: "token-test", name: "Laptop", recipientEmail: "member@example.test", prefix: "std_mcp_test", createdAt, expiresAt: "2099-12-01T00:00:00Z" };
  let active = false;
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
  assert.equal(await revealed.inputValue(), secret);
  await page.getByRole("button", { name: "Hide token", exact: true }).click();
  await revealed.waitFor({ state: "detached" });
  await page.reload();
  await page.getByText("std_mcp_test", { exact: true }).waitFor();
  assert.equal(await revealed.count(), 0);
  await page.getByRole("button", { name: "End demo session", exact: true }).click();
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  await page.getByRole("heading", { name: "Set up your MCP client", exact: true }).waitFor();
  await page.getByText("std_mcp_test", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Generate token", exact: true }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Revoke Laptop", exact: true }).count(), 0);
  assert.equal(await revealed.count(), 0);
  await page.getByRole("button", { name: "End demo session", exact: true }).click();
  await page.getByRole("button", { name: "Continue as admin", exact: true }).click();
  await page.getByRole("button", { name: "Revoke Laptop", exact: true }).click();
  await page.getByRole("button", { name: "Confirm revoke", exact: true }).click();
  await page.getByText("No active tokens.", { exact: true }).waitFor();
});

test("the mobile workspace menu opens from the keyboard and restores focus on Escape", async (t) => {
  const page = await openConsole(t, identityFixture());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("heading", { name: "Standards", exact: true }).waitFor();
  const menu = page.getByRole("button", { name: "Open workspace menu" });
  assert.equal(await menu.count(), 1);
  await menu.focus();
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog", { name: "Workspace navigation" });
  await drawer.getByRole("link", { name: "Changes", exact: true }).waitFor();
  const transition = await drawer.evaluate((element) => getComputedStyle(element).transitionProperty);
  assert.match(transition, /translate/);
  assert.doesNotMatch(transition, /opacity/, "the drawer should slide without showing content through its surface");
  assert.equal(await drawer.getByRole("link", { name: "Members", exact: true }).count(), 0);
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "hidden" });
  assert.equal(await menu.evaluate((button) => document.activeElement === button), true);
});

test("reduced motion disables the menu and editor tab transitions", async (t) => {
  const page = await openConsole(t, identityFixture());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  const menu = page.getByRole("button", { name: "Open workspace menu" });
  await menu.click();
  const drawer = page.getByRole("dialog", { name: "Workspace navigation" });
  await drawer.waitFor();
  const transition = (element) => getComputedStyle(element).transitionProperty;
  assert.equal(await drawer.evaluate(transition), "none");
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "hidden" });
  await page.getByRole("link", { name: "New draft" }).click();
  const indicator = page.locator(".editor-tab-indicator");
  await indicator.waitFor();
  assert.equal(await indicator.evaluate(transition), "none");
  assert.equal(await page.locator(".workspace-view").evaluate((element) => getComputedStyle(element).animationName), "none");
});

const contrastAgainstSurface = (element, property) => {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const paint = (color) => {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  };
  const luminance = () => {
    const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3), (byte) => {
      const channel = byte / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const backgrounds = [];
  let layer = property === "backgroundColor" ? element.parentElement : element;
  while (layer) {
    backgrounds.unshift(getComputedStyle(layer).backgroundColor);
    layer = layer.parentElement;
  }
  paint("white");
  backgrounds.forEach(paint);
  const surface = luminance();
  paint(getComputedStyle(element)[property]);
  const foreground = luminance();
  return (Math.max(surface, foreground) + 0.05) / (Math.min(surface, foreground) + 0.05);
};

test("the selected editor tab, fields and focus retain contrast in the default and opt-in themes", async (t) => {
  const page = await openConsole(t, identityFixture(), { reducedMotion: "reduce" });
  await page.getByRole("link", { name: "New draft" }).click();
  const tabs = page.getByRole("tablist", { name: "Editor mode" });
  const content = tabs.getByRole("tab", { name: "Content" });
  const details = tabs.getByRole("tab", { name: "Details" });
  const indicator = tabs.locator(".editor-tab-indicator");
  await indicator.waitFor();

  for (const [colorScheme, theme] of [["light", "light"], ["dark", "light"], ["dark", "dark"]]) {
    await page.emulateMedia({ colorScheme });
    const scheme = await page.evaluate((theme) => {
      if (theme === "dark") document.documentElement.dataset.theme = theme;
      return getComputedStyle(document.documentElement).colorScheme;
    }, theme);
    assert.equal(scheme, theme);
    const summary = page.getByRole("textbox", { name: "Summary", exact: true });
    assert.ok(await summary.evaluate(contrastAgainstSurface, "color") >= 4.5, "editor text");
    assert.ok(await summary.evaluate(contrastAgainstSurface, "borderTopColor") >= 3, "editor field border");
    assert.ok(await indicator.evaluate(contrastAgainstSurface, "backgroundColor") >= 3, "active tab marker");

    await content.focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await details.evaluate((tab) => {
      const style = getComputedStyle(tab);
      return tab.matches(":focus-visible") && style.outlineStyle === "solid" && parseFloat(style.outlineWidth) >= 2;
    }), true);
    assert.ok(await details.evaluate(contrastAgainstSurface, "outlineColor") >= 3, "keyboard focus ring");
    await page.keyboard.press("Enter");
    await page.getByRole("region", { name: "Rule attributes" }).waitFor();
    await content.click();
  }
});

test("the section switcher and menu trigger fit a 320px touch viewport", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== ruleUrl) return false;
      reply(res, 200, ruleDetail(2));
      return true;
    },
  }), { viewport: { width: 320, height: 640 }, hasTouch: true });
  const menu = page.getByRole("button", { name: "Open workspace menu" });
  const bounds = await menu.boundingBox();
  assert.ok(bounds.width >= 44 && bounds.height >= 44, "the menu keeps an adequate touch target");
  await page.goto(new URL(`/#/standards/items/${encodeURIComponent(ruleKey)}`, page.url()).href);
  const tabs = page.getByRole("tablist", { name: "Editor mode" });
  await tabs.getByRole("tab", { name: "Scope" }).click();
  await page.getByRole("textbox", { name: "Path globs" }).waitFor();
  await tabs.getByRole("tab", { name: "History" }).waitFor();
  for (const tab of await tabs.getByRole("tab").all()) {
    const { width, height } = await tab.boundingBox();
    assert.ok(width >= 44 && height >= 44, "each section tab keeps an adequate touch target");
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("searching Standards by kind and text can load another page without losing the filters", async (t) => {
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
  const kind = page.getByRole("combobox", { name: "Kind", exact: true });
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
  await menu.getByRole("option", { name: "Rule", exact: true }).click();
  await menu.waitFor({ state: "hidden" });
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
  const lastOption = menu.getByRole("option", { name: "Fixture", exact: true });
  await lastOption.and(page.locator(":focus")).waitFor();
  assert.equal(await lastOption.evaluate((option) => {
    const listbox = option.closest('[role="listbox"]');
    return option.getBoundingClientRect().bottom <= listbox.getBoundingClientRect().bottom;
  }), true, "the last keyboard option should scroll into view");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.equal(await kind.evaluate((element) => element === document.activeElement), true);
  await page.getByRole("searchbox", { name: "Search standards" }).fill("paging orders");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("link", { name: "paging/orders" }).waitFor();
  await page.getByText("Approved v1", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Load more" }).click();
  await page.getByRole("link", { name: "paging/shipping" }).waitFor();
  await page.getByRole("link", { name: "paging/orders" }).waitFor();
});

const ruleKey = "rule:paging/orders";
const ruleUrl = "/api/items/rule%3Apaging%2Forders";
const ruleItem = {
  kind: "rule", id: "paging/orders", when: {}, level: "should", summary: "Check page bounds",
  body: "Test missing and empty pages.", owner: "member@example.test", review_by: "2099-12-01",
};
const createdAt = "2026-08-03T08:30:00Z";

function version(version, item = ruleItem) {
  return { version, item, digest: "0a10b21c32d4", author: "member@example.test", createdAt };
}

function ruleDetail(draftVersion, item = ruleItem, approvedVersion = 1) {
  const { item: _item, ...info } = version(draftVersion, item);
  return {
    key: ruleKey, kind: "rule", id: ruleItem.id,
    draft: { ...version(draftVersion, item), etag: `"orders-${draftVersion}"` },
    approved: approvedVersion === null ? null : version(approvedVersion),
    versions: draftVersion === 1 ? [info] : [info, {
      version: 1, digest: "0a10b21c32d4", author: "member@example.test", createdAt,
    }],
  };
}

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
  await page.getByRole("link", { name: "Rules", exact: true }).click();
  await page.getByRole("heading", { name: "Rules", exact: true }).waitFor();
  const search = page.getByRole("searchbox", { name: "Search standards" });
  assert.equal(await search.evaluate((input) => {
    const icon = input.parentElement.querySelector("svg");
    const start = input.getBoundingClientRect().left + parseFloat(getComputedStyle(input).paddingInlineStart);
    return start >= icon.getBoundingClientRect().right + 3;
  }), true, "the search text must not overlap its icon");
  await page.getByRole("searchbox", { name: "Search standards" }).fill("paging");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const catalog = page.getByRole("region", { name: "Standards catalog" });
  await catalog.getByRole("link", { name: "paging/orders", exact: true }).click();
  await page.getByLabel("Body", { exact: true }).waitFor();
  assert.equal(await catalog.getByRole("searchbox").inputValue(), "paging");
  assert.equal(await catalog.getByRole("link", { name: "paging/orders", exact: true }).getAttribute("aria-current"), "page");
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
  await page.getByRole("tab", { name: "History", exact: true }).click();
  await page.getByRole("region", { name: "Version history" }).waitFor();
  assert.equal(await summary.isVisible(), false);
  assert.equal(await changeTitle.isVisible(), false);
  assert.equal(await page.getByLabel("Approved source", { exact: true }).count(), 0);
  await page.getByRole("tab", { name: "Content", exact: true }).click();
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
  await page.getByRole("link", { name: "Back to Rules", exact: true }).click();
  await catalog.getByRole("link", { name: "paging/shipping", exact: true }).waitFor();
  assert.equal(await catalog.getByRole("searchbox").inputValue(), "paging");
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
  const row = page.getByRole("link", { name: id, exact: true });
  await row.waitFor();
  const label = await row.getByText(id, { exact: true }).boundingBox();
  const draft = await row.getByText("Draft v999", { exact: true }).boundingBox();
  assert.ok(label && draft && label.y + label.height <= draft.y);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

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
  await page.getByRole("tab", { name: "Details", exact: true }).click();
  await page.getByLabel("ID", { exact: true }).fill("paging/orders");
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
  await page.getByText("Draft v1 saved.", { exact: true }).waitFor();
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
  await page.getByText("Draft v3 saved.", { exact: true }).waitFor();
});

test("the seven draft kinds are available and an Agent Profile can be saved from corrected JSON", async (t) => {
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
  const kind = page.getByRole("combobox", { name: "Kind", exact: true });
  await kind.click();
  const choices = page.getByRole("listbox");
  await choices.waitFor();
  assert.deepEqual(await choices.getByRole("option").allTextContents(),
    ["Rule", "Agent Profile", "Stack", "Kit", "Project", "Settings", "Fixture"]);
  await choices.getByRole("option", { name: "Agent Profile", exact: true }).click();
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
  await page.getByText("Draft v1 saved.", { exact: true }).waitFor();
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
  await page.getByRole("link", { name: "reviewer", exact: true }).click();
  const model = page.getByLabel("Model", { exact: true });
  const effort = page.getByLabel("Effort", { exact: true });
  await model.waitFor();
  assert.equal(await page.getByLabel("ID", { exact: true }).count(), 0, "the heading already shows the locked profile ID");
  assert.ok(await page.getByRole("region", { name: "Claude Code settings" }).evaluate((section) => {
    const model = section.querySelector("input");
    const effort = section.querySelector('[role="combobox"]');
    return model && effort && Math.abs(model.getBoundingClientRect().y - effort.getBoundingClientRect().y) <= 1;
  }), "controls in the same row stay aligned when their help text has different heights");
  await model.fill("sonnet");
  await chooseOption(effort, "High");
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  const source = page.getByRole("textbox", { name: "Authored JSON", exact: true });
  assert.deepEqual(JSON.parse(await source.inputValue()).native, { ...item.native, model: "sonnet", effort: "high" });
  await page.getByRole("tab", { name: "Fields", exact: true }).click();
  await chooseOption(page.getByRole("combobox", { name: "Effort", exact: true }), "Use Claude Code default");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Draft v2 saved.", { exact: true }).waitFor();
  assert.deepEqual(written.native, { ...item.native, model: "sonnet" });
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
  await chooseOption(page.getByRole("combobox", { name: "Kind", exact: true }), "Project");
  await page.getByRole("textbox", { name: "Test command" }).fill("pnpm test:browser");
  await page.getByRole("textbox", { name: "Root globs" }).fill("**/console");
  await page.getByRole("tab", { name: "JSON", exact: true }).click();
  const json = JSON.parse(await page.getByRole("textbox", { name: "Authored JSON" }).inputValue());
  assert.equal(json.config.test, "pnpm test:browser");
  await page.getByRole("tab", { name: "Fields", exact: true }).click();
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
  await page.getByRole("tab", { name: "History", exact: true }).click();
  await page.getByRole("region", { name: "Version history" }).getByRole("link", { name: "Version 1", exact: true }).click();
  await page.getByRole("heading", { name: /Version 1/ }).waitFor();
  await page.getByText("aa11bb22cc33", { exact: true }).waitFor();
  await page.getByText(/Original version summary/).waitFor();
  assert.equal(await page.getByText(/Current draft summary/).count(), 0);
  const source = page.getByLabel("Saved version source", { exact: true });
  assert.equal(await source.isVisible(), false);
  await page.getByRole("button", { name: "View JSON", exact: true }).click();
  await source.waitFor();
});

const changeId = "9a7a03a7-2014-4221-a70a-3dd39dd24184";
const changeUrl = `/api/changes/${changeId}`;
const openChange = {
  id: changeId, title: "Clarify page tests", status: "open", author: "member@example.test",
  reviewer: null, note: null, createdAt, items: [{ key: ruleKey, version: 2, before: ruleItem,
    after: { ...ruleItem, summary: "Check missing page bounds" } }],
};

test("submitting a saved draft opens a change for that exact version", async (t) => {
  let submitted;
  const page = await openConsole(t, identityFixture({
    async route(req, res, url) {
      if (url.pathname === "/api/items") {
        reply(res, 200, { items: [{
          key: ruleKey, kind: "rule", id: ruleItem.id, draftVersion: 2, approvedVersion: 1, etag: '"orders-2"',
        }], next: null });
      } else if (url.pathname === ruleUrl) {
        reply(res, 200, ruleDetail(2, openChange.items[0].after));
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
  await page.getByText("Open", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "rule:paging/orders · v2" }).waitFor();
});

test("the review diff shows before and after text literally and visibly escapes hidden characters", async (t) => {
  const { items, ...summary } = openChange;
  const [proposal] = items;
  const unsafe = "<em>New text\u202e\u0600</em>";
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
  const before = page.getByRole("region", { name: "Before", exact: true });
  const after = page.getByRole("region", { name: "After", exact: true });
  await before.getByRole("heading", { name: "Previously approved", exact: true }).waitFor();
  await after.getByRole("heading", { name: "Proposed v2", exact: true }).waitFor();
  await before.getByText(/Test missing and empty pages/).waitFor();
  await after.getByText(/New text/).waitFor();
  assert.match(await after.innerText(), /<em>New text\\u202E\\u0600<\/em>/);
  assert.equal(await after.locator("em").count(), 0);
  assert.doesNotMatch(await after.innerText(), /\u202e|\u0600/u);
});

test("review diffs stack when the sidebar leaves too little reading width", async (t) => {
  const page = await openConsole(t, identityFixture({
    route(_req, res, url) {
      if (url.pathname !== changeUrl) return false;
      reply(res, 200, openChange);
      return true;
    },
  }));
  await page.setViewportSize({ width: 1024, height: 820 });
  await page.goto(`${page.url().split("#")[0]}#/changes/${changeId}`);
  const before = page.getByRole("region", { name: "Before", exact: true });
  const after = page.getByRole("region", { name: "After", exact: true });
  await after.waitFor();
  const first = await before.boundingBox();
  const second = await after.boundingBox();
  assert.ok(first && second && first.y + first.height <= second.y);
  await page.setViewportSize({ width: 1440, height: 820 });
  const wideBefore = await before.boundingBox();
  const wideAfter = await after.boundingBox();
  assert.ok(wideBefore && wideAfter && wideBefore.x + wideBefore.width <= wideAfter.x);
});

test("the author cannot approve their change, but a different reviewer can approve it with a note", async (t) => {
  let change = { ...openChange, author: "maintainer@example.test" };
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
  await page.getByRole("button", { name: "End demo session" }).click();
  await page.getByRole("button", { name: "Continue as admin" }).click();
  const detailUrl = page.url();
  await page.getByRole("link", { name: "Go to review actions", exact: true }).click();
  assert.equal(await page.evaluate(() => document.activeElement?.id), "review-heading");
  assert.equal(page.url(), detailUrl);
  assert.equal(reviewRequests, 0);
  assert.ok(await page.evaluate(() => {
    const diff = document.querySelector('[aria-label="Before"]');
    const metadata = document.querySelector('[aria-label="Change details"]');
    return !!(diff?.compareDocumentPosition(metadata) & Node.DOCUMENT_POSITION_FOLLOWING);
  }), "the diff should precede the full metadata");
  await page.getByRole("textbox", { name: "Review note (optional)" }).fill("The Rule reads clearly.");
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await approve.click();
  const confirmation = page.getByRole("alertdialog", { name: "Approve this change?", exact: true });
  await confirmation.waitFor();
  assert.equal(reviewRequests, 0);
  await page.keyboard.press("Escape");
  await confirmation.waitFor({ state: "hidden" });
  assert.equal(await approve.evaluate((element) => document.activeElement === element), true);
  assert.equal(reviewRequests, 0);
  await approve.click();
  await confirmation.getByRole("button", { name: "Confirm approval", exact: true }).click();
  await page.getByText("Approved", { exact: true }).waitFor();
  assert.equal(reviewRequests, 1);
  await page.getByText(/Review note: The Rule reads clearly/).waitFor();
  await page.getByText(/It does not deploy or update agent configuration/).waitFor();
});

test("the console has no import or export and the old export link is unavailable", async (t) => {
  const page = await openConsole(t, identityFixture());
  await page.getByRole("heading", { name: "Standards", exact: true }).waitFor();
  const navigation = page.getByRole("navigation", { name: "Workspace", exact: true });
  assert.equal(await navigation.getByRole("link", { name: /\b(import|export)\b/i }).count(), 0);
  await page.evaluate(() => { window.location.hash = "#/export"; });
  await page.getByRole("heading", { name: "Page not found", exact: true }).waitFor();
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
  await row.getByRole("button", { name: "Save permissions" }).click();
  await row.getByRole("status").getByText("Permissions saved.").waitFor();
  await row.getByText("Disabled", { exact: true }).waitFor();
  await page.setViewportSize({ width: 320, height: 640 });
  const region = page.getByRole("region", { name: "Member permissions" });
  assert.equal(await region.evaluate((element) => element.scrollWidth > element.clientWidth), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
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
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await table.getByRole("link", { name: "Clarify tag matching", exact: true }).waitFor();
  assert.equal(await approved.count(), 0);
  await page.setViewportSize({ width: 320, height: 640 });
  await table.getByRole("rowheader").filter({ hasText: "Clarify tag matching" }).getByText(/member@example\.test/).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("admin labels can be selected in a draft and reused when filtering Standards", async (t) => {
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
  await navigation.getByRole("link", { name: "Standards", exact: true }).click();
  await page.getByRole("link", { name: "New draft" }).click();
  await page.getByRole("tab", { name: "Details", exact: true }).click();
  const chooseClassification = async (container) => {
    const stack = container.getByRole("combobox", { name: "Tech stack" });
    await chooseOption(stack, "nestjs");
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
  await page.getByText("Draft v1 saved.", { exact: true }).waitFor();
  await navigation.getByRole("link", { name: "Standards", exact: true }).click();
  const addFilter = page.getByRole("button", { name: "Add filter", exact: true });
  const picker = page.getByRole("dialog", { name: "Add filter", exact: true });
  await addFilter.focus();
  await page.keyboard.press("Enter");
  await picker.getByRole("checkbox", { name: "nestjs", exact: true }).check();
  await page.keyboard.press("Escape");
  await picker.waitFor({ state: "hidden" });
  assert.equal(await addFilter.evaluate((button) => button === document.activeElement), true);
  await addFilter.click();
  assert.equal(await picker.getByRole("checkbox", { name: "nestjs", exact: true }).isChecked(), false);
  await picker.getByRole("checkbox", { name: "nestjs", exact: true }).check();
  await picker.getByRole("checkbox", { name: "logging", exact: true }).check();
  await picker.getByRole("checkbox", { name: "testing", exact: true }).check();
  await picker.getByRole("button", { name: "Apply filters", exact: true }).press("Enter");
  await page.getByRole("link", { name: "team/check-boundaries", exact: true }).waitFor();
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

test("page titles have no subtitles and MCP setup only shows JSON on request", async (t) => {
  const page = await openConsole(t, identityFixture({
    persona: "admin", mcpConnect: true, classificationEnabled: true,
    route(_req, res, url) {
      if (url.pathname === "/api/classification/labels") reply(res, 200, { labels: [
        { facet: "stacks", value: "nestjs" }, { facet: "stacks", value: "next.js" },
        { facet: "stacks", value: "internal-nextjs-wrapper" }, { facet: "tags", value: "logging" },
      ] });
      else if (url.pathname === "/api/mcp/tokens") reply(res, 200, { tokens: [] });
      else if (url.pathname === "/api/members") reply(res, 200, { members: [] });
      else return false;
      return true;
    },
  }));
  const navigation = page.getByRole("navigation", { name: "Workspace" });
  await navigation.getByRole("link", { name: "Classification" }).click();
  const heading = page.getByRole("heading", { name: "Classification", exact: true });
  await heading.waitFor();
  assert.ok(await heading.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)) <= 22);
  assert.equal(await page.getByText("Manage the shared labels authors can use", { exact: false }).count(), 0);
  const table = page.getByRole("table", { name: "Shared labels", exact: true });
  const stacks = table.getByRole("row").filter({ hasText: "Tech stack" });
  const stackIcon = (label) => stacks.locator("[data-slot=badge]").filter({ hasText: label }).locator("svg");
  assert.equal(await stackIcon(/^nestjs$/).getAttribute("data-tech-logo"), "nestjs");
  assert.equal(await stackIcon(/^next\.js$/).getAttribute("data-tech-logo"), "nextdotjs");
  assert.equal(await stackIcon(/^internal-nextjs-wrapper$/).getAttribute("data-tech-logo"), null);
  assert.equal(await stackIcon(/^nestjs$/).getAttribute("aria-hidden"), "true");
  await navigation.getByRole("link", { name: "Connect MCP" }).click();
  await page.getByRole("button", { name: "Copy configuration", exact: true }).waitFor();
  const source = page.getByLabel("Claude Code MCP configuration");
  assert.equal(await source.isVisible(), false);
  await page.getByRole("button", { name: "View JSON", exact: true }).click();
  await source.waitFor();
  assert.match(await source.textContent(), /MUSTER_MCP_TOKEN/);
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
  await chooseOption(page.getByRole("combobox", { name: "Kind", exact: true }), "Kit");
  const json = page.getByRole("textbox", { name: "Authored JSON" });
  const starter = JSON.parse(await json.inputValue());
  starter.files = [{ path: "checklist.md", body: "Café checklist.\n" }];
  await json.fill(JSON.stringify(starter));
  await page.getByRole("button", { name: "Refresh Kit file metadata" }).click();
  await page.getByText("Refreshed Kit file metadata.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Draft v1 saved.", { exact: true }).waitFor();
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
  await page.getByText("Only the author of the saved draft can submit it for review.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Submit for review" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Save draft" }).isEnabled(), true);
});
