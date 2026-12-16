import { once } from "node:events";
import { mkdir, rm } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const scratch = fileURLToPath(new URL(`../node_modules/.browser-test-${process.pid}`, import.meta.url));
const chrome = process.env.CHROME_EXECUTABLE ||
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : null);
let browser;
/**
 * One Vite dev server serves every console in the run. Vite loads vite.config.ts as a new ES module for each server it
 * creates, and Node never unloads a module, so a server per console kept every Tailwind plugin instance (its compiler,
 * scanner and candidates, about 40 MB) alive until the heap ran out near the end of the suite.
 */
let vite;
const originalTmp = process.env.TMPDIR;

before(async () => {
  if (!chrome) throw new Error("Set CHROME_EXECUTABLE to a locally installed Chromium or Google Chrome executable.");
  await mkdir(scratch, { recursive: true });
  process.env.TMPDIR = scratch;
  browser = await chromium.launch({ executablePath: chrome });
});

after(async () => {
  await browser?.close();
  await (await vite)?.close();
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

const viteServer = () => vite ??= createServer({
  root,
  cacheDir: `${scratch}/vite-cache`,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});

/** Each console gets its own origin and synthetic `/api`; everything else comes from the shared Vite server. */
async function openConsole(t, routeApi, { initialHash = "#/library", ...contextOptions } = {}) {
  const { middlewares } = await viteServer();
  const server = createHttpServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (!url.pathname.startsWith("/api/")) return middlewares(req, res);
    routeApi(req, res, url).catch((error) => {
      console.error(error);
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain" });
      res.end(String(error));
    });
  });
  t.after(async () => {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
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
  await page.goto(`${origin}/${initialHash}`, { waitUntil: "domcontentloaded", timeout: 10000 });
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
    // Nothing links an item unless a case's route says so.
    const usedBy = /^\/api\/items\/([^/]+)\/used-by$/u.exec(url.pathname);
    if (usedBy && role) return reply(res, 200, { key: decodeURIComponent(usedBy[1]), usedBy: [] });
    return reply(res, 404, { error: "fixture_unexpected_request" });
  };
}

const chooseOption = async (control, name) => {
  await control.click();
  await control.page().getByRole("listbox").getByRole("option", { name, exact: true }).click();
};

/** Ends a demo session from the account menu in the top bar, by keyboard when `keyboard` is set. */
const endDemoSession = async (page, { keyboard = false } = {}) => {
  const account = page.getByRole("button", { name: "Account", exact: true });
  const item = page.getByRole("menuitem", { name: "End demo session", exact: true });
  if (keyboard) {
    await account.press("Enter");
    await item.press("Enter");
  } else {
    await account.click();
    await item.click();
  }
};

/** Opens the account menu and waits for the signed-in email in it. */
const openAccountMenu = async (page, email) => {
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menu").getByText(email, { exact: true }).waitFor();
};

/**
 * Holds a hold-to-confirm button for `ms`: with the mouse, or by holding Enter on the focused button with `keyboard`.
 * A hold shorter than the button's duration (1.2s) must not confirm.
 */
const holdButton = async (button, { keyboard = false, ms = 1500 } = {}) => {
  const page = button.page();
  if (keyboard) {
    await button.focus();
    await page.keyboard.down("Enter");
    await page.waitForTimeout(ms);
    await page.keyboard.up("Enter");
    return;
  }
  await button.hover();
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
};

/**
 * Holds every request to the API path `pathname` until `release()`, then lets `fixture` answer it, so a case can look at
 * a screen while that one request is still loading. `arrived` settles when the first held request comes in. The hold
 * ends with the case, so a request still held then doesn't keep the server open.
 */
const holdApi = (t, pathname, fixture) => {
  const gate = Promise.withResolvers();
  const arrived = Promise.withResolvers();
  t.after(() => gate.resolve());
  return {
    fixture: async (req, res, url) => {
      if (url.pathname === pathname) {
        arrived.resolve();
        await gate.promise;
      }
      return fixture(req, res, url);
    },
    arrived: arrived.promise,
    release: () => gate.resolve(),
  };
};

/** The app's toast region, which announces every toast politely. */
const toasts = (page) => page.getByRole("status", { name: "Notifications", exact: true });

/**
 * The `GET /api/changes` reply for `changes`: all of them without `limit`, as the dashboard asks, otherwise one page with
 * its `total` and per-status `counts`, as the server returns it.
 */
const changePage = (changes, url, me = "member@example.test") => {
  // `author=me` limits the list, and its counts, to the signed-in persona's own Changes, newest first when unpaged.
  if (url.searchParams.get("author") === "me") {
    const own = changes.filter((change) => change.author === me);
    // The unpaged list is newest first, as the servers return it.
    if (!url.searchParams.has("limit")) own.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const rest = new URL(url);
    rest.searchParams.delete("author");
    return changePage(own, rest, me);
  }
  if (!url.searchParams.has("limit")) return { changes };
  const status = url.searchParams.get("status");
  const limit = Number(url.searchParams.get("limit"));
  const offset = Number(url.searchParams.get("offset") ?? 0);
  // Every status leads with the open Changes, like the servers do; the open list itself starts with the oldest.
  const byAge = (list) => [...list].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const matching = status ? status === "open" ? byAge(changes.filter((change) => change.status === "open")) : changes.filter((change) => change.status === status)
    : [...changes.filter((change) => change.status === "open"), ...changes.filter((change) => change.status !== "open")];
  const count = (value) => changes.filter((change) => change.status === value).length;
  return { changes: matching.slice(offset, offset + limit), total: matching.length,
    counts: { all: changes.length, open: count("open"), approved: count("approved"), rejected: count("rejected") } };
};

export { changePage, reply, body, openConsole, identityFixture, holdApi, chooseOption, endDemoSession, openAccountMenu, holdButton, toasts };
