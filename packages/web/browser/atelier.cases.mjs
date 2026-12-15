import assert from "node:assert/strict";
import { test } from "node:test";
import { changePage, reply, openConsole, identityFixture } from "./harness.mjs";
import { ruleKey, ruleUrl, ruleDetail } from "./fixtures.mjs";
import { contrastAgainstSurface } from "./contrast.mjs";

// The Atelier world: a sage-stone ground, fig plum accent, Figtree for UI, Bricolage Grotesque for page titles and
// Fragment Mono for IDs, rounded 22px cards, 12px controls and pill badges.
const itemRoute = (_req, res, url) => {
  if (url.pathname !== ruleUrl) return false;
  reply(res, 200, ruleDetail(2));
  return true;
};
const itemHash = `#/standards/items/${encodeURIComponent(ruleKey)}`;
const palettes = {
  light: { ground: "rgb(232, 236, 230)", accent: "rgb(123, 46, 102)", ink: "rgb(28, 38, 31)" },
  dark: { ground: "rgb(17, 21, 18)", accent: "rgb(228, 163, 208)", ink: "rgb(234, 240, 233)" },
};
const setTheme = (page, theme) => page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
/** Resolves a custom property to the colour the browser paints for it. */
const resolveColor = (page, token) => page.evaluate((token) => {
  const probe = document.createElement("span");
  probe.style.backgroundColor = `var(${token})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return color;
}, token);

test("the console sets UI in Figtree, page titles in Bricolage Grotesque and IDs in Fragment Mono, served by itself", async (t) => {
  const page = await openConsole(t, identityFixture({ route: itemRoute }), { initialHash: itemHash, reducedMotion: "reduce" });
  await page.getByRole("heading", { level: 1, name: "Check page bounds" }).waitFor();
  const type = await page.evaluate(async () => {
    const code = document.createElement("code");
    code.textContent = "rule:paging/orders";
    document.querySelector("main").append(code);
    const loads = await Promise.all(['16px "Figtree Variable"', '700 30px "Bricolage Grotesque Variable"', '12px "Fragment Mono"']
      .map(async (font) => (await document.fonts.load(font)).length > 0));
    const family = (element) => getComputedStyle(element).fontFamily;
    const result = { body: family(document.body), title: family(document.querySelector("h1")), code: family(code), loads,
      fonts: performance.getEntriesByType("resource").map((entry) => entry.name).filter((name) => /\.woff2?(\?|$)|fonts\./.test(name)),
      origin: location.origin };
    code.remove();
    return result;
  });
  assert.match(type.body, /^"Figtree Variable"/);
  assert.match(type.title, /^"Bricolage Grotesque Variable"/);
  assert.match(type.code, /^"Fragment Mono"/);
  assert.match(type.code, /monospace/, "IDs keep a monospace fallback");
  assert.deepEqual(type.loads, [true, true, true], "each face is available from the console's own CSS");
  assert.ok(type.fonts.length > 0, "the faces load as files");
  for (const font of type.fonts) assert.ok(font.startsWith(type.origin), `${font} comes from the console, not a font service`);
});

test("base controls take the Atelier geometry and fig plum accent in both themes", async (t) => {
  const page = await openConsole(t, identityFixture({ route: itemRoute }), { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const newDraft = page.getByRole("link", { name: "New draft", exact: true });
  await newDraft.waitFor();
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    const { ground, accent, ink } = palettes[theme];
    const body = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      return { background: root.backgroundColor, color: getComputedStyle(document.body).color };
    });
    assert.equal(body.background, ground, `${theme} sage-stone ground`);
    assert.equal(body.color, ink, `${theme} ink`);
    const primary = await newDraft.evaluate((link) => {
      const style = getComputedStyle(link);
      return { background: style.backgroundColor, radius: style.borderRadius, shadow: style.boxShadow, weight: style.fontWeight };
    });
    assert.equal(primary.background, accent, `${theme} primary is fig plum`);
    assert.equal(primary.radius, "12px", `${theme} primary radius`);
    assert.equal(primary.weight, "600");
    if (theme === "light") assert.match(primary.shadow, /rgba\(123, 46, 102/, "the light primary carries a plum glow");
    else assert.equal(primary.shadow, "none", "the dark primary has no glow");

    await page.keyboard.press("Tab");
    await newDraft.focus();
    const ring = await newDraft.evaluate((link) => {
      const style = getComputedStyle(link);
      return { visible: link.matches(":focus-visible"), style: style.outlineStyle, width: style.outlineWidth, offset: style.outlineOffset, color: style.outlineColor };
    });
    assert.deepEqual(ring, { visible: true, style: "solid", width: "2px", offset: "2px", color: await resolveColor(page, "--focus") }, `${theme} focus ring`);
  }

  await page.goto(new URL(`/${itemHash}`, page.url()).href);
  await page.getByRole("heading", { level: 1, name: "Check page bounds" }).waitFor();
  const tabs = page.getByRole("tablist", { name: "Editor mode" });
  await tabs.locator(".smooth-tabs-indicator").waitFor();
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    const shapes = await page.evaluate(() => {
      const radius = (element) => getComputedStyle(element).borderRadius;
      const panel = document.querySelector(".panel");
      const tray = document.querySelector('[role="tablist"][aria-label="Editor mode"]');
      return {
        panel: radius(panel),
        field: radius(document.querySelector('input[aria-label="Summary"], textarea[aria-label="Summary"]') ?? [...document.querySelectorAll("input, textarea")].find((field) => field.labels?.[0]?.textContent?.includes("Summary"))),
        badge: radius(document.querySelector('[data-slot="badge"]')),
        outline: radius([...document.querySelectorAll("main a")].find((link) => link.textContent.trim() === "New draft")),
        tray: radius(tray), trayBackground: getComputedStyle(tray).backgroundColor,
        option: radius(tray.querySelector(".smooth-tabs-indicator")),
        optionBackground: getComputedStyle(tray.querySelector(".smooth-tabs-indicator")).backgroundColor,
      };
    });
    assert.equal(shapes.panel, "22px", `${theme} card radius`);
    assert.equal(shapes.field, "12px", `${theme} field radius`);
    assert.equal(shapes.badge, "999px", `${theme} pill badge`);
    assert.equal(shapes.outline, "12px", `${theme} outline button radius`);
    assert.equal(shapes.tray, "16px", `${theme} tray radius`);
    assert.equal(shapes.trayBackground, await resolveColor(page, "--surface-3"), `${theme} tray sits on surface-3`);
    assert.equal(shapes.option, "12px", `${theme} raised option radius`);
    assert.notEqual(shapes.optionBackground, shapes.trayBackground, `${theme} the chosen option is raised off the tray`);
  }
});

// The shell: a floating sidebar card, a plum current item, a pill search and a quiet top bar.
const rgb = (color) => color.match(/[\d.]+/g).slice(0, 3).map(Number);
const luminance = (color) => {
  const [r, g, b] = rgb(color).map((value) => { const channel = value / 255; return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

test("the sidebar floats as a rounded card with a plum current item in both themes", async (t) => {
  const page = await openConsole(t, identityFixture({ route: itemRoute }), { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const current = page.getByRole("navigation", { name: "Workspace", exact: true }).locator("a[aria-current]");
  await current.waitFor();
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    const look = await page.evaluate(() => {
      const side = document.querySelector(".workspace-sidebar");
      const box = side.getBoundingClientRect();
      const style = getComputedStyle(side);
      const marker = getComputedStyle(document.querySelector(".workspace-link-marker"));
      const link = getComputedStyle(document.querySelector(".workspace-link[aria-current]"));
      const name = getComputedStyle(document.querySelector(".workspace-brand strong"));
      const search = document.querySelector(".workspace-search");
      const pill = getComputedStyle(search);
      return {
        radius: style.borderRadius, left: box.left, top: box.top, bottom: innerHeight - box.bottom, shadow: style.boxShadow,
        markerBackground: marker.backgroundColor, markerShadow: marker.boxShadow, markerRadius: marker.borderRadius,
        linkColor: link.color, brandFont: name.fontFamily, searchRadius: pill.borderRadius, searchHeight: search.getBoundingClientRect().height,
        topbarBorder: getComputedStyle(document.querySelector(".workspace-topbar")).borderBottomWidth,
      };
    });
    assert.equal(look.radius, "22px", `${theme}: the sidebar is a 22px card`);
    assert.deepEqual([look.left, look.top, look.bottom], [12, 12, 12], `${theme}: the card floats 12px from the edges`);
    assert.notEqual(look.shadow, "none", `${theme}: the card has the panel shadow`);
    assert.equal(look.markerBackground, await resolveColor(page, "--accent"), `${theme}: the current item is filled plum`);
    assert.equal(look.markerRadius, "12px");
    assert.equal(look.linkColor, await resolveColor(page, "--on-accent"), `${theme}: the current label reads on the plum`);
    assert.equal(look.markerShadow, "none", `${theme}: only the primary button glows, not the current item`);
    assert.match(look.brandFont, /^"Bricolage Grotesque Variable"/, "the brand is set in the title face");
    assert.ok(parseFloat(look.searchRadius) >= look.searchHeight / 2, `${theme}: the search field is a pill`);
    assert.equal(look.topbarBorder, "0px", `${theme}: the top bar has no rule under it`);
  }
});

test("the current nav item keeps a visible focus ring in both themes", async (t) => {
  const page = await openConsole(t, identityFixture({ route: itemRoute }), { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const current = page.getByRole("navigation", { name: "Workspace", exact: true }).locator("a[aria-current]");
  await current.waitFor();
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    await page.keyboard.press("Tab");
    await current.focus();
    const ring = await current.evaluate((link) => {
      const style = getComputedStyle(link);
      return { width: parseFloat(style.outlineWidth), style: style.outlineStyle, color: style.outlineColor,
        surround: getComputedStyle(document.querySelector(".workspace-sidebar")).backgroundColor, focused: link === document.activeElement };
    });
    assert.equal(ring.focused, true);
    assert.notEqual(ring.style, "none", `${theme}: the focused current item has an outline`);
    assert.ok(ring.width >= 2, `${theme}: the ring is at least 2px`);
    assert.ok(ratio(ring.color, ring.surround) >= 3, `${theme}: the ring is 3:1 against the sidebar`);
  }
});

test("the floating sidebar and pill search fit a 320px screen", async (t) => {
  const page = await openConsole(t, identityFixture({ persona: null, devSignIn: true }), { viewport: { width: 320, height: 640 }, reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Continue as member", exact: true }).click();
  const banner = page.getByRole("banner");
  await banner.getByRole("button", { name: "Open workspace menu", exact: true }).waitFor();
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  assert.equal(await fits(), true, "no horizontal scroll with the sidebar folded away");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".workspace-sidebar")).display), "none");
  const boxes = [];
  for (const [role, name] of [["button", "Open workspace menu"], ["button", "Search workspace"], ["button", "Dark theme"], ["button", "Account"]]) {
    const box = await banner.getByRole(role, { name, exact: true }).boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 320, `${name} fits the top bar`);
    boxes.push([name, box]);
  }
  for (const [index, [name, box]] of boxes.entries()) for (const [other, next] of boxes.slice(index + 1)) {
    assert.ok(box.x + box.width <= next.x + 0.5 || next.x + next.width <= box.x + 0.5, `${name} does not overlap ${other}`);
  }
  await banner.getByRole("button", { name: "Open workspace menu", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.waitFor();
  await page.waitForTimeout(400);
  const sheetBox = await sheet.boundingBox();
  assert.ok(sheetBox && sheetBox.x >= 0 && sheetBox.x + sheetBox.width <= 320, "the drawer fits the screen");
  assert.equal(await fits(), true, "no horizontal scroll with the drawer open");
});

test("reduced motion keeps nav and buttons still", async (t) => {
  const page = await openConsole(t, identityFixture({ route: itemRoute }), { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const navigation = page.getByRole("navigation", { name: "Workspace", exact: true });
  const link = navigation.locator("a:not([aria-current])").first();
  const primary = page.getByRole("link", { name: "New draft", exact: true });
  await link.waitFor();
  for (const target of [link, primary]) {
    await target.hover();
    const motion = await target.evaluate((element) => {
      const style = getComputedStyle(element);
      return { still: style.transitionProperty === "none" || style.transitionDuration.split(",").every((value) => value.trim() === "0s"),
        durations: style.transitionDuration, translate: style.translate, transform: style.transform };
    });
    assert.ok(motion.still, `nothing transitions: ${motion.durations}`);
    assert.ok(motion.translate === "none" || motion.translate === "0px", `no lift: ${motion.translate}`);
    assert.ok(motion.transform === "none", `no transform: ${motion.transform}`);
  }
});

// Pages: panels tint by what they hold. Your drafts is plum and the approved-standards summary is sage, neither with a
// shadow; the review queue and recent changes stay white cards.
test("tinted dashboard panels keep readable text in both themes", async (t) => {
  const route = (_req, res, url) => {
    if (url.pathname === "/api/changes") return reply(res, 200, changePage([], url)), true;
    if (url.pathname === "/api/items") {
      return reply(res, 200, { items: [
        { key: "rule:a/one", kind: "rule", id: "a/one", summary: "Approved one", draftVersion: 1, approvedVersion: 1, etag: '"1"', draftAuthor: null, inReview: false },
        { key: "rule:mine/one", kind: "rule", id: "mine/one", summary: "Summary of mine/one", draftVersion: 2, approvedVersion: null, etag: '"2"', draftAuthor: "maintainer@example.test", inReview: false },
      ], next: null }), true;
    }
    return false;
  };
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route }), { initialHash: "#/dashboard", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const drafts = page.getByRole("region", { name: "Your drafts", exact: true });
  await drafts.getByRole("link", { name: "Summary of mine/one", exact: true }).waitFor();
  await page.getByText("1 Rule", { exact: true }).waitFor();
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    const tints = {
      drafts: await drafts.evaluate((panel) => ({ background: getComputedStyle(panel).backgroundColor, shadow: getComputedStyle(panel).boxShadow })),
      summary: await page.locator("#summary-standards").evaluate((heading) => {
        const item = heading.closest(".summary-item");
        return { background: getComputedStyle(item).backgroundColor, shadow: getComputedStyle(item).boxShadow };
      }),
      queue: await page.getByRole("region", { name: "Recently decided", exact: true }).evaluate((panel) => getComputedStyle(panel).backgroundColor),
    };
    assert.equal(tints.drafts.background, await resolveColor(page, "--accent-tint"), `${theme}: Your drafts sits on the plum tint`);
    assert.equal(tints.summary.background, await resolveColor(page, "--sage-tint"), `${theme}: the approved summary sits on the sage tint`);
    assert.equal(tints.drafts.shadow, "none", `${theme}: the drafts tint has no shadow`);
    assert.equal(tints.summary.shadow, "none", `${theme}: the sage tint has no shadow`);
    assert.equal(tints.queue, await resolveColor(page, "--surface"), `${theme}: recent changes stays a white card`);
    const readable = async (locator, label) => assert.ok(await locator.evaluate(contrastAgainstSurface, "color") >= 4.5, `${theme}: ${label} reads at 4.5:1`);
    await readable(page.locator("#dashboard-drafts"), "the drafts heading");
    await readable(drafts.locator("small.muted").first(), "the drafts muted text");
    await readable(drafts.getByRole("link", { name: "Submit drafts", exact: true }), "the Submit drafts link");
    await readable(page.locator("#summary-standards"), "the summary heading");
    await readable(page.locator("#summary-standards + .summary-value"), "the summary value");
    await readable(page.locator("#summary-standards ~ .summary-detail"), "the summary detail");
    await readable(page.getByRole("link", { name: "View all standards", exact: true }), "the summary link");
  }
});

// Accessibility floor: selected segments and field borders on the page ground have to hold in both themes.
const catalogFixture = identityFixture({
  route(_req, res, url) {
    if (url.pathname === "/api/items") { reply(res, 200, { items: [], next: null }); return true; }
    if (url.pathname === "/api/changes") { reply(res, 200, changePage([], url)); return true; }
    return false;
  },
});

test("a chosen segment stays 3:1 against its tray and keeps readable text in both themes", async (t) => {
  const page = await openConsole(t, catalogFixture, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.locator('.smooth-tab-list[data-variant="segments"] .smooth-tabs-indicator').first().waitFor();
  const measure = (selector, chosen) => page.evaluate(({ selector, chosen }) => {
    const tray = document.querySelector(selector);
    const option = tray.querySelector(chosen);
    return { tray: getComputedStyle(tray).backgroundColor, option: getComputedStyle(option).backgroundColor,
      text: getComputedStyle(option.closest("label, button") ?? option).color };
  }, { selector, chosen });
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    const kind = await measure('.smooth-tab-list[data-variant="segments"]', ".smooth-tabs-indicator");
    assert.ok(ratio(kind.option, kind.tray) >= 3, `${theme}: chosen kind vs tray ${ratio(kind.option, kind.tray)}`);
  }
  await page.goto(new URL("/#/changes", page.url()).href);
  const indicator = page.locator('.smooth-tab-list[data-variant="segments"] .smooth-tabs-indicator').first();
  await indicator.waitFor();
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    const seg = await measure('.smooth-tab-list[data-variant="segments"]', ".smooth-tabs-indicator");
    assert.ok(ratio(seg.option, seg.tray) >= 3, `${theme}: chosen segment vs tray ${ratio(seg.option, seg.tray)}`);
    const label = await page.locator('.smooth-tab-list[data-variant="segments"] .smooth-tab[data-selected]').first().evaluate((tab) => getComputedStyle(tab).color);
    assert.ok(ratio(label, seg.option) >= 4.5, `${theme}: chosen segment text`);
  }
});

test("a field on the page ground keeps its border 3:1 against that ground in both themes", async (t) => {
  const page = await openConsole(t, catalogFixture, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const search = page.getByRole("searchbox", { name: "Search standards", exact: true });
  await search.waitFor();
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    const { border, backdrop } = await search.evaluate((field) => {
      let layer = field.parentElement;
      let backdrop = "rgba(0, 0, 0, 0)";
      while (layer && /rgba\(.*, 0\)$|transparent/.test(backdrop)) { backdrop = getComputedStyle(layer).backgroundColor; layer = layer.parentElement; }
      return { border: getComputedStyle(field).borderTopColor, backdrop };
    });
    assert.ok(ratio(border, backdrop) >= 3, `${theme}: field border ${border} on ${backdrop} is ${ratio(border, backdrop)}`);
  }
});

const scanScales = () => {
  const visible = (element) => { const box = element.getBoundingClientRect(); const style = getComputedStyle(element); return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.opacity !== "0"; };
  const sizes = new Set(), weights = new Set(), radii = new Set();
  const offenders = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    if (!node.textContent.trim() || !element || !visible(element) || element.closest("svg, script, style")) continue;
    const style = getComputedStyle(element);
    sizes.add(parseFloat(style.fontSize)); weights.add(style.fontWeight);
    offenders.push([element.className?.toString?.() || element.tagName, style.fontSize, style.fontWeight]);
  }
  for (const element of document.body.querySelectorAll("*")) {
    if (element instanceof SVGElement || !visible(element)) continue;
    for (const corner of getComputedStyle(element).borderRadius.split(/[\s/]+/)) { radii.add(corner); if (!["0px", "8px", "12px", "16px", "22px", "999px", "50%"].includes(corner)) radii.add(corner + " " + element.tagName + "." + element.className); }
  }
  return { sizes: [...sizes], weights: [...weights], radii: [...radii], offenders };
};

test("type, weight and radius scales stay on the system", async (t) => {
  const route = (_req, res, url) => { if (url.pathname !== ruleUrl) return false; reply(res, 200, ruleDetail(2)); return true; };
  const page = await openConsole(t, identityFixture({ persona: "maintainer", route }), { initialHash: "#/dashboard", viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  for (const [hash, heading] of [["#/dashboard", "Dashboard"], ["#/standards", "Standards"], [itemHash, "Check page bounds"]]) {
    await page.goto(new URL("/" + hash, page.url()).href);
    await page.getByRole("heading", { level: 1, name: heading }).waitFor();
    for (const theme of ["light", "dark"]) {
      await setTheme(page, theme);
      const scan = await page.evaluate(scanScales);
      const badSizes = scan.sizes.filter((size) => ![12, 14, 16, 20].includes(size) && !(size >= 24 && size <= 30));
      assert.deepEqual(badSizes, [], hash + " " + theme + ": font sizes stay on 12 / 14 / 16 / 20 / title");
      assert.deepEqual(scan.weights.filter((weight) => !["400", "600", "650"].includes(weight)), [], hash + " " + theme + ": weights stay 400 / 600 / 650");
      assert.deepEqual(scan.radii.filter((radius) => !["0px", "8px", "12px", "16px", "22px", "999px", "50%"].includes(radius)), [], hash + " " + theme + ": radii stay on the scale");
    }
  }
});

test("the current nav item and the chosen segment have no glow", async (t) => {
  const page = await openConsole(t, identityFixture({ route: itemRoute }), { initialHash: "#/standards", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.getByRole("navigation", { name: "Workspace", exact: true }).locator("a[aria-current]").waitFor();
  const segment = page.locator('.smooth-tab-list[data-variant="segments"] .smooth-tabs-indicator').first();
  await segment.waitFor();
  for (const theme of ["light", "dark"]) {
    await setTheme(page, theme);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".workspace-link-marker")).boxShadow), "none", theme + ": no glow on the marker");
    assert.equal(await segment.evaluate((indicator) => getComputedStyle(indicator).boxShadow), "none", theme + ": only the primary button glows, not the chosen segment");
  }
});
