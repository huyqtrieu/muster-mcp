import assert from "node:assert/strict";
import { test } from "node:test";
import { body, chooseOption, identityFixture, openConsole, reply, toasts } from "./harness.mjs";

const step = (id, label, provider) => provider
  ? { id, label, type: "agent", agent: { provider, model: "default" } }
  : { id, label, type: "gate" };

const workflowItems = {
  "workflow:release-train": {
    summary: { draftVersion: 1, approvedVersion: 1 },
    item: {
      kind: "workflow", id: "release-train", name: "Release train", assignment_defaults: { role: "coder" },
      steps: [step("build", "Build", "claude-code"), step("ship", "Ship", "claude-code"), step("sign-off", "Sign off")],
      edges: [{ from: "build", to: "ship" }, { from: "ship", to: "sign-off" }],
    },
    createdAt: "2026-12-12T09:00:00.000Z",
  },
  "workflow:pr-review": {
    summary: { draftVersion: 2, approvedVersion: 1 },
    item: {
      kind: "workflow", id: "pr-review", name: "Pull request review",
      steps: [step("plan", "Plan", "claude-code"), step("review", "Review", "copilot-cli")],
      edges: [{ from: "plan", to: "review" }],
    },
    createdAt: "2026-12-10T09:00:00.000Z",
    review: { changeId: "chg-1", version: 2 },
  },
};

const workflowApi = (items = workflowItems) => async (req, res, url) => {
  if (url.pathname === "/api/items" && url.searchParams.get("kind") === "workflow") {
    const q = url.searchParams.get("q")?.toLowerCase();
    reply(res, 200, {
      items: Object.entries(items)
        .filter(([key, { item }]) => !q || key.includes(q) || item.name.toLowerCase().includes(q))
        .map(([key, { summary, item }]) => ({
          key, kind: "workflow", id: item.id, etag: "e", summary: null, ...summary,
        })),
      next: null,
    });
    return true;
  }
  const key = decodeURIComponent(url.pathname.replace("/api/items/", ""));
  const found = items[key];
  if (url.pathname.startsWith("/api/items/") && found) {
    const version = (number) => ({ version: number, digest: "d", author: "member@example.test", createdAt: found.createdAt, item: found.item });
    reply(res, 200, {
      key, kind: "workflow", id: found.item.id,
      draft: { ...version(found.summary.draftVersion), etag: "e" },
      approved: found.summary.approvedVersion ? version(found.summary.approvedVersion) : null,
      review: found.review ?? null,
      versions: [],
    });
    return true;
  }
  return false;
};

const rowFor = (page, name) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });
/** Ticks a provider behind Add filter, which applies at once, then closes the popover. */
const chooseProvider = async (page, name) => {
  await page.getByRole("button", { name: "Add filter", exact: true }).click();
  await page.getByRole("dialog", { name: "Add filter", exact: true }).getByRole("checkbox", { name, exact: true }).check();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Add filter", exact: true }).waitFor({ state: "hidden" });
};

test("the workflow list shows status and providers", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi() }), { initialHash: "#/workflows" });
  await page.getByRole("heading", { name: "Workflows", exact: true }).waitFor();
  await page.getByText("This screen doesn’t start agent sessions.").waitFor();
  const navigation = page.getByRole("navigation", { name: "Workspace" });
  assert.equal(await navigation.getByRole("link", { name: "Workflows" }).getAttribute("aria-current"), "page");

  const approved = rowFor(page, "Release train");
  await approved.getByText("Approved v1").waitFor();
  await approved.getByText("Claude Code", { exact: true }).waitFor();
  await approved.getByText("3 steps").waitFor();
  assert.equal(await approved.getByText("GitHub Copilot CLI").count(), 0);

  const review = rowFor(page, "Pull request review");
  await review.getByText("In review").waitFor();
  await review.getByText("GitHub Copilot CLI", { exact: true }).waitFor();
  await review.getByText("workflow:pr-review").waitFor();
});

test("a draft ahead of the approved version reads as a draft", async (t) => {
  const items = { ...workflowItems, "workflow:pr-review": { ...workflowItems["workflow:pr-review"], review: undefined } };
  const page = await openConsole(t, identityFixture({ route: workflowApi(items) }), { initialHash: "#/workflows" });
  await rowFor(page, "Pull request review").getByText("Draft v2").waitFor();
  await rowFor(page, "Release train").getByText("Approved v1").waitFor();
});

test("filters narrow the list without leaving the page", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi() }), { initialHash: "#/workflows" });
  await rowFor(page, "Pull request review").getByText("In review").waitFor();
  await chooseProvider(page, "GitHub Copilot CLI");
  await page.getByRole("listitem").filter({ hasText: "Release train" }).waitFor({ state: "detached" });
  assert.equal(await page.getByRole("list", { name: "Workflows" }).getByRole("listitem").count(), 1);
  assert.equal(await page.evaluate(() => location.hash), "#/workflows");

  await page.getByRole("button", { name: "Clear filters" }).click();
  assert.equal(await page.getByRole("list", { name: "Workflows" }).getByRole("listitem").count(), 2);
  await page.getByRole("radiogroup", { name: "Status", exact: true }).getByRole("radio", { name: "Approved", exact: true }).click();
  await page.getByRole("listitem").filter({ hasText: "Pull request review" }).waitFor({ state: "detached" });
  assert.equal(await page.getByRole("list", { name: "Workflows" }).getByRole("listitem").count(), 1);
  assert.equal(await page.evaluate(() => location.hash), "#/workflows?status=approved");
});

test("searching asks the server and sorting by name reorders the rows", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi() }), { initialHash: "#/workflows" });
  const names = () => page.getByRole("list", { name: "Workflows" }).getByRole("link").allInnerTexts();
  await rowFor(page, "Release train").getByText("Approved v1").waitFor();
  assert.deepEqual(await names(), ["Release train", "Pull request review"]);
  await page.getByRole("combobox", { name: "Sort", exact: true }).click();
  await page.getByRole("listbox").getByRole("option", { name: "Name", exact: true }).click();
  assert.deepEqual(await names(), ["Pull request review", "Release train"]);
  await page.getByRole("combobox", { name: "Sort", exact: true }).click();
  await page.getByRole("listbox").getByRole("option", { name: "Updated, newest first", exact: true }).click();

  // Typing searches after a short pause, without a search button.
  await page.getByRole("searchbox", { name: "Search workflows" }).fill("release");
  await rowFor(page, "Release train").waitFor();
  await page.getByRole("listitem").filter({ hasText: "Pull request review" }).waitFor({ state: "detached" });
  assert.deepEqual(await names(), ["Release train"]);
});

test("a workflow opens from its row menu, and the standards link for it redirects", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi() }), { initialHash: "#/workflows" });
  await rowFor(page, "Release train").waitFor();
  await page.getByRole("button", { name: "Actions for Release train" }).click();
  await page.getByRole("menuitem", { name: "Open" }).click();
  await page.waitForFunction(() => location.hash === "#/workflows/items/workflow%3Arelease-train");
  await page.getByRole("heading", { name: "Release train", exact: true }).waitFor();

  await page.evaluate(() => { location.hash = "#/library/items/workflow%3Apr-review"; });
  await page.waitForFunction(() => location.hash === "#/workflows/items/workflow%3Apr-review");
});

test("the workflow list fits a 320px screen", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi() }), { initialHash: "#/workflows", viewport: { width: 320, height: 640 } });
  await rowFor(page, "Pull request review").getByText("In review").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

const editorHash = (key) => `#/workflows/items/${encodeURIComponent(key)}`;
const wide = { width: 1440, height: 900 };
const openEditor = async (t, { key = "workflow:release-train", viewport = wide, route, items, reducedMotion } = {}) => {
  const api = workflowApi(items);
  const page = await openConsole(t, identityFixture({ route: async (req, res, url) => (await route?.(req, res, url)) || api(req, res, url) }),
    { initialHash: editorHash(key), viewport, ...(reducedMotion ? { reducedMotion } : {}) });
  const canvas = page.getByRole("region", { name: "Workflow canvas" });
  await canvas.getByRole("group", { name: "Build (Agent step)" }).waitFor();
  // The first fit runs once React Flow has measured the steps; drops and positions are only stable after it.
  await page.waitForFunction(() => document.querySelector(".react-flow__viewport")?.style.transform !== "translate(0px, 0px) scale(1)");
  return { page, canvas };
};
const isFocused = (locator) => locator.evaluate((element) => element === document.activeElement);
/** Opens the findings list under the toolbar's validation status. */
const showFindings = async (page) => {
  const panel = page.getByRole("region", { name: "Validation" });
  await panel.getByRole("button", { name: "Show findings", exact: true }).click();
  await panel.getByRole("list", { name: "Findings" }).waitFor();
  return panel;
};

test("a step dragged from the palette lands where it is dropped", async (t) => {
  const { page, canvas } = await openEditor(t);
  const start = await canvas.boundingBox();
  const drop = { x: Math.round(start.width / 2), y: Math.round(start.height / 2 + 100) };
  await page.getByRole("region", { name: "Step palette" }).getByRole("button", { name: "Check", exact: true })
    .dragTo(canvas.locator(".react-flow__pane"), { targetPosition: drop });
  const added = await canvas.getByRole("group", { name: "Check (Check)" }).boundingBox();
  // Measured again because the drag may scroll the page to reach the drop point.
  const box = await canvas.boundingBox();
  const point = { x: box.x + drop.x, y: box.y + drop.y };
  assert.ok(added.x <= point.x && point.x <= added.x + added.width && added.y <= point.y && point.y <= added.y + added.height,
    `the step covers the drop point ${JSON.stringify(point)}: ${JSON.stringify(added)}`);
  await page.getByText("Unsaved changes").waitFor();
});

test("a step can be added, connected and removed by keyboard", async (t) => {
  const { page, canvas } = await openEditor(t);
  await page.getByRole("region", { name: "Step palette" }).getByRole("button", { name: "Check", exact: true }).focus();
  await page.keyboard.press("Enter");
  const added = canvas.getByRole("group", { name: "Check (Check)" });
  // Focus follows once React Flow has measured and shown the new step.
  await page.waitForFunction((element) => element === document.activeElement, await added.elementHandle());

  await page.keyboard.press("Tab");
  const actions = canvas.getByRole("button", { name: "Actions for Check" });
  assert.equal(await isFocused(actions), true);
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Connect Check to…" }).press("ArrowRight");
  await page.getByRole("menuitem", { name: "Sign off", exact: true }).press("Enter");
  const edge = canvas.getByRole("group", { name: "Connection from Check to Sign off" });
  await edge.waitFor({ state: "attached" });
  await page.getByRole("status").filter({ hasText: "Connected Check to Sign off." }).waitFor({ state: "attached" });

  const position = () => added.evaluate((element) => element.style.transform);
  await added.focus();
  // Space selects the focused step (Enter would open its details), and the arrow keys then move it.
  await page.keyboard.press(" ");
  const before = /translate\((-?[\d.]+)px, *(-?[\d.]+)px\)/.exec(await position());
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(([element, x]) => !element.style.transform.startsWith(`translate(${x}px`),
    [await added.elementHandle(), before[1]]);
  assert.equal(await position(), `translate(${Number(before[1]) + 20}px, ${before[2]}px)`, "an arrow key moves the step 20px");
  await page.keyboard.press("Delete");
  await added.waitFor({ state: "detached" });
  await edge.waitFor({ state: "detached" });
  await page.waitForFunction((element) => element === document.activeElement, await canvas.elementHandle());
});

test("undo restores a deleted step", async (t) => {
  const { page, canvas } = await openEditor(t);
  const undo = page.getByRole("button", { name: "Undo" });
  const redo = page.getByRole("button", { name: "Redo" });
  assert.equal(await undo.isDisabled(), true);
  const ship = canvas.getByRole("group", { name: "Ship (Agent step)" });
  await ship.click();
  await page.waitForFunction((element) => element.classList.contains("selected"), await ship.elementHandle());
  await page.keyboard.press("Delete");
  await ship.waitFor({ state: "detached" });
  await canvas.getByRole("group", { name: "Connection from Build to Ship" }).waitFor({ state: "detached" });
  await page.getByText("Unsaved changes").waitFor();

  await page.keyboard.press("ControlOrMeta+z");
  await ship.waitFor();
  await canvas.getByRole("group", { name: "Connection from Build to Ship" }).waitFor({ state: "attached" });
  await canvas.getByRole("group", { name: "Connection from Ship to Sign off" }).waitFor({ state: "attached" });
  await page.getByText("Unsaved changes").waitFor({ state: "detached" });
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await ship.waitFor({ state: "detached" });
  await undo.click();
  await ship.waitFor();
  assert.equal(await redo.isDisabled(), false);
});

test("saving a workflow draft sends the canvas and clears unsaved changes", async (t) => {
  let saved;
  const { page, canvas } = await openEditor(t, {
    async route(req, res, url) {
      if (url.pathname !== "/api/items/workflow%3Arelease-train/draft" || req.method !== "PUT") return false;
      saved = { ifMatch: req.headers["if-match"], item: await body(req) };
      reply(res, 200, { key: "workflow:release-train", warnings: [], draft: {
        version: 2, digest: "d2", author: "member@example.test", createdAt: "2026-12-13T09:00:00.000Z", etag: "e2", item: saved.item,
      } });
      return true;
    },
  });
  await page.getByRole("region", { name: "Step palette" }).getByRole("button", { name: "Human gate", exact: true }).click();
  await canvas.getByRole("group", { name: "Human gate (Human gate)" }).waitFor();
  await page.getByText("Unsaved changes").waitFor();
  // A step nothing leads to is an error that marks it and blocks saving, so connect it first.
  await canvas.getByRole("group", { name: "Human gate (Human gate)" }).getByRole("img", { name: "1 error" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Save draft" }).isDisabled(), true);
  await page.getByRole("button", { name: "Fit view" }).click();
  // Connect it from Ship: an edge out of a gate needs a condition, and this one would have none.
  await canvas.getByRole("button", { name: "Actions for Ship" }).click();
  await page.getByRole("menuitem", { name: "Connect Ship to…" }).press("ArrowRight");
  await page.getByRole("menuitem", { name: "Human gate", exact: true }).click();
  await page.getByRole("region", { name: "Validation" }).getByText("No problems found.").waitFor();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Draft v2 saved.", { exact: true }).waitFor();
  assert.equal(saved.ifMatch, "e");
  assert.deepEqual(saved.item.steps.map((step) => step.id), ["build", "ship", "sign-off", "gate"]);
  assert.deepEqual(saved.item.edges.at(-1), { from: "ship", to: "gate" });
  assert.deepEqual(Object.keys(saved.item.layout).sort(), ["build", "gate", "ship", "sign-off"]);
  await page.getByText("Unsaved changes").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Submit for review" }).click();
  await page.getByRole("dialog").getByRole("heading", { name: "Submit for review" }).waitFor();
});

test("the editor fits a 360px viewport", async (t) => {
  const { page, canvas } = await openEditor(t, { viewport: { width: 360, height: 740 }, reducedMotion: "reduce" });
  assert.equal(await page.getByRole("region", { name: "Step palette" }).isVisible(), false);
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByRole("menuitem", { name: "Human gate" }).click();
  await canvas.getByRole("group", { name: "Human gate (Human gate)" }).waitFor();

  // Clicking a step only selects it; its details open from its menu, in a drawer as wide as the canvas.
  await canvas.getByRole("group", { name: "Build (Agent step)" }).click();
  const drawer = page.getByRole("region", { name: "Step details" });
  assert.equal(await drawer.isVisible(), false);
  await canvas.getByRole("button", { name: "Actions for Build" }).click();
  await page.getByRole("menuitem", { name: "Edit details" }).click();
  await drawer.getByRole("heading", { name: "Build" }).waitFor();
  assert.equal(await drawer.evaluate((element) => element.getAnimations().length), 0, "with reduced motion the drawer appears without sliding");
  const box = await drawer.boundingBox();
  const frame = await canvas.boundingBox();
  assert.ok(Math.abs(box.x - frame.x) <= 1 && Math.abs(box.width - frame.width) <= 1, `the drawer covers the canvas's width: ${JSON.stringify(box)}`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await drawer.getByRole("button", { name: "Close details" }).click();
  await drawer.waitFor({ state: "hidden" });
});

test("leaving the editor with unsaved changes asks first", async (t) => {
  const { page, canvas } = await openEditor(t);
  const here = await page.evaluate(() => location.hash);
  await page.getByRole("region", { name: "Step palette" }).getByRole("button", { name: "Human gate", exact: true }).click();
  const added = canvas.getByRole("group", { name: "Human gate (Human gate)" });
  await added.waitFor();

  await page.getByRole("link", { name: "Back to workflows" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Leave unsaved changes?" });
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Stay and edit" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => location.hash), here);
  await added.waitFor();

  await page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Workflows" }).click();
  await dialog.getByRole("button", { name: "Leave without saving" }).click();
  await page.waitForFunction(() => location.hash === "#/workflows");
  await page.getByRole("heading", { name: "Workflows", exact: true }).waitFor();
});

const zoomOf = (page) => page.evaluate(() =>
  Number(/scale\(([\d.]+)\)/u.exec(document.querySelector(".react-flow__viewport").style.transform)?.[1]));

test("steps open fitted at a readable zoom, every one in view", async (t) => {
  const { page, canvas } = await openEditor(t);
  const zoom = await zoomOf(page);
  assert.ok(zoom >= 0.85 && zoom <= 1, `the first view is readable: ${zoom}`);
  await page.getByRole("button", { name: `Zoom ${Math.round(zoom * 100)}%` }).waitFor();
  const box = await canvas.boundingBox();
  for (const name of ["Build (Agent step)", "Ship (Agent step)", "Sign off (Human gate)"]) {
    const step = await canvas.getByRole("group", { name }).boundingBox();
    assert.ok(step.x >= box.x && step.x + step.width <= box.x + box.width && step.y >= box.y && step.y + step.height <= box.y + box.height, `${name} is in view`);
  }
});

/** Opens a step's details in the drawer the one way they open from the pointer: Edit details in the step's menu. */
const inspectStep = async (page, canvas, group, label) => {
  const step = canvas.getByRole("group", { name: group });
  // Focusing a step pans it into view first, since a wide workflow opens from its start.
  await step.focus();
  await page.waitForFunction(([element, frame]) => {
    const box = element.getBoundingClientRect();
    const view = frame.getBoundingClientRect();
    return box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom;
  }, [await step.elementHandle(), await canvas.elementHandle()]);
  await step.getByRole("button", { name: `Actions for ${label}` }).click();
  await page.getByRole("menuitem", { name: "Edit details" }).click();
  await page.getByRole("menu").waitFor({ state: "detached" });
  const drawer = page.getByRole("region", { name: "Step details" });
  await drawer.getByRole("heading", { name: label, exact: true }).waitFor();
  return drawer;
};
/** Opens one of the step drawer's folds ("Inputs and outputs", "Skills, Templates and assets") unless it is open. */
const unfold = async (drawer, name) => {
  const fold = drawer.getByRole("button", { name, exact: true });
  // A gate or check has no folds: its inputs show as they are.
  if (await fold.count() === 0) return;
  if (await fold.getAttribute("aria-expanded") !== "true") await fold.click();
};
/** Waits for the details drawer to finish sliding in. */
const settled = (drawer) => drawer.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
const optionNames = async (control) => {
  await control.click();
  await control.page().getByRole("listbox").getByRole("option").first().waitFor();
  const names = await control.page().getByRole("listbox").getByRole("option").allTextContents();
  await control.page().keyboard.press("Escape");
  await control.page().getByRole("listbox").waitFor({ state: "detached" });
  return names;
};

test("changing provider resets an unavailable model", async (t) => {
  const { page, canvas } = await openEditor(t);
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  const model = inspector.getByRole("combobox", { name: "Model", exact: true });
  const effort = inspector.getByRole("combobox", { name: "Effort", exact: true });
  assert.equal(await model.innerText(), "Default");
  assert.deepEqual(await optionNames(inspector.getByRole("combobox", { name: "Provider", exact: true })),
    ["Claude Code", "GitHub Copilot CLI", "OpenAI Codex", "Google Antigravity"]);

  await chooseOption(inspector.getByRole("combobox", { name: "Provider", exact: true }), "Google Antigravity");
  await model.filter({ hasText: "Gemini 4 Neon" }).waitFor();
  assert.equal(await effort.innerText(), "Medium (default)");
  const notice = inspector.getByRole("status").filter({ hasText: "Google Antigravity doesn’t offer Default" });
  await notice.waitFor({ state: "attached" });
  assert.equal(await notice.getAttribute("aria-live"), "polite");
  await inspector.getByText("Checked against Google Antigravity docs on 2026-12-12").waitFor();
  assert.equal(await inspector.getByRole("link", { name: "Google Antigravity docs" }).getAttribute("href"), "https://antigravity.google/docs/models");
  await canvas.getByRole("group", { name: "Build (Agent step)" }).getByText("Google Antigravity").waitFor();

  await page.getByRole("button", { name: "Undo" }).click();
  await model.filter({ hasText: "Default" }).waitFor();
});

test("Gemini 3.1 Pro offers only Low and High", async (t) => {
  const { page, canvas } = await openEditor(t);
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  const model = inspector.getByRole("combobox", { name: "Model", exact: true });
  const effort = inspector.getByRole("combobox", { name: "Effort", exact: true });
  await chooseOption(inspector.getByRole("combobox", { name: "Provider", exact: true }), "Google Antigravity");
  await chooseOption(model, "Gemini 3.1 Pro");
  await effort.filter({ hasText: "High (default)" }).waitFor();
  assert.deepEqual(await optionNames(effort), ["Use Google Antigravity default", "Low", "High (default)"]);

  await chooseOption(model, "Orchestrator (Neon)");
  await effort.filter({ hasText: "This model has no effort setting" }).waitFor();
  assert.equal(await effort.isDisabled(), true);
});

test("a custom model shows a warning and every provider effort", async (t) => {
  const { page, canvas } = await openEditor(t);
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  const model = inspector.getByRole("combobox", { name: "Model", exact: true });
  await chooseOption(inspector.getByRole("combobox", { name: "Provider", exact: true }), "Google Antigravity");
  await chooseOption(model, "Custom model…");
  await inspector.getByRole("textbox", { name: "Custom model ID", exact: true }).fill("gemini-5-preview");
  await inspector.getByText("Model \"gemini-5-preview\" is not in the Google Antigravity registry").waitFor();
  assert.equal(await model.innerText(), "Custom model…");
  assert.deepEqual(await optionNames(inspector.getByRole("combobox", { name: "Effort", exact: true })),
    ["Use Google Antigravity default", "Low", "Medium", "High", "Extra"]);
  await canvas.getByRole("group", { name: "Build (Agent step)" }).getByText("gemini-5-preview").waitFor();

  await chooseOption(inspector.getByRole("combobox", { name: "Provider", exact: true }), "GitHub Copilot CLI");
  await model.filter({ hasText: "Claude Sonnet 5.5" }).waitFor();
  await inspector.getByText("Checked against GitHub Copilot CLI docs on 2026-12-12, from a docs summary; verify").waitFor();
});

const loopKey = "workflow:fix-loop";
// Review produces a review of Build's patch, so only the loop back is wrong: it is unbounded and has no condition.
const loopItem = {
  kind: "workflow", id: "fix-loop", name: "Fix loop",
  steps: [
    { id: "plan", label: "Plan", type: "agent", agent: { provider: "claude-code", output: "plan", produces: "plan" } },
    { id: "gate", label: "Approve", type: "gate", inputs: ["plan"] },
    { id: "build", label: "Build", type: "agent", inputs: ["plan"], agent: { provider: "claude-code", model: "sonnet", produces: "patch" } },
    { id: "review", label: "Review", type: "agent", inputs: ["build"], agent: { provider: "codex", produces: "review" } },
  ],
  edges: [{ from: "plan", to: "gate" }, { from: "gate", to: "build", when: "approved" }, { from: "build", to: "review" }, { from: "review", to: "build" }],
};

const loopDetail = (res) => {
  const version = { version: 1, digest: "d", author: "member@example.test", createdAt: "2026-12-12T09:00:00.000Z", item: loopItem };
  reply(res, 200, { key: loopKey, kind: "workflow", id: "fix-loop", draft: { ...version, etag: "e" }, approved: version, review: null, versions: [] });
};

test("the inspector edits a step and the loop back from review", async (t) => {
  let saved;
  const { page, canvas } = await openEditor(t, {
    key: loopKey,
    async route(req, res, url) {
      if (url.pathname === "/api/items" && url.searchParams.get("kind") === "agent") {
        reply(res, 200, { items: [{ key: "agent:reviewer", kind: "agent", id: "reviewer", draftVersion: 1, approvedVersion: 1, etag: "e", summary: null }], next: null });
        return true;
      }
      if (url.pathname === "/api/items/workflow%3Afix-loop/draft" && req.method === "PUT") {
        saved = await body(req);
        reply(res, 200, { key: loopKey, warnings: [], draft: {
          version: 2, digest: "d2", author: "member@example.test", createdAt: "2026-12-13T09:00:00.000Z", etag: "e2", item: saved,
        } });
        return true;
      }
      if (url.pathname !== "/api/items/workflow%3Afix-loop") return false;
      loopDetail(res);
      return true;
    },
  });
  let inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await unfold(inspector, "Inputs and outputs");
  await inspector.getByRole("textbox", { name: "Output", exact: true }).fill("patch");
  const instructions = inspector.getByRole("textbox", { name: "Instructions", exact: true });
  await inspector.getByText("0 / 2000 characters").waitFor();
  await instructions.fill("Keep the change small.");
  await inspector.getByText("22 / 2000 characters").waitFor();
  await unfold(inspector, "Skills, Templates and assets");
  await inspector.getByRole("checkbox", { name: "tdd", exact: true }).check();
  await chooseOption(inspector.getByRole("combobox", { name: "Agent Profile", exact: true }), "reviewer");

  inspector = await inspectStep(page, canvas, "Review (Agent step)", "Review");
  await inspector.getByRole("textbox", { name: "Label", exact: true }).fill("Independent review");
  await canvas.getByRole("group", { name: "Independent review (Agent step)" }).waitFor();
  await unfold(inspector, "Inputs and outputs");
  const inputs = inspector.getByRole("group", { name: "Inputs", exact: true });
  await inputs.getByRole("checkbox", { name: "patch (from Build)", exact: true }).check();
  await inputs.getByRole("checkbox", { name: "build (step ID of Build)", exact: true }).uncheck();
  await chooseOption(inspector.getByRole("combobox", { name: "Independent of", exact: true }), "Build");

  // Enter on a connection sets its condition and limit in a popover beside it.
  const loop = canvas.getByRole("group", { name: "Connection from Independent review to Build" });
  await loop.focus();
  await page.keyboard.press("Enter");
  const popover = page.getByRole("dialog", { name: "Independent review → Build" });
  await popover.getByText("A loop back needs a condition.").waitFor();
  await popover.getByText("A loop back needs a limit from 1 to 10.").waitFor();
  await chooseOption(popover.getByRole("combobox", { name: "Condition", exact: true }), "Changes requested");
  await chooseOption(popover.getByRole("combobox", { name: "Max rounds", exact: true }), "3");
  await popover.getByText("A loop back needs a limit from 1 to 10.").waitFor({ state: "detached" });
  await page.keyboard.press("Escape");
  await popover.waitFor({ state: "detached" });

  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Draft v2 saved.", { exact: true }).waitFor();
  assert.deepEqual(saved.steps[2].agent, {
    provider: "claude-code", model: "sonnet", profile: "reviewer", assets: ["tdd"], instructions: "Keep the change small.", output: "patch",
    produces: "patch",
  });
  assert.deepEqual({ ...saved.steps[3], agent: undefined }, { id: "review", label: "Independent review", type: "agent", inputs: ["patch"], independent_of: "build", agent: undefined });
  assert.deepEqual(saved.edges[3], { from: "review", to: "build", when: "changes_requested", max_rounds: 3 });
});

/** Opens `item` as a saved draft, with `route` answering first; `saved()` returns the body of the last Save draft. */
const openDraft = async (t, item, { route: extra, viewport } = {}) => {
  const key = `workflow:${item.id}`;
  let saved;
  const version = { version: 1, digest: "d", author: "member@example.test", createdAt: "2026-12-12T09:00:00.000Z", item };
  const editor = await openEditor(t, {
    key, ...(viewport ? { viewport } : {}),
    async route(req, res, url) {
      if (await extra?.(req, res, url)) return true;
      if (url.pathname === `/api/items/${encodeURIComponent(key)}/draft` && req.method === "PUT") {
        saved = await body(req);
        reply(res, 200, { key, warnings: [], draft: { ...version, version: 2, digest: "d2", etag: "e2", item: saved } });
        return true;
      }
      if (url.pathname !== `/api/items/${encodeURIComponent(key)}`) return false;
      reply(res, 200, { key, kind: "workflow", id: item.id, draft: { ...version, etag: "e" }, approved: version, review: null, versions: [] });
      return true;
    },
  });
  const save = async () => {
    await editor.page.getByRole("button", { name: "Save draft" }).click();
    await editor.page.getByText("Draft v2 saved.", { exact: true }).waitFor();
    return saved;
  };
  return { ...editor, save };
};

test("a join step takes both branch outputs", async (t) => {
  const { page, canvas, save } = await openDraft(t, {
    kind: "workflow", id: "join", name: "Join",
    steps: [
      { id: "plan", label: "Plan", type: "agent", agent: { provider: "claude-code", output: "plan", produces: "plan" } },
      { id: "approve", label: "Approve", type: "gate", inputs: ["plan"] },
      { id: "build", label: "Build", type: "agent", inputs: ["plan"], agent: { provider: "claude-code", output: "patch-a", produces: "patch" } },
      { id: "alt", label: "Alternative", type: "agent", inputs: ["plan"], agent: { provider: "codex", output: "patch-b", produces: "patch" } },
      // Written elsewhere: an input nothing upstream produces.
      { id: "compare", label: "Compare", type: "agent", inputs: ["spec"], agent: { provider: "claude-code" } },
    ],
    edges: [{ from: "plan", to: "approve" }, { from: "approve", to: "build", when: "approved" }, { from: "approve", to: "alt", when: "approved" },
      { from: "build", to: "compare" }, { from: "alt", to: "compare" }],
  });
  const inspector = await inspectStep(page, canvas, "Compare (Agent step)", "Compare");
  await unfold(inspector, "Inputs and outputs");
  const inputs = inspector.getByRole("group", { name: "Inputs", exact: true });
  const names = await inputs.getByRole("checkbox").evaluateAll((boxes) => boxes.map((box) => [box.labels[0].textContent, box.checked]));
  // The unknown input stays listed and checked, so editing here never drops it silently.
  assert.deepEqual(names, [["plan (from Plan)", false], ["patch-a (from Build)", false], ["patch-b (from Alternative)", false],
    ["spec (not produced upstream)", true]]);
  await inputs.getByRole("checkbox", { name: "patch-a (from Build)", exact: true }).check();
  await inputs.getByRole("checkbox", { name: "patch-b (from Alternative)", exact: true }).check();
  // Unticked, it stays listed until another step is selected, so a slip can be undone here.
  await inputs.getByRole("checkbox", { name: "spec (not produced upstream)", exact: true }).uncheck();
  await page.getByRole("region", { name: "Validation" }).getByText("No problems found.").waitFor();
  const saved = await save();
  assert.deepEqual(saved.steps[4].inputs, ["patch-a", "patch-b"]);
});

test("produces sets the artifact kind", async (t) => {
  // A draft from before steps declared what they produce: Build hands on a patch, but reads as notes.
  const { page, canvas, save } = await openDraft(t, {
    kind: "workflow", id: "legacy-build", name: "Legacy build",
    steps: [
      { id: "plan", label: "Plan", type: "agent", agent: { provider: "claude-code", output: "plan", produces: "plan" } },
      { id: "approve", label: "Approve", type: "gate", inputs: ["plan"] },
      { id: "build", label: "Build", type: "agent", inputs: ["plan"], agent: { provider: "claude-code", output: "patch" } },
      { id: "checks", label: "Run checks", type: "check", inputs: ["patch"] },
    ],
    edges: [{ from: "plan", to: "approve" }, { from: "approve", to: "build", when: "approved" }, { from: "build", to: "checks" }],
  });
  const panel = page.getByRole("region", { name: "Validation" });
  await panel.getByText("1 error", { exact: true }).waitFor();
  const build = canvas.getByRole("group", { name: "Build (Agent step)" });
  await build.getByText("Notes", { exact: true }).waitFor();
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await unfold(inspector, "Inputs and outputs");
  const produces = inspector.getByRole("combobox", { name: "Produces", exact: true });
  assert.equal(await produces.innerText(), "Notes");
  await chooseOption(produces, "Patch");
  await panel.getByText("No problems found.").waitFor();
  // The card says what kind the output is; an output named like its kind ("patch") isn't repeated beside it.
  await build.getByText("Patch", { exact: true }).waitFor();
  assert.equal(await build.getByText("patch", { exact: true }).count(), 0);
  const saved = await save();
  assert.equal(saved.steps[2].agent.produces, "patch");
});

test("the step drawer leads with its instructions and folds inputs, outputs and assets, which a finding opens", async (t) => {
  // Written elsewhere: Build produces a kind the schema doesn't know, so a finding points at its Produces field.
  const { page, canvas } = await openDraft(t, {
    kind: "workflow", id: "folded", name: "Folded",
    steps: [
      { id: "plan", label: "Plan", type: "agent", agent: { provider: "claude-code", output: "plan", produces: "plan" } },
      { id: "build", label: "Build", type: "agent", inputs: ["plan"], agent: { provider: "claude-code", output: "patch", produces: "bundle", assets: ["tdd"] } },
    ],
    edges: [{ from: "plan", to: "build" }],
  }, { viewport: { width: 1280, height: 900 } });
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await settled(inspector);
  const instructions = inspector.getByRole("textbox", { name: "Instructions", exact: true });
  // Its label and the top of its box show in the drawer as it opens, with no scrolling.
  const view = await instructions.evaluate((field) => {
    const body = field.closest(".workflow-drawer-body").getBoundingClientRect();
    const bottom = Math.min(body.bottom, innerHeight);
    const label = field.labels[0].getBoundingClientRect();
    const box = field.getBoundingClientRect();
    // The canvas, and the drawer with it, now ends above the window's bottom, so at 900px the box's top edge is what shows.
    return { label: label.top >= body.top && label.bottom <= bottom, box: box.top < bottom, scrolled: field.closest(".workflow-drawer-body").scrollTop };
  });
  assert.deepEqual(view, { label: true, box: true, scrolled: 0 }, "Instructions is in view without scrolling the drawer");
  const order = await inspector.evaluate((drawer) => [...drawer.querySelectorAll(".workflow-step-fields label, .workflow-step-fields legend")]
    .map((label) => label.textContent.replace(/\s*\(required\)$/u, "").trim()));
  assert.ok(order.indexOf("Instructions") < order.indexOf("Agent Profile"), `Instructions comes before Agent Profile: ${order.join(", ")}`);

  const io = inspector.getByRole("button", { name: "Inputs and outputs", exact: true });
  const assets = inspector.getByRole("button", { name: "Skills, Templates and assets", exact: true });
  const inputs = inspector.getByRole("group", { name: "Inputs", exact: true });
  const produces = inspector.getByRole("combobox", { name: "Produces", exact: true });
  assert.equal(await inputs.count(), 0, "Inputs is folded away");
  assert.equal(await inspector.getByRole("group", { name: "Assets", exact: true }).count(), 0, "Assets is folded away");
  // Each fold says what is set, so nothing is hidden silently.
  await io.getByText("plan → patch", { exact: true }).waitFor();
  await assets.getByText("1 asset", { exact: true }).waitFor();
  assert.equal(await io.getAttribute("aria-expanded"), "false");
  await io.click();
  await inputs.waitFor();
  await io.click();
  await inputs.waitFor({ state: "detached" });

  await (await showFindings(page)).getByRole("button", { name: /Build.*agent\.produces/u }).click();
  await inputs.waitFor();
  assert.equal(await io.getAttribute("aria-expanded"), "true");
  await page.waitForFunction((element) => element === document.activeElement, await produces.elementHandle());

  // The finding is spent: closing the fold, opening another step and coming back with Edit details lands on Label, folds closed.
  await io.click();
  await inputs.waitFor({ state: "detached" });
  await inspectStep(page, canvas, "Plan (Agent step)", "Plan");
  const again = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await page.waitForFunction((element) => element === document.activeElement,
    await again.getByRole("textbox", { name: "Label", exact: true }).elementHandle());
  assert.equal(await io.getAttribute("aria-expanded"), "false", "the closed fold stays closed");
  assert.equal(await inputs.count(), 0);
  assert.equal(await again.locator(".workflow-drawer-body").evaluate((body) => body.scrollTop), 0, "the drawer isn't scrolled");
});

/** Approved Skills and Templates the step drawer offers, plus a Skill that has only a draft, which it doesn't. */
const workspaceItems = {
  skill: [
    { id: "create-pr", name: "Create a pull request", approvedVersion: 1 },
    { id: "draft-only", name: "Draft only", approvedVersion: null },
  ],
  template: [{ id: "pr-description", name: "Pull request description", approvedVersion: 1 }],
};
const workspaceCatalog = async (req, res, url) => {
  const kind = url.searchParams.get("kind");
  if (url.pathname === "/api/items" && (kind === "skill" || kind === "template")) {
    reply(res, 200, { items: workspaceItems[kind].map(({ id, approvedVersion }) =>
      ({ key: `${kind}:${id}`, kind, id, draftVersion: 1, approvedVersion, etag: "e", summary: null })), next: null });
    return true;
  }
  const [, itemKind, encoded] = /^\/api\/items\/(skill|template)%3A(.+)$/u.exec(url.pathname) ?? [];
  const entry = itemKind && workspaceItems[itemKind].find(({ id }) => id === decodeURIComponent(encoded));
  if (!entry) return false;
  const version = { version: 1, digest: "d", author: "member@example.test", createdAt: "2026-12-12T09:00:00.000Z",
    item: { kind: itemKind, id: entry.id, name: entry.name, description: "What it is for.", body: "# Body" } };
  reply(res, 200, { key: `${itemKind}:${entry.id}`, kind: itemKind, id: entry.id, draft: { ...version, etag: "e" },
    approved: entry.approvedVersion ? version : null, review: null, versions: [] });
  return true;
};

/** Plan, approve it, build the patch, approve the patch, then open the pull request with `last` as its step. */
const pullRequestFlow = (id, last) => ({
  kind: "workflow", id, name: "Ship it",
  steps: [
    { id: "plan", label: "Plan", type: "agent", agent: { provider: "claude-code", output: "plan", produces: "plan" } },
    { id: "approve", label: "Approve", type: "gate", inputs: ["plan"] },
    { id: "build", label: "Build", type: "agent", inputs: ["plan"], agent: { provider: "claude-code", output: "patch", produces: "patch" } },
    { id: "accept", label: "Accept patch", type: "gate", inputs: ["patch"] },
    { id: "open-pr", label: "Open pull request", type: "agent", ...last },
  ],
  edges: [{ from: "plan", to: "approve" }, { from: "approve", to: "build", when: "approved" }, { from: "build", to: "accept" },
    { from: "accept", to: "open-pr", when: "approved" }],
});

test("a step can use a skill and a template", async (t) => {
  // Written elsewhere: a Skill that isn't approved, so the drawer keeps it listed and flags it.
  const { page, canvas, save } = await openDraft(t, pullRequestFlow("ship-it", {
    inputs: ["patch"], agent: { provider: "claude-code", produces: "pull-request", skills: ["retired"] },
  }), { route: workspaceCatalog });
  const panel = page.getByRole("region", { name: "Validation" });
  await panel.getByText("1 error", { exact: true }).waitFor();
  await showFindings(page);
  await panel.getByText('Step "open-pr" uses Skill "retired", which is not an approved Skill in the catalog.').waitFor();
  await page.keyboard.press("Escape");
  await panel.getByRole("list", { name: "Findings" }).waitFor({ state: "detached" });
  const step = canvas.getByRole("group", { name: "Open pull request (Agent step)" });
  await step.getByRole("img", { name: "1 error" }).waitFor();
  await step.getByText("1 skill", { exact: true }).waitFor();

  const inspector = await inspectStep(page, canvas, "Open pull request (Agent step)", "Open pull request");
  await unfold(inspector, "Skills, Templates and assets");
  const skills = inspector.getByRole("group", { name: "Skills", exact: true });
  await skills.getByText("Teaches the agent how to do the work.", { exact: false }).waitFor();
  const listed = (group) => group.getByRole("checkbox").evaluateAll((boxes) => boxes.map((box) => [box.labels[0].innerText.replace(/\s+/gu, " "), box.checked]));
  await skills.getByRole("checkbox", { name: /create-pr/u }).waitFor();
  // Only approved Skills are offered; the draft-only one isn't.
  assert.deepEqual(await listed(skills), [["Create a pull request create-pr", false], ["retired Not approved", true]]);
  await skills.getByRole("checkbox", { name: /retired/u }).uncheck();
  await skills.getByRole("checkbox", { name: /create-pr/u }).check();
  const templates = inspector.getByRole("group", { name: "Templates", exact: true });
  await templates.getByText("The format of what the agent writes.", { exact: false }).waitFor();
  assert.deepEqual(await listed(templates), [["Pull request description pr-description", false]]);
  await templates.getByRole("checkbox", { name: /pr-description/u }).check();

  await panel.getByText("No problems found.").waitFor();
  await step.getByText("1 skill · 1 template", { exact: true }).waitFor();
  const saved = await save();
  assert.deepEqual(saved.steps[4].agent, { provider: "claude-code", produces: "pull-request", skills: ["create-pr"], templates: ["pr-description"] });
});

test("a list of Skills that never ends is treated as unknown, not as a partial list", async (t) => {
  // Every page names another, so the drawer stops after its page limit without trusting what it read.
  const endless = async (req, res, url) => {
    if (url.pathname !== "/api/items" || url.searchParams.get("kind") !== "skill") return workspaceCatalog(req, res, url);
    const n = Number(url.searchParams.get("after") ?? 0) + 1;
    reply(res, 200, { items: [{ key: `skill:page-${n}`, kind: "skill", id: `page-${n}`, draftVersion: 1, approvedVersion: 1, etag: "e", summary: null }],
      next: String(n) });
    return true;
  };
  const { page, canvas } = await openDraft(t, pullRequestFlow("ship-endless", {
    inputs: ["patch"], agent: { provider: "claude-code", produces: "pull-request", skills: ["retired"] },
  }), { route: endless });
  const inspector = await inspectStep(page, canvas, "Open pull request (Agent step)", "Open pull request");
  await unfold(inspector, "Skills, Templates and assets");
  const skills = inspector.getByRole("group", { name: "Skills", exact: true });
  await skills.getByText("Approved Skills couldn’t load, so only the current choices are listed.", { exact: false }).waitFor();
  assert.deepEqual(await skills.getByRole("checkbox").evaluateAll((boxes) => boxes.map((box) => box.labels[0].innerText.trim())), ["retired"]);
  // With the list unknown, the stored Skill isn't reported as missing.
  await page.getByRole("region", { name: "Validation" }).getByText("No problems found.").waitFor();
});

test("a pull request step without a patch input shows its lint error", async (t) => {
  const { page, canvas, save } = await openDraft(t, pullRequestFlow("ship-later", { agent: { provider: "claude-code" } }));
  const panel = page.getByRole("region", { name: "Validation" });
  await panel.getByText("No problems found.").waitFor();
  const inspector = await inspectStep(page, canvas, "Open pull request (Agent step)", "Open pull request");
  await unfold(inspector, "Inputs and outputs");
  await chooseOption(inspector.getByRole("combobox", { name: "Produces", exact: true }), "Pull request");
  await inspector.getByText("Pushes a branch and opens a pull request.", { exact: false }).waitFor();
  await panel.getByText("1 error", { exact: true }).waitFor();
  await showFindings(page);
  await panel.getByText('Step "open-pr" opens a pull request, so it needs the accepted patch in its inputs.').waitFor();
  await panel.getByRole("button", { name: "Hide findings", exact: true }).click();
  const step = canvas.getByRole("group", { name: "Open pull request (Agent step)" });
  await step.getByRole("img", { name: "1 error" }).waitFor();
  await step.getByText("Pull request", { exact: true }).waitFor();
  await inspector.getByRole("group", { name: "Inputs", exact: true }).getByRole("checkbox", { name: "patch (from Build)", exact: true }).check();
  await panel.getByText("No problems found.").waitFor();
  const saved = await save();
  assert.deepEqual({ inputs: saved.steps[4].inputs, produces: saved.steps[4].agent.produces }, { inputs: ["patch"], produces: "pull-request" });
});

test("the workflow actions are a tool dock: one tab stop, arrow keys along it, and shortcuts in its tooltips", async (t) => {
  const { page } = await openEditor(t);
  const dock = page.getByRole("toolbar", { name: "Workflow actions" });
  const focused = page.locator(":focus");
  const stops = () => dock.evaluate((element) =>
    [...element.querySelectorAll("[data-dock-item]")].filter((item) => item.tabIndex === 0).map((item) => item.dataset.dockTip));
  // Undo and Redo wait for something to undo, and Add step is the palette's on a wide screen, so Workflow details leads.
  assert.deepEqual(await stops(), ["Workflow details"]);
  await dock.getByRole("button", { name: "Workflow details" }).focus();
  await page.keyboard.press("ArrowRight");
  await dock.getByRole("button", { name: "More actions" }).and(focused).waitFor();
  await page.keyboard.press("ArrowRight");
  await dock.getByRole("button", { name: "Full screen" }).and(focused).waitFor();
  await page.keyboard.press("ArrowRight");
  await dock.getByRole("button", { name: "Re-validate" }).and(focused).waitFor();
  await page.keyboard.press("ArrowRight");
  const commands = dock.getByRole("button", { name: "Commands" });
  await commands.and(focused).waitFor();
  assert.deepEqual(await stops(), ["Command palette"], "the focused action becomes the one tab stop");
  // Keyboard focus shows the action's tooltip, with its shortcut as keycaps; Escape hides it.
  const tip = dock.locator(".tool-dock-tip");
  await tip.getByText("Command palette").waitFor();
  const mod = await page.evaluate(() => /Mac|iPhone|iPad/u.test(navigator.platform) ? "⌘" : "Ctrl");
  assert.deepEqual(await tip.locator("kbd").allTextContents(), [mod, "K"]);
  assert.equal(await commands.getAttribute("aria-keyshortcuts"), "Meta+K Control+K");
  await page.keyboard.press("Escape");
  await tip.waitFor({ state: "detached" });
  await page.keyboard.press("End");
  await dock.getByRole("button", { name: "Save draft" }).and(focused).waitFor();
  await page.keyboard.press("Home");
  await dock.getByRole("button", { name: "Workflow details" }).and(focused).waitFor();
  await page.keyboard.press("ArrowLeft");
  await dock.getByRole("button", { name: "Save draft" }).and(focused).waitFor();

  // Every action still runs from the dock and from its shortcut.
  await commands.focus();
  await page.keyboard.press("Enter");
  const palette = page.getByRole("dialog", { name: "Commands" });
  await palette.waitFor();
  await page.keyboard.press("Escape");
  await palette.waitFor({ state: "detached" });
  await page.keyboard.press("ControlOrMeta+k");
  await palette.waitFor();
  await page.keyboard.press("Escape");
  await palette.waitFor({ state: "detached" });

  // The plate slides to the action under the pointer, whose tooltip then names it.
  const details = dock.getByRole("button", { name: "Workflow details" });
  await details.hover();
  await tip.getByText("Workflow details").waitFor();
  await page.waitForFunction(([plate, target]) => {
    const a = plate.getBoundingClientRect();
    const b = target.getBoundingClientRect();
    return getComputedStyle(plate).opacity === "1" && Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1;
  }, [await dock.locator(".tool-dock-plate").elementHandle(), await details.elementHandle()]);
});

test("the validation alert lists failed checks, folds them away and re-validates the draft", async (t) => {
  // Someone approves the Skill while the editor is open: Re-validate reloads the approved Skills and checks again.
  let approved = false;
  const route = async (req, res, url) => {
    if (url.pathname !== "/api/items" || url.searchParams.get("kind") !== "skill") return workspaceCatalog(req, res, url);
    reply(res, 200, { items: [{ key: "skill:create-pr", kind: "skill", id: "create-pr", draftVersion: 1,
      approvedVersion: approved ? 1 : null, etag: "e", summary: null }], next: null });
    return true;
  };
  const { page } = await openDraft(t, pullRequestFlow("ship-soon", {
    inputs: ["patch"], agent: { provider: "claude-code", produces: "pull-request", skills: ["create-pr"] },
  }), { route });
  const panel = page.getByRole("region", { name: "Validation" });
  const save = page.getByRole("button", { name: "Save draft" });
  await panel.getByText("1 error", { exact: true }).waitFor();
  await panel.getByText("Saving is blocked.", { exact: true }).waitFor();
  const finding = panel.getByRole("button", { name: /Open pull request.*uses Skill "create-pr", which is not an approved Skill/u });
  const show = panel.getByRole("button", { name: "Show findings", exact: true });
  // The findings wait behind the count until asked for, so they never cover the canvas unasked.
  assert.equal(await show.getAttribute("aria-expanded"), "false");
  assert.equal(await finding.count(), 0);
  assert.equal(await save.isDisabled(), true);
  assert.equal(await save.getAttribute("aria-describedby") !== null, true);
  await panel.getByText("Fix the errors to save.").waitFor({ state: "attached" });

  await show.click();
  await finding.waitFor();
  await panel.getByRole("button", { name: "Hide findings", exact: true }).click();
  await finding.waitFor({ state: "detached" });
  // Escape, or a press outside, closes the list too.
  await show.click();
  await finding.waitFor();
  await page.keyboard.press("Escape");
  await finding.waitFor({ state: "detached" });
  await page.waitForFunction((element) => element === document.activeElement, await show.elementHandle());
  await show.click();
  await finding.click();
  await finding.waitFor({ state: "detached" });
  await page.getByRole("region", { name: "Step details" }).getByRole("heading", { name: "Open pull request" }).waitFor();

  approved = true;
  await panel.getByRole("button", { name: "Re-validate", exact: true }).click();
  await panel.getByText("Checking the draft again…", { exact: true }).waitFor();
  await panel.getByText("No problems found.", { exact: true }).waitFor();
  await finding.waitFor({ state: "detached" });
  assert.equal(await panel.getByRole("button", { name: "Show findings" }).count() + await panel.getByRole("button", { name: "Hide findings" }).count(), 0,
    "with nothing found there is nothing to fold");
  assert.equal(await save.isDisabled(), false);
});

test("the save status moves from Editing to Saving to Saved on a save", async (t) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const { page, canvas } = await openEditor(t, {
    async route(req, res, url) {
      if (url.pathname !== "/api/items/workflow%3Arelease-train/draft" || req.method !== "PUT") return false;
      const item = await body(req);
      await held;
      reply(res, 200, { key: "workflow:release-train", warnings: [], draft: {
        version: 2, digest: "d2", author: "member@example.test", createdAt: "2026-12-13T09:00:00.000Z", etag: "e2", item,
      } });
      return true;
    },
  });
  const status = page.getByRole("toolbar", { name: "Workflow actions" }).getByRole("status");
  assert.equal(await status.count(), 0, "nothing to report before an edit");
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await inspector.getByRole("textbox", { name: "Label", exact: true }).fill("Build it");
  await status.getByText("Editing", { exact: true }).waitFor();
  await page.keyboard.press("ControlOrMeta+s");
  try {
    await status.getByText("Saving", { exact: true }).waitFor();
    await toasts(page).getByText("Saving draft", { exact: true }).waitFor();
  } finally {
    release();
  }
  await status.getByText("Saved", { exact: true }).waitFor();
  await toasts(page).getByText("Draft v2 saved", { exact: true }).waitFor();
  await status.getByText("Saved just now", { exact: true }).waitFor({ timeout: 4000 });
  await inspector.getByRole("textbox", { name: "Label", exact: true }).fill("Build it again");
  await status.getByText("Editing", { exact: true }).waitFor();
  await status.getByText("Unsaved changes", { exact: true }).waitFor();
});

test("the details drawer is full width on a 390px screen, with no horizontal scroll", async (t) => {
  const { page, canvas } = await openEditor(t, { viewport: { width: 390, height: 844 } });
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await settled(inspector);
  const box = await inspector.boundingBox();
  const frame = await canvas.boundingBox();
  assert.ok(Math.abs(box.x - frame.x) <= 1 && Math.abs(box.width - frame.width) <= 1, `the drawer is full width: ${JSON.stringify(box)}`);
  assert.equal(await inspector.getByRole("separator", { name: "Resize details" }).isVisible(), false, "a full-width drawer doesn't resize");
  await inspector.getByRole("combobox", { name: "Effort", exact: true }).scrollIntoViewIfNeeded();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await inspector.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
});

test("a validation row selects the broken edge", async (t) => {
  const { page, canvas } = await openEditor(t, {
    key: loopKey,
    async route(req, res, url) {
      if (url.pathname !== "/api/items/workflow%3Afix-loop") return false;
      loopDetail(res);
      return true;
    },
  });
  const panel = page.getByRole("region", { name: "Validation" });
  await panel.getByText("2 errors", { exact: true }).waitFor();
  const save = page.getByRole("button", { name: "Save draft" });
  assert.equal(await save.isDisabled(), true);
  await panel.getByText("Fix the errors to save.").waitFor({ state: "attached" });

  await showFindings(page);
  await panel.getByRole("button", { name: /Back edge review → build needs both/ }).click();
  const loop = canvas.getByRole("group", { name: "Connection from Review to Build" });
  await page.waitForFunction((element) => element === document.activeElement, await loop.elementHandle());
  const inspector = page.getByRole("region", { name: "Connection details" });
  await inspector.getByRole("heading", { name: "Connection", exact: true }).waitFor();

  await chooseOption(inspector.getByRole("combobox", { name: "Condition", exact: true }), "Changes requested");
  await chooseOption(inspector.getByRole("combobox", { name: "Max rounds", exact: true }), "2");
  await panel.getByText("No problems found.").waitFor();
  assert.equal(await save.isDisabled(), false);
});

test("instructions over 2000 characters block saving and mark the step", async (t) => {
  const { page, canvas } = await openEditor(t);
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await inspector.getByRole("textbox", { name: "Instructions", exact: true }).fill("x".repeat(2001));
  const panel = page.getByRole("region", { name: "Validation" });
  await panel.getByText("1 error", { exact: true }).waitFor();
  await showFindings(page);
  await panel.getByRole("button", { name: /Build.*agent\.instructions.*Use 2000 characters or fewer/ }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Save draft" }).isDisabled(), true);
  await canvas.getByRole("group", { name: "Build (Agent step)" }).getByRole("img", { name: "1 error" }).waitFor();
});

test("a stale workflow save keeps the canvas", async (t) => {
  let reads = 0;
  const { page, canvas } = await openEditor(t, {
    async route(req, res, url) {
      if (url.pathname === "/api/items/workflow%3Arelease-train" && req.method === "GET") reads++;
      if (url.pathname !== "/api/items/workflow%3Arelease-train/draft" || req.method !== "PUT") return false;
      reply(res, 412, { error: "draft_changed" });
      return true;
    },
  });
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await inspector.getByRole("textbox", { name: "Label", exact: true }).fill("Build it");
  await page.getByRole("button", { name: "Save draft" }).click();
  const notice = page.getByRole("alert").filter({ hasText: "This draft changed since you opened it. Your edits are still here." });
  await notice.waitFor();
  await canvas.getByRole("group", { name: "Build it (Agent step)" }).waitFor();
  await page.getByText("Unsaved changes").waitFor();

  await notice.getByRole("button", { name: "Discard edits and load latest draft" }).click();
  await canvas.getByRole("group", { name: "Build (Agent step)" }).waitFor();
  await notice.waitFor({ state: "detached" });
  assert.equal(reads, 2);
  await page.getByText("Unsaved changes").waitFor({ state: "detached" });
});

const downloadFrom = async (dialog, { task, paths }) => {
  await dialog.getByRole("textbox", { name: "Task", exact: true }).fill(task);
  await dialog.getByRole("textbox", { name: "Target paths", exact: true }).fill(paths);
  const [download] = await Promise.all([
    dialog.page().waitForEvent("download"),
    dialog.getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  assert.equal(download.suggestedFilename(), "muster-workflow.json");
  const { readFile } = await import("node:fs/promises");
  return JSON.parse(await readFile(await download.path(), "utf8"));
};

test("download writes format 2 with the saved version", async (t) => {
  const { page, canvas } = await openEditor(t, {
    async route(req, res, url) {
      if (url.pathname !== "/api/items/workflow%3Arelease-train/draft" || req.method !== "PUT") return false;
      const item = await body(req);
      reply(res, 200, { key: "workflow:release-train", warnings: [], draft: {
        version: 2, digest: "d2", author: "member@example.test", createdAt: "2026-12-13T09:00:00.000Z", etag: "e2", item,
      } });
      return true;
    },
  });
  const inspector = await inspectStep(page, canvas, "Ship (Agent step)", "Ship");
  await inspector.getByRole("textbox", { name: "Label", exact: true }).fill("Ship it");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Draft v2 saved.", { exact: true }).waitFor();

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Download configuration" }).click();
  const dialog = page.getByRole("dialog", { name: "Download configuration" });
  await dialog.getByRole("radio", { name: "Approved v1" }).waitFor();
  await dialog.getByRole("radio", { name: "Draft v2, not approved" }).check();
  assert.equal(await dialog.getByRole("textbox", { name: "Assignment Role", exact: true }).inputValue(), "coder");
  const config = await downloadFrom(dialog, { task: "Ship the release", paths: "src/app.ts\nsrc/lib.ts\n" });
  assert.equal(config.format, 2);
  assert.deepEqual(config.workflow, { key: "workflow:release-train", version: 2, digest: "d2" });
  assert.equal(config.steps.length, 3);
  assert.equal(config.steps[1].label, "Ship it");
  assert.deepEqual(config.assignment, { role: "coder", task: "Ship the release", paths: ["src/app.ts", "src/lib.ts"] });
  assert.equal(config.layout, undefined);
  await dialog.getByText("Configuration downloaded.", { exact: false }).waitFor();
});

test("a workflow downloads from its row menu", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi() }), { initialHash: "#/workflows" });
  await rowFor(page, "Release train").getByText("Approved v1").waitFor();
  await page.getByRole("button", { name: "Actions for Release train" }).click();
  await page.getByRole("menuitem", { name: "Download configuration" }).click();
  const dialog = page.getByRole("dialog", { name: "Download configuration" });
  await dialog.getByText("Approved v1", { exact: true }).waitFor();
  await dialog.getByText("std workflow prepare --config muster-workflow.json", { exact: false }).waitFor();
  await dialog.getByText("not yet release-verified", { exact: false }).waitFor();
  const config = await downloadFrom(dialog, { task: "Cut a release", paths: "CHANGELOG.md" });
  assert.deepEqual(config.workflow, { key: "workflow:release-train", version: 1, digest: "d" });
  assert.equal(config.steps.length, 3);
  assert.equal(config.assignment.role, "coder");
});

const browserDraftKey = "muster.workflow-draft.v1:member@example.test";
/** Serves workflow items, and stores a first save (If-Match: *) as a new draft the editor can then open. */
const creatingApi = (items, saves) => {
  const api = workflowApi(items);
  return async (req, res, url) => {
    const [, encoded] = /^\/api\/items\/([^/]+)\/draft$/u.exec(url.pathname) ?? [];
    if (req.method !== "PUT" || !encoded) return api(req, res, url);
    const key = decodeURIComponent(encoded);
    const item = await body(req);
    saves.push({ key, ifMatch: req.headers["if-match"], item });
    if (items[key]) {
      reply(res, 412, { error: "draft_changed" });
      return true;
    }
    items[key] = { summary: { draftVersion: 1, approvedVersion: null }, item, createdAt: "2026-12-13T09:00:00.000Z" };
    reply(res, 200, { key, warnings: [], draft: {
      version: 1, digest: "d1", author: "member@example.test", createdAt: "2026-12-13T09:00:00.000Z", etag: "e1", item,
    } });
    return true;
  };
};

test("an example opens in the editor under the name you give it, with an ID you can edit", async (t) => {
  const saves = [];
  const page = await openConsole(t, identityFixture({ route: creatingApi({}, saves) }), { initialHash: "#/workflows/new", viewport: wide });
  await page.getByRole("heading", { name: "New workflow", exact: true }).waitFor();
  const examples = page.getByRole("list", { name: "Examples" });
  assert.deepEqual(await examples.getByRole("button").evaluateAll((buttons) => buttons.map((button) => button.querySelector("strong")?.textContent)),
    ["Blank", "Plan, implement, review", "Parallel compare", "Research, build, review"]);
  await examples.getByRole("button", { name: "Parallel compare" }).click();

  const name = page.getByRole("textbox", { name: "Name", exact: true });
  const id = page.getByRole("textbox", { name: "ID", exact: true });
  await page.waitForFunction((element) => element === document.activeElement, await name.elementHandle());
  assert.equal(await name.inputValue(), "Parallel compare");
  await page.getByText("workflow:parallel-compare", { exact: true }).waitFor();
  assert.equal(await id.count(), 0, "the ID field stays out of the way");
  await name.fill("Side by side, v2");
  await page.getByText("workflow:side-by-side-v2", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Edit ID" }).click();
  await page.waitForFunction((element) => element === document.activeElement, await id.elementHandle());
  assert.equal(await id.inputValue(), "side-by-side-v2", "the ID follows the name until you edit it");
  await id.fill("team/");
  await page.getByRole("button", { name: "Open in editor" }).click();
  await page.getByText("Use a path such as team/release-train", { exact: false }).waitFor();
  await id.fill("team/side-by-side");
  await name.fill("Side by side");
  assert.equal(await id.inputValue(), "team/side-by-side", "an edited ID stays put");
  await page.getByRole("button", { name: "Open in editor" }).click();

  await page.getByRole("heading", { name: "Side by side", exact: true }).waitFor();
  await page.getByText("Not saved", { exact: true }).waitFor();
  await page.getByText("workflow:team/side-by-side", { exact: true }).waitFor();
  const canvas = page.getByRole("region", { name: "Workflow canvas" });
  await canvas.getByRole("group", { name: "Compare (Agent step)" }).waitFor();
  await page.getByRole("region", { name: "Validation" }).getByText("No problems found.").waitFor();

  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForFunction(() => location.hash === "#/workflows/items/workflow%3Ateam%2Fside-by-side");
  await page.getByText("Draft v1", { exact: true }).waitFor();
  assert.equal(saves.length, 1);
  assert.equal(saves[0].ifMatch, "*");
  assert.equal(saves[0].item.id, "team/side-by-side");
  assert.equal(saves[0].item.name, "Side by side");
  assert.deepEqual(saves[0].item.steps.map((step) => step.id), ["plan", "approve-plan", "implement-claude", "implement-codex", "compare", "checks", "review"]);
});

test("a hovered example keeps a quiet background and readable text", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi({}) }), { initialHash: "#/workflows/new", viewport: wide });
  const blank = page.getByRole("button", { name: "Blank" });
  await blank.hover();
  await page.waitForTimeout(250);
  const colors = await blank.evaluate((button) => {
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--accent-hover)";
    document.body.append(probe);
    const accent = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { background: getComputedStyle(button).backgroundColor, accent, text: getComputedStyle(button).color };
  });
  assert.notEqual(colors.background, colors.accent);
  await blank.dispatchEvent("pointerdown");
  const pressed = await blank.evaluate((button) => getComputedStyle(button).backgroundColor);
  assert.notEqual(pressed, colors.accent);
});

test("the example picker fits a 320px screen", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi({}) }), { initialHash: "#/workflows/new", viewport: { width: 320, height: 640 } });
  await page.getByRole("button", { name: "Research, build, review" }).click();
  await page.getByRole("button", { name: "Edit ID" }).click();
  await page.getByRole("textbox", { name: "ID", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole("button", { name: "Change example" }).click();
  await page.waitForFunction(() => document.activeElement?.textContent?.includes("Research, build, review"));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("new workflows start from an example", async (t) => {
  const saves = [];
  const page = await openConsole(t, identityFixture({ route: creatingApi({}, saves) }), { initialHash: "#/workflows", viewport: wide });
  const empty = page.locator(".empty-state");
  await empty.getByText("No workflows yet.", { exact: true }).waitFor();
  await empty.getByText("Start from an example, such as plan, implement and review.", { exact: true }).waitFor();
  assert.equal(await empty.locator(".catalog-icon").count(), 0, "no icon tile");
  assert.equal(await empty.getByRole("link").count(), 1);
  // The heading's New workflow steps aside, so the page offers the one in the empty state and nothing else.
  assert.equal(await page.locator(".page-heading").getByRole("link").count(), 0);
  await page.getByRole("link", { name: "New workflow", exact: true }).click();
  await page.waitForFunction(() => location.hash === "#/workflows/new");
  await page.getByRole("heading", { name: "Choose an example", exact: true }).waitFor();
  // "Template" now names the reviewed item kind only, so the starting workflows are examples.
  assert.equal(await page.getByText(/template/iu).count(), 0);
  await page.getByRole("list", { name: "Examples" }).getByRole("button", { name: "Plan, implement, review" }).click();
  await page.getByText("Example: Plan, implement, review").waitFor();
  await page.getByRole("button", { name: "Change example" }).waitFor();
  await page.getByRole("button", { name: "Open in editor" }).click();
  const canvas = page.getByRole("region", { name: "Workflow canvas" });
  await canvas.getByRole("group", { name: "Review (Agent step)" }).waitFor();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForFunction(() => location.hash === "#/workflows/items/workflow%3Aplan-implement-review");
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0].item.steps.map((step) => step.id), ["plan", "approve-plan", "implement", "checks", "review"]);
});

test("the old browser configuration imports once", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi() }), { initialHash: "#/dashboard", viewport: wide });
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({
    name: "Portable code review", role: "reviewer", task: "Fix the login bug", paths: "src/login.ts",
    clients: { plan: "claude-code", implement: "codex", review: "copilot-cli" },
  })), browserDraftKey);
  await page.evaluate(() => { location.hash = "#/workflows"; });
  const notice = page.getByRole("region", { name: "Import your browser configuration as a workflow" });
  await notice.getByText("Portable code review", { exact: false }).waitFor();
  await notice.getByRole("link", { name: "Import" }).click();

  await page.waitForFunction(() => location.hash.startsWith("#/workflows/new"));
  const name = page.getByRole("textbox", { name: "Name", exact: true });
  await name.waitFor();
  assert.equal(await name.inputValue(), "Portable code review");
  await page.getByText("workflow:portable-code-review", { exact: true }).waitFor();
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), browserDraftKey), null);
  await page.getByRole("button", { name: "Open in editor" }).click();

  const canvas = page.getByRole("region", { name: "Workflow canvas" });
  for (const [group, label, provider] of [["Plan (Agent step)", "Plan", "Claude Code"], ["Implement (Agent step)", "Implement", "OpenAI Codex"],
    ["Review (Agent step)", "Review", "GitHub Copilot CLI"]]) {
    const inspector = await inspectStep(page, canvas, group, label);
    assert.equal(await inspector.getByRole("combobox", { name: "Provider", exact: true }).innerText(), provider);
  }
  await page.getByRole("link", { name: "Back to workflows" }).click();
  await rowFor(page, "Release train").getByText("Approved v1").waitFor();
  assert.equal(await notice.count(), 0);

  // Dismissing removes the configuration without importing it.
  await page.evaluate((key) => localStorage.setItem(key, "{}"), browserDraftKey);
  await page.reload();
  await notice.getByRole("button", { name: "Dismiss" }).click();
  await notice.waitFor({ state: "detached" });
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), browserDraftKey), null);
  assert.equal(await page.evaluate(() => location.hash), "#/workflows");
});

const duplicateFromList = async (page) => {
  await rowFor(page, "Release train").getByText("Approved v1").waitFor();
  await page.getByRole("button", { name: "Actions for Release train", exact: true }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await page.getByRole("heading", { name: "Name your workflow", exact: true }).waitFor();
  await page.getByText("Copy of Release train", { exact: false }).waitFor();
  return { name: page.getByRole("textbox", { name: "Name", exact: true }), savedAs: (id) => page.getByText(`workflow:${id}`, { exact: true }) };
};

test("duplicate opens a copy as a new draft", async (t) => {
  const items = structuredClone(workflowItems);
  const saves = [];
  const page = await openConsole(t, identityFixture({ route: creatingApi(items, saves) }), { initialHash: "#/workflows", viewport: wide });
  const { name, savedAs } = await duplicateFromList(page);
  assert.equal(await name.inputValue(), "Release train (copy)");
  await savedAs("release-train-copy").waitFor();
  assert.equal(saves.length, 0, "nothing is saved before the editor opens");
  await name.fill("Release train hotfix");
  await savedAs("release-train-hotfix").waitFor();
  await page.getByRole("button", { name: "Open in editor" }).click();

  await page.getByRole("heading", { name: "Release train hotfix", exact: true }).waitFor();
  await page.getByText("Not saved", { exact: true }).waitFor();
  await page.getByText("workflow:release-train-hotfix", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForFunction(() => location.hash === "#/workflows/items/workflow%3Arelease-train-hotfix");
  await page.getByText("Draft v1", { exact: true }).waitFor();
  assert.equal(saves.length, 1);
  assert.equal(saves[0].ifMatch, "*");
  assert.equal(saves[0].item.id, "release-train-hotfix");
  assert.equal(saves[0].item.name, "Release train hotfix");
  assert.deepEqual(saves[0].item.assignment_defaults, { role: "coder" });
  assert.deepEqual(saves[0].item.steps, workflowItems["workflow:release-train"].item.steps);
  assert.deepEqual(saves[0].item.edges, workflowItems["workflow:release-train"].item.edges);
});

test("a second duplicate starts on a free ID", async (t) => {
  const items = structuredClone(workflowItems);
  const saves = [];
  const page = await openConsole(t, identityFixture({ route: creatingApi(items, saves) }), { initialHash: "#/workflows", viewport: wide });
  const first = await duplicateFromList(page);
  await first.savedAs("release-train-copy").waitFor();
  await page.getByRole("button", { name: "Open in editor" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForFunction(() => location.hash === "#/workflows/items/workflow%3Arelease-train-copy");
  await page.getByText("Draft v1", { exact: true }).waitFor();

  await page.getByRole("link", { name: "Back to workflows" }).click();
  const second = await duplicateFromList(page);
  assert.equal(await second.name.inputValue(), "Release train (copy)");
  await second.savedAs("release-train-copy-2").waitFor();
  await page.getByRole("button", { name: "Open in editor" }).click();
  await page.getByText("workflow:release-train-copy-2", { exact: true }).waitFor();
  assert.equal(saves.length, 1, "opening the second copy saves nothing yet");
});

test("a name alone opens the editor with an ID derived from it", async (t) => {
  const saves = [];
  const page = await openConsole(t, identityFixture({ route: creatingApi({}, saves) }), { initialHash: "#/workflows/new", viewport: wide });
  await page.getByRole("button", { name: "Blank" }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Release checklist");
  await page.getByText("workflow:release-checklist", { exact: true }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "ID", exact: true }).count(), 0);
  await page.getByRole("button", { name: "Open in editor" }).click();

  await page.getByRole("heading", { name: "Release checklist", exact: true }).waitFor();
  await page.getByText("workflow:release-checklist", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForFunction(() => location.hash === "#/workflows/items/workflow%3Arelease-checklist");
  assert.equal(saves.length, 1);
  assert.equal(saves[0].item.id, "release-checklist");
  assert.equal(saves[0].item.name, "Release checklist");
});

test("a taken derived ID quietly becomes a free variant", async (t) => {
  const existing = (id) => ({ summary: { draftVersion: 1, approvedVersion: null }, createdAt: "2026-12-12T09:00:00.000Z",
    item: { kind: "workflow", id, name: id, steps: [step("plan", "Plan", "claude-code")], edges: [] } });
  const items = { "workflow:plan-implement-review": existing("plan-implement-review"), "workflow:plan-implement-review-2": existing("plan-implement-review-2") };
  const page = await openConsole(t, identityFixture({ route: workflowApi(items) }), { initialHash: "#/workflows/new", viewport: wide });
  await page.getByRole("button", { name: "Plan, implement, review" }).click();
  await page.getByText("workflow:plan-implement-review-3", { exact: true }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "ID", exact: true }).count(), 0);
  assert.equal(await page.getByText("already exists", { exact: false }).count(), 0);
  await page.getByRole("button", { name: "Open in editor" }).click();
  await page.getByText("workflow:plan-implement-review-3", { exact: true }).waitFor();
  await page.getByRole("region", { name: "Workflow canvas" }).getByRole("group", { name: "Review (Agent step)" }).waitFor();


  // Opening straight away, before the quiet check is back, still lands on a free ID.
  const again = await openConsole(t, identityFixture({ route: workflowApi(items) }), { initialHash: "#/workflows/new", viewport: wide });
  await again.getByRole("button", { name: "Plan, implement, review" }).click();
  await again.getByRole("button", { name: "Open in editor" }).click();
  await again.getByText("workflow:plan-implement-review-3", { exact: true }).waitFor();
  await again.getByRole("region", { name: "Workflow canvas" }).waitFor();
});

test("a taken ID is caught before the editor opens, with a free one suggested", async (t) => {
  const existing = (id) => ({ summary: { draftVersion: 1, approvedVersion: null }, createdAt: "2026-12-12T09:00:00.000Z",
    item: { kind: "workflow", id, name: id, steps: [step("plan", "Plan", "claude-code")], edges: [] } });
  const items = { "workflow:plan-implement-review": existing("plan-implement-review"), "workflow:plan-implement-review-2": existing("plan-implement-review-2") };
  const page = await openConsole(t, identityFixture({ route: workflowApi(items) }), { initialHash: "#/workflows/new", viewport: wide });
  await page.getByRole("button", { name: "Plan, implement, review" }).click();
  await page.getByText("workflow:plan-implement-review-3", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Edit ID" }).click();
  const id = page.getByRole("textbox", { name: "ID", exact: true });
  assert.equal(await id.inputValue(), "plan-implement-review-3");
  await id.fill("plan-implement-review");
  await page.getByRole("button", { name: "Open in editor" }).click();
  await page.getByText("workflow:plan-implement-review already exists. Choose another ID, such as plan-implement-review-3.").waitFor();
  await page.waitForFunction((element) => element === document.activeElement, await id.elementHandle());
  assert.equal(await page.getByRole("region", { name: "Workflow canvas" }).count(), 0);

  await page.getByRole("button", { name: "Use plan-implement-review-3" }).click();
  assert.equal(await id.inputValue(), "plan-implement-review-3");
  await page.getByRole("button", { name: "Open in editor" }).click();
  await page.getByText("workflow:plan-implement-review-3", { exact: true }).waitFor();
  await page.getByRole("region", { name: "Workflow canvas" }).getByRole("group", { name: "Review (Agent step)" }).waitFor();
});

test("a first save onto an ID taken meanwhile goes back to the name step with the steps kept", async (t) => {
  const saves = [];
  const api = creatingApi({}, saves);
  let raced = false;
  const page = await openConsole(t, identityFixture({ async route(req, res, url) {
    // Someone else saves workflow:spike between the ID check and this workflow's first save.
    if (req.method === "PUT" && url.pathname === "/api/items/workflow%3Aspike/draft" && !raced) {
      raced = true;
      reply(res, 412, { error: "draft_changed" });
      return true;
    }
    return api(req, res, url);
  } }), { initialHash: "#/workflows/new", viewport: wide });
  await page.getByRole("button", { name: "Blank" }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Spike");
  await page.getByRole("button", { name: "Open in editor" }).click();
  const canvas = page.getByRole("region", { name: "Workflow canvas" });
  const inspector = await inspectStep(page, canvas, "Agent step (Agent step)", "Agent step");
  await inspector.getByRole("textbox", { name: "Label", exact: true }).fill("Explore");
  await page.getByRole("button", { name: "Save draft" }).click();

  const notice = page.getByRole("alert").filter({ hasText: "workflow:spike already exists" });
  await notice.getByRole("button", { name: "Change name and ID" }).click();
  await page.getByText("was saved by someone else before this workflow’s first save", { exact: false }).waitFor();
  const id = page.getByRole("textbox", { name: "ID", exact: true });
  assert.equal(await id.inputValue(), "spike");
  assert.equal(await page.getByRole("textbox", { name: "Name", exact: true }).inputValue(), "Spike");
  await id.fill("spike-2");
  await page.getByRole("button", { name: "Open in editor" }).click();
  await canvas.getByRole("group", { name: "Explore (Agent step)" }).waitFor();
  await page.getByText("Unsaved changes").waitFor();

  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForFunction(() => location.hash === "#/workflows/items/workflow%3Aspike-2");
  assert.equal(saves.length, 1);
  assert.equal(saves[0].item.id, "spike-2");
  assert.equal(saves[0].item.steps[0].label, "Explore");
});

const agentProfiles = (ids) => async (req, res, url) => {
  if (url.pathname !== "/api/items" || url.searchParams.get("kind") !== "agent") return false;
  reply(res, 200, { items: ids.map((id) => ({ key: `agent:${id}`, kind: "agent", id, etag: "e", summary: null })), next: null });
  return true;
};

test("the workflow's name, description and default Role edit in the details drawer", async (t) => {
  let saved;
  const profiles = agentProfiles(["coder", "reviewer"]);
  const { page } = await openEditor(t, {
    async route(req, res, url) {
      if (await profiles(req, res, url)) return true;
      if (url.pathname !== "/api/items/workflow%3Arelease-train/draft" || req.method !== "PUT") return false;
      saved = await body(req);
      reply(res, 200, { key: "workflow:release-train", warnings: [], draft: {
        version: 2, digest: "d2", author: "member@example.test", createdAt: "2026-12-13T09:00:00.000Z", etag: "e2", item: saved,
      } });
      return true;
    },
  });
  const inspector = page.getByRole("region", { name: "Workflow details" });
  assert.equal(await inspector.isVisible(), false, "the drawer starts closed, leaving the canvas its width");
  await page.getByRole("button", { name: "Workflow details" }).click();
  await inspector.getByRole("heading", { name: "Workflow details", exact: true }).waitFor();
  const name = inspector.getByRole("textbox", { name: "Name", exact: true });
  assert.equal(await name.inputValue(), "Release train");
  await inspector.getByText("release-train", { exact: true }).waitFor();
  await name.fill("");
  await inspector.getByText("Enter a name so this workflow reads clearly in the list.").waitFor();
  await name.pressSequentially("Release trian");
  await page.getByRole("heading", { name: "Release trian", exact: true }).waitFor();
  // Typing is one undo step, so one undo puts the whole name back.
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("heading", { name: "Release train", exact: true }).waitFor();
  await name.fill("Release train v2");
  await page.getByRole("heading", { name: "Release train v2", exact: true }).waitFor();
  await inspector.getByRole("textbox", { name: "Description", exact: true }).fill("Ships the weekly release.");
  const role = inspector.getByRole("combobox", { name: "Default Role", exact: true });
  await page.waitForFunction((element) => element.innerText === "coder", await role.elementHandle());
  assert.deepEqual(await optionNames(role), ["None", "coder", "reviewer"]);
  await chooseOption(role, "reviewer");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Draft v2 saved.", { exact: true }).waitFor();
  assert.equal(saved.id, "release-train");
  assert.equal(saved.name, "Release train v2");
  assert.equal(saved.description, "Ships the weekly release.");
  assert.deepEqual(saved.assignment_defaults, { role: "reviewer" });
});

test("workflow details open in the drawer on a narrow screen, and closing returns focus to their button", async (t) => {
  const { page } = await openEditor(t, { viewport: { width: 360, height: 760 } });
  const inspector = page.getByRole("region", { name: "Workflow details" });
  assert.equal(await inspector.isVisible(), false);
  const button = page.getByRole("button", { name: "Workflow details" });
  await button.click();
  const heading = inspector.getByRole("heading", { name: "Workflow details", exact: true });
  await page.waitForFunction((element) => element === document.activeElement, await heading.elementHandle());
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await inspector.getByRole("button", { name: "Close details" }).click();
  await inspector.waitFor({ state: "hidden" });
  await page.waitForFunction((element) => element === document.activeElement, await button.elementHandle());
});

test("example inputs read as upstream outputs, and a step ID input stays labelled", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi({}) }), { initialHash: "#/workflows/new", viewport: wide });
  await page.getByRole("button", { name: "Plan, implement, review" }).click();
  await page.getByRole("button", { name: "Open in editor" }).click();
  const canvas = page.getByRole("region", { name: "Workflow canvas" });
  await page.getByRole("region", { name: "Validation" }).getByText("No problems found.").waitFor();
  await canvas.getByRole("group", { name: "Review (Agent step)" }).waitFor();
  await page.getByRole("button", { name: "Fit view" }).click();
  for (const [group, label, input] of [["Approve plan (Human gate)", "Approve plan", "plan (from Plan)"],
    ["Implement (Agent step)", "Implement", "plan (from Plan)"], ["Run checks (Check)", "Run checks", "patch (from Implement)"],
    ["Review (Agent step)", "Review", "patch (from Implement)"]]) {
    const inspector = await inspectStep(page, canvas, group, label);
    await unfold(inspector, "Inputs and outputs");
    const inputs = inspector.getByRole("group", { name: "Inputs", exact: true });
    assert.equal(await inputs.getByRole("checkbox", { name: input, exact: true }).isChecked(), true, label);
  }

  const items = structuredClone(workflowItems);
  // A draft saved before steps took several inputs carries one `input`; the editor reads it as `inputs`.
  items["workflow:release-train"].item.steps[1].input = "build";
  const editor = await openEditor(t, { items });
  await editor.page.getByRole("region", { name: "Validation" }).getByText("No problems found.").waitFor();
  const inspector = await inspectStep(editor.page, editor.canvas, "Ship (Agent step)", "Ship");
  await unfold(inspector, "Inputs and outputs");
  const inputs = inspector.getByRole("group", { name: "Inputs", exact: true });
  assert.equal(await inputs.getByRole("checkbox", { name: "build (step ID of Build)", exact: true }).isChecked(), true);
});

test("rows past the first 50 load their details when their page opens", async (t) => {
  const items = Object.fromEntries(Array.from({ length: 52 }, (_, i) => {
    const id = `flow-${String(i + 1).padStart(2, "0")}`;
    return [`workflow:${id}`, { summary: { draftVersion: 1, approvedVersion: 1 }, createdAt: "2026-12-12T09:00:00.000Z",
      item: { kind: "workflow", id, name: `Flow ${String(i + 1).padStart(2, "0")}`, steps: [step("plan", "Plan", "claude-code")], edges: [] } }];
  }));
  const page = await openConsole(t, identityFixture({ route: workflowApi(items) }), { initialHash: "#/workflows", viewport: wide });
  await rowFor(page, "Flow 01").getByText("1 step", { exact: true }).waitFor();
  // Rows 51 and 52 are on the sixth page; opening it loads their details, so a row shows its name rather than its ID.
  await page.getByRole("navigation", { name: "Pagination", exact: true }).getByRole("link", { name: "Page 6", exact: true }).click();
  for (const name of ["Flow 51", "Flow 52"]) await rowFor(page, name).getByText("1 step", { exact: true }).waitFor();
  assert.equal(await page.getByText("Not loaded", { exact: true }).count(), 0);
  assert.equal(await page.getByText("Loading details", { exact: true }).count(), 0);
});

test("Backspace and undo keys leave the canvas alone while a dialog is open", async (t) => {
  const items = structuredClone(workflowItems);
  items["workflow:release-train"].summary = { draftVersion: 2, approvedVersion: 1 };
  const { page, canvas } = await openEditor(t, { items });
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await inspector.getByRole("textbox", { name: "Label", exact: true }).fill("Build it");
  const build = canvas.getByRole("group", { name: "Build it (Agent step)" });
  await build.waitFor();
  await page.getByRole("button", { name: "Submit for review" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "Submit for review" }).waitFor();
  await dialog.getByRole("button", { name: "Close", exact: true }).focus();
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Delete");
  await page.keyboard.press("ControlOrMeta+z");
  await page.waitForTimeout(200);
  // The modal dialog hides the page from the accessibility tree, so the step is found by its node instead.
  const node = page.locator('.react-flow__node[data-id="build"]');
  assert.equal(await node.count(), 1, "the selected step is still on the canvas");
  assert.match(await node.innerText(), /Build it/u, "undo didn't run behind the dialog");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await build.click();
  await page.keyboard.press("Backspace");
  await build.waitFor({ state: "detached" });
});


// Moving, selecting and editing on the canvas.

const translateOf = (locator) => locator.evaluate((element) => {
  const [, x, y] = /translate\((-?[\d.]+)px, *(-?[\d.]+)px\)/u.exec(element.style.transform) ?? [];
  return { x: Number(x), y: Number(y) };
});
const dragBy = async (page, locator, dx, dy) => {
  const box = await locator.boundingBox();
  // Pressed on the card's body, clear of the label (which renames on double-click) and the menu.
  const start = { x: box.x + box.width / 3, y: box.y + box.height - 10 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + dx, start.y + dy, { steps: 12 });
  await page.mouse.up();
};
/** Clicks a connection on its label, or the middle of its line when it has none. */
const clickEdge = async (page, edge) => {
  const point = await edge.evaluate((element) => {
    const target = element.querySelector(".react-flow__edge-textbg") ?? element.querySelector(".react-flow__edge-path");
    const box = target.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
  await page.mouse.click(point.x, point.y);
};
const announced = (page, text) => page.getByRole("status").filter({ hasText: text }).waitFor({ state: "attached" });

for (const [size, viewport] of [["wide", wide], ["narrow", { width: 390, height: 844 }]]) {
  test(`dragging a step moves it without selecting it or opening its details (${size})`, async (t) => {
    const { page, canvas } = await openEditor(t, { viewport });
    const drawer = page.getByRole("region", { name: /details$/u });
    const build = canvas.getByRole("group", { name: "Build (Agent step)" });
    const before = await translateOf(build);
    await dragBy(page, build, 70, 130);
    await page.getByText("Unsaved changes").waitFor();
    const after = await translateOf(build);
    assert.notDeepEqual(after, before);
    assert.equal(after.x % 20, 0, "the drop snaps to the grid");
    assert.equal(after.y % 20, 0, "the drop snaps to the grid");
    assert.equal(await build.evaluate((element) => element.classList.contains("selected")), false, "the drag didn't select the step");
    assert.equal(await drawer.count(), 0, "the details drawer stays closed");
    // The whole drag is one undo step.
    await page.keyboard.press("ControlOrMeta+z");
    await page.waitForFunction(([element, x]) => element.style.transform.startsWith(`translate(${x}px`), [await build.elementHandle(), before.x]);
    assert.deepEqual(await translateOf(build), before);
  });
}

test("clicking a step selects it, and only Edit details opens it in the details drawer", async (t) => {
  const { page, canvas } = await openEditor(t);
  const drawer = page.getByRole("region", { name: "Step details" });
  const ship = canvas.getByRole("group", { name: "Ship (Agent step)" });
  await ship.click();
  await page.waitForFunction((element) => element.classList.contains("selected"), await ship.elementHandle());
  assert.equal(await drawer.isVisible(), false);

  await ship.getByRole("button", { name: "Actions for Ship" }).click();
  await page.getByRole("menuitem", { name: "Edit details" }).click();
  await drawer.getByRole("heading", { name: "Ship", exact: true }).waitFor();
  // Opening moves focus to the first field.
  const label = drawer.getByRole("textbox", { name: "Label", exact: true });
  await page.waitForFunction((element) => element === document.activeElement, await label.elementHandle());

  // Selecting another step keeps the drawer on the step being edited.
  const build = canvas.getByRole("group", { name: "Build (Agent step)" });
  await build.click();
  await page.waitForFunction((element) => element.classList.contains("selected"), await build.elementHandle());
  await drawer.getByRole("heading", { name: "Ship", exact: true }).waitFor();
  // Enter on a focused step is the keyboard's Edit details.
  await build.focus();
  await page.keyboard.press("Enter");
  await drawer.getByRole("heading", { name: "Build", exact: true }).waitFor();
  await drawer.getByRole("button", { name: "Close details" }).click();
  await drawer.waitFor({ state: "hidden" });
  await page.waitForFunction((element) => element === document.activeElement, await build.elementHandle());
});

test("the details drawer leaves the canvas usable and keeps the edited step in view", async (t) => {
  const { page, canvas } = await openEditor(t);
  const ship = canvas.getByRole("group", { name: "Ship (Agent step)" });
  const drawer = await inspectStep(page, canvas, "Ship (Agent step)", "Ship");
  await settled(drawer);
  // It overlays the canvas's right edge, starting level with its top, at its default width.
  const box = await drawer.boundingBox();
  const frame = await canvas.boundingBox();
  assert.ok(Math.abs(box.y - frame.y) <= 1, `the drawer starts level with the canvas: ${JSON.stringify(box)}`);
  assert.ok(Math.abs(box.width - 420) <= 1, `the drawer is 420px wide: ${box.width}`);
  // The view pans so the step being edited isn't hidden under the drawer.
  await page.waitForFunction(([element, panel]) =>
    element.getBoundingClientRect().right <= panel.getBoundingClientRect().left, [await ship.elementHandle(), await drawer.elementHandle()]);

  // The step being edited is marked on the canvas, apart from the selection.
  assert.equal(await ship.getAttribute("aria-current"), "true");
  await ship.getByText("Editing", { exact: true }).waitFor();

  // The canvas keeps working: another step can be selected and dragged while the drawer edits the first.
  const build = canvas.getByRole("group", { name: "Build (Agent step)" });
  await build.click();
  await page.waitForFunction((element) => element.classList.contains("selected"), await build.elementHandle());
  const before = await translateOf(build);
  await dragBy(page, build, 0, 120);
  await page.waitForFunction(([element, y]) => !element.style.transform.endsWith(` ${y}px)`), [await build.elementHandle(), before.y]);
  await drawer.getByRole("heading", { name: "Ship", exact: true }).waitFor();
  assert.equal(await build.getAttribute("aria-current"), null, "only the edited step carries the marker");
  assert.equal(await ship.getAttribute("aria-current"), "true");

  // Escape inside the drawer closes it and returns focus to the step.
  await drawer.getByRole("textbox", { name: "Label", exact: true }).focus();
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "hidden" });
  await page.waitForFunction((element) => element === document.activeElement, await ship.elementHandle());
  assert.equal(await ship.getAttribute("aria-current"), null);
  assert.equal(await ship.getByText("Editing", { exact: true }).count(), 0);
});

test("the details drawer resizes from the keyboard and remembers its width", async (t) => {
  const { page, canvas } = await openEditor(t);
  let drawer = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await settled(drawer);
  const handle = drawer.getByRole("separator", { name: "Resize details" });
  assert.equal(await handle.getAttribute("aria-valuenow"), "420");
  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await handle.getAttribute("aria-valuenow"), "452", "each arrow press moves the edge 16px");
  await page.waitForFunction((element) => Math.abs(element.getBoundingClientRect().width - 452) <= 1, await drawer.elementHandle());
  await page.keyboard.press("ArrowRight");
  assert.equal(await handle.getAttribute("aria-valuenow"), "436");
  await page.keyboard.press("Home");
  assert.equal(await handle.getAttribute("aria-valuenow"), await handle.getAttribute("aria-valuemin"));
  await page.keyboard.press("End");
  assert.equal(await handle.getAttribute("aria-valuenow"), await handle.getAttribute("aria-valuemax"));
  // Dragging the edge resizes it too.
  await page.keyboard.press("Home");
  const grip = await handle.boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 - 100, grip.y + grip.height / 2, { steps: 5 });
  await page.mouse.up();
  const dragged = Number(await handle.getAttribute("aria-valuenow"));
  assert.ok(Math.abs(dragged - 420) <= 2, `dragging the edge 100px widens the drawer by as much: ${dragged}`);
  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  const width = Number(await handle.getAttribute("aria-valuenow"));
  assert.equal(width, dragged + 16);
  // Escape on the handle closes the drawer too.
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "hidden" });

  await page.reload();
  await canvas.getByRole("group", { name: "Build (Agent step)" }).waitFor();
  drawer = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  assert.equal(Number(await drawer.getByRole("separator", { name: "Resize details" }).getAttribute("aria-valuenow")), width);
  await page.waitForFunction(([element, expected]) => Math.abs(element.getBoundingClientRect().width - expected) <= 1,
    [await drawer.elementHandle(), width]);
});

test("the zoom shortcuts and controls change the zoom", async (t) => {
  const { page } = await openEditor(t);
  const start = await zoomOf(page);
  const settles = async (check) => {
    await page.waitForFunction((check) => {
      const zoom = Number(/scale\(([\d.]+)\)/u.exec(document.querySelector(".react-flow__viewport").style.transform)?.[1]);
      return new Function("zoom", `return ${check}`)(zoom);
    }, check);
    return zoomOf(page);
  };
  const larger = await (async () => { await page.keyboard.press("ControlOrMeta+Equal"); return settles(`zoom > ${start + 0.05}`); })();
  await page.getByRole("button", { name: `Zoom ${Math.round(larger * 100)}%` }).waitFor();
  await page.keyboard.press("ControlOrMeta+Minus");
  await settles(`zoom < ${larger - 0.05}`);
  await page.keyboard.press("ControlOrMeta+Digit1");
  assert.equal(await settles("zoom === 1"), 1);
  await page.getByRole("button", { name: "Zoom 100%" }).waitFor();
  // Fit view returns to the opening view: this short workflow fits whole, so at 100% at most.
  await page.getByRole("button", { name: "Zoom in" }).click();
  await settles("zoom > 1.05");
  await page.keyboard.press("ControlOrMeta+Digit0");
  await settles(`Math.abs(zoom - ${start}) < 0.001`);
  await page.getByRole("button", { name: "Minimap" }).click();
  await page.getByRole("img", { name: "Minimap" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Minimap" }).getAttribute("aria-pressed"), "true");
});

test("the command palette finds and runs Auto-layout", async (t) => {
  const { page, canvas } = await openEditor(t);
  const ship = canvas.getByRole("group", { name: "Ship (Agent step)" });
  const before = await translateOf(ship);
  await ship.focus();
  await page.keyboard.press(" ");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(([element, y]) => !element.style.transform.endsWith(` ${y}px)`), [await ship.elementHandle(), before.y]);

  await page.keyboard.press("ControlOrMeta+k");
  const search = page.getByRole("combobox", { name: "Search commands and steps" });
  await page.waitForFunction((element) => element === document.activeElement, await search.elementHandle());
  await page.keyboard.type("auto");
  assert.equal(await page.getByRole("option", { name: "Auto-layout" }).getAttribute("aria-selected"), "true");
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await announced(page, "Laid out the steps");
  await page.waitForFunction(([element, y]) => element.style.transform.endsWith(` ${y}px)`), [await ship.elementHandle(), before.y]);

  // Steps are in the palette too, by name.
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("sign");
  await page.keyboard.press("Enter");
  const signOff = canvas.getByRole("group", { name: "Sign off (Human gate)" });
  await page.waitForFunction((element) => element === document.activeElement, await signOff.elementHandle());
  // "?" lists every shortcut.
  await page.keyboard.press("?");
  await page.getByRole("dialog", { name: "Keyboard shortcuts" }).getByText("Command palette").waitFor();
});

test("a connection dropped on empty canvas adds a connected step there", async (t) => {
  const { page, canvas } = await openEditor(t);
  const handle = canvas.locator('.react-flow__node[data-id="ship"] .react-flow__handle.source').first();
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 200, { steps: 10 });
  await page.mouse.up();
  await page.getByRole("menu", { name: "Add a step after Ship" }).getByRole("menuitem", { name: "Check" }).click();
  const check = canvas.getByRole("group", { name: "Check (Check)" });
  await page.waitForFunction((element) => element === document.activeElement, await check.elementHandle());
  await canvas.getByRole("group", { name: "Connection from Ship to Check" }).waitFor({ state: "attached" });
  await announced(page, "Added Check after Ship.");
  const added = await check.boundingBox();
  assert.ok(Math.abs(added.y + added.height / 2 - (box.y + 200)) < added.height, "the step lands where the connection was dropped");
  // One undo removes the step and its connection together.
  await page.keyboard.press("ControlOrMeta+z");
  await check.waitFor({ state: "detached" });
  await canvas.getByRole("group", { name: "Connection from Ship to Check" }).waitFor({ state: "detached" });
});

test("a step renames in place", async (t) => {
  const { page, canvas } = await openEditor(t);
  await canvas.getByRole("group", { name: "Build (Agent step)" }).getByText("Build", { exact: true }).dblclick();
  const field = canvas.getByRole("textbox", { name: "Step label" });
  await page.waitForFunction((element) => element === document.activeElement, await field.elementHandle());
  await field.fill("Compile");
  await page.keyboard.press("Enter");
  const renamed = canvas.getByRole("group", { name: "Compile (Agent step)" });
  await page.waitForFunction((element) => element === document.activeElement, await renamed.elementHandle());
  await announced(page, "Renamed Build to Compile.");
  // F2 renames from the keyboard, and Escape keeps the label.
  await page.keyboard.press("F2");
  await field.fill("Discarded");
  await page.keyboard.press("Escape");
  await renamed.getByText("Compile", { exact: true }).waitFor();
  await page.keyboard.press("ControlOrMeta+z");
  await canvas.getByRole("group", { name: "Build (Agent step)" }).waitFor();
});

test("a connection from a gate starts with the condition it needs, and its popover edits it", async (t) => {
  const { page, canvas } = await openEditor(t);
  await canvas.getByRole("button", { name: "Actions for Sign off" }).click();
  await page.getByRole("menuitem", { name: "Connect Sign off to…" }).press("ArrowRight");
  await page.getByRole("menuitem", { name: "Build", exact: true }).click();
  // A loop back from a gate runs when changes are requested, at most 3 times, so it isn't an error.
  await announced(page, "It runs when changes are requested.");
  await page.getByRole("region", { name: "Validation" }).getByText("No problems found.").waitFor();

  const loop = canvas.getByRole("group", { name: "Connection from Sign off to Build" });
  await clickEdge(page, loop);
  const popover = page.getByRole("dialog", { name: "Sign off → Build" });
  assert.match(await popover.getByRole("combobox", { name: "Condition", exact: true }).innerText(), /Changes requested/u);
  await chooseOption(popover.getByRole("combobox", { name: "Max rounds", exact: true }), "2");
  await loop.getByText("changes requested · max 2").waitFor();
  await popover.getByRole("button", { name: "Delete connection" }).click();
  await loop.waitFor({ state: "detached" });
});

test("Shift-drag selects several steps, which delete and come back as one undo step", async (t) => {
  const { page, canvas } = await openEditor(t);
  const box = await canvas.boundingBox();
  await page.keyboard.down("Shift");
  await page.mouse.move(box.x + 8, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 8, box.y + box.height - 80, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__node.selected").length === 3);
  await page.keyboard.press("Delete");
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__node").length === 0);
  await canvas.getByText("No steps yet.").waitFor();
  await page.keyboard.press("ControlOrMeta+z");
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__node").length === 3);
  // Copy and paste bring the steps back under new IDs.
  await canvas.getByRole("group", { name: "Ship (Agent step)" }).click();
  await page.keyboard.press("ControlOrMeta+c");
  await page.keyboard.press("ControlOrMeta+v");
  await canvas.getByRole("group", { name: "Ship copy (Agent step)" }).waitFor();
});


// Connection labels and the opening view.

/** Plan, approve it, build, accept the patch, then open the pull request: five steps on one row. */
const featureDelivery = () => ({
  kind: "workflow", id: "feature-delivery", name: "Feature delivery",
  steps: [
    { id: "plan", label: "Plan", type: "agent", agent: { provider: "claude-code", output: "plan", produces: "plan" } },
    { id: "approve", label: "Approve", type: "gate", inputs: ["plan"] },
    { id: "build", label: "Build", type: "agent", inputs: ["plan"], agent: { provider: "claude-code", output: "patch", produces: "patch" } },
    { id: "accept", label: "Accept patch", type: "gate", inputs: ["patch"] },
    { id: "open-pr", label: "Open pull request", type: "agent", inputs: ["patch"], agent: { provider: "claude-code", produces: "pull-request" } },
  ],
  edges: [{ from: "plan", to: "approve" }, { from: "approve", to: "build", when: "approved" }, { from: "build", to: "accept" },
    { from: "accept", to: "open-pr", when: "approved" }],
});

/** The shapes whose labels used to land on cards, handles and each other. */
const labelShapes = {
  // A review that branches: approved goes on, changes requested goes to a fix step in the same column.
  review: {
    kind: "workflow", id: "review-branch", name: "Review branch",
    steps: [step("build", "Build", "claude-code"), step("review", "Review", "codex"), step("ship", "Ship", "claude-code"), step("fix", "Fix", "claude-code")],
    edges: [{ from: "build", to: "review" }, { from: "review", to: "ship", when: "approved" }, { from: "review", to: "fix", when: "changes_requested" }],
  },
  // Approval fans out to two builds, which fan back in to a compare step; the review can send it back twice.
  parallel: {
    kind: "workflow", id: "parallel", name: "Parallel",
    steps: [step("plan", "Plan", "claude-code"), step("approve", "Approve plan"), step("build", "Build", "claude-code"),
      step("alt", "Alternative", "codex"), step("compare", "Compare", "claude-code"), { id: "checks", label: "Run checks", type: "check" },
      step("review", "Review", "codex")],
    edges: [{ from: "plan", to: "approve" }, { from: "approve", to: "build", when: "approved" }, { from: "approve", to: "alt", when: "approved" },
      { from: "build", to: "compare" }, { from: "alt", to: "compare" }, { from: "compare", to: "checks" },
      { from: "checks", to: "review", when: "passed" }, { from: "review", to: "compare", when: "changes_requested", max_rounds: 2 }],
    layout: { plan: { x: 0, y: 0 }, approve: { x: 240, y: 0 }, build: { x: 480, y: -80 }, alt: { x: 480, y: 80 }, compare: { x: 720, y: 0 },
      checks: { x: 960, y: 0 }, review: { x: 1200, y: 0 } },
  },
  // A loop back with a limit, beside forward labels on neighbouring connections.
  loop: {
    ...featureDelivery(), id: "loop-back", name: "Loop back",
    edges: [...featureDelivery().edges, { from: "accept", to: "build", when: "changes_requested", max_rounds: 3 }],
  },
};
const asItems = (item) => ({ [`workflow:${item.id}`]: { summary: { draftVersion: 1, approvedVersion: 1 }, item, createdAt: "2026-12-12T09:00:00.000Z" } });
const openItem = (t, item, viewport = wide) => openEditor(t, { key: `workflow:${item.id}`, items: asItems(item), viewport });

/** Every label's box against every step's box, every visible handle and every other label, on screen. */
const labelCollisions = (page) => page.evaluate(() => {
  const boxes = (selector) => [...document.querySelectorAll(selector)].map((element) => ({ element, box: element.getBoundingClientRect() }));
  const name = (element) => element.closest("[aria-label]")?.getAttribute("aria-label");
  const labels = boxes(".react-flow__edge-textbg");
  const steps = boxes(".react-flow__node");
  const handles = boxes(".react-flow__handle").filter(({ element }) => getComputedStyle(element).opacity !== "0");
  const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const found = [];
  labels.forEach((label, i) => {
    for (const other of [...steps, ...handles, ...labels.slice(i + 1)]) {
      if (hit(label.box, other.box)) found.push(`${name(label.element)} covers ${name(other.element) ?? other.element.className}`);
    }
  });
  return { labels: labels.length, found };
});

for (const [shape, item] of Object.entries(labelShapes)) {
  for (const [size, viewport] of [["1440", wide], ["390", { width: 390, height: 844 }]]) {
    test(`connection labels stay clear of steps, handles and each other (${shape}, ${size})`, async (t) => {
      const { page } = await openItem(t, item, viewport);
      const labelled = item.edges.filter((edge) => edge.when).length;
      await page.waitForFunction((count) => document.querySelectorAll(".react-flow__edge-textbg").length === count, labelled);
      const { labels, found } = await labelCollisions(page);
      assert.equal(labels, labelled);
      assert.deepEqual(found, []);
    });
  }
}

test("a label stays put while a step is dragged and still opens its connection", async (t) => {
  const { page, canvas } = await openItem(t, labelShapes.review);
  const edge = canvas.getByRole("group", { name: "Connection from Review to Ship" });
  const label = edge.locator(".react-flow__edge-textbg");
  const at = async () => {
    const [box, ship] = await Promise.all([label.boundingBox(), canvas.getByRole("group", { name: "Ship (Agent step)" }).boundingBox()]);
    return { x: box.x - ship.x, y: box.y - ship.y };
  };
  const ship = canvas.getByRole("group", { name: "Ship (Agent step)" });
  const box = await ship.boundingBox();
  const start = { x: box.x + box.width / 3, y: box.y + box.height - 10 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  // Moving the target a little at a time, the label moves with the connection instead of hopping between spots.
  const positions = [];
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(start.x + i * 4, start.y + i * 3);
    await page.waitForTimeout(30);
    positions.push(await at());
  }
  await page.mouse.up();
  for (let i = 1; i < positions.length; i++) {
    assert.ok(Math.abs(positions[i].x - positions[i - 1].x) <= 8 && Math.abs(positions[i].y - positions[i - 1].y) <= 8,
      `the label moved smoothly: ${JSON.stringify(positions)}`);
  }
  await page.getByText("Unsaved changes").waitFor();
  // The label itself opens the connection's popover.
  await label.click();
  await page.getByRole("dialog", { name: "Review → Ship" }).waitFor();
  await page.keyboard.press("Escape");
  // From the keyboard: the connection takes focus, and Enter opens the same popover.
  await edge.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog", { name: "Review → Ship" }).waitFor();
});

test("a five-step workflow opens whole at 1440px, readable, and Fit view returns to it", async (t) => {
  const { page, canvas } = await openItem(t, featureDelivery());
  const zoom = await zoomOf(page);
  assert.ok(zoom >= 0.85 && zoom <= 1, `the first view is readable: ${zoom}`);
  const inView = async () => {
    const [box, palette] = await Promise.all([canvas.boundingBox(), page.getByRole("region", { name: "Step palette" }).boundingBox()]);
    for (const name of ["Plan (Agent step)", "Approve (Human gate)", "Build (Agent step)", "Accept patch (Human gate)", "Open pull request (Agent step)"]) {
      const step = await canvas.getByRole("group", { name }).boundingBox();
      assert.ok(step.x >= box.x && step.x + step.width <= box.x + box.width && step.y >= box.y && step.y + step.height <= box.y + box.height,
        `${name} is in view`);
      assert.ok(step.y >= palette.y + palette.height, `${name} is clear of the step palette`);
    }
  };
  await inView();
  assert.equal(await page.getByRole("img", { name: "Minimap" }).count(), 0, "the minimap stays hidden when everything fits");
  await page.getByRole("button", { name: "Zoom out" }).click();
  await page.getByRole("button", { name: "Zoom out" }).click();
  await page.waitForFunction((before) => Number(/scale\(([\d.]+)\)/u.exec(document.querySelector(".react-flow__viewport").style.transform)?.[1]) < before - 0.1, zoom);
  await canvas.click({ position: { x: 600, y: 120 } });
  await page.keyboard.press("ControlOrMeta+0");
  await page.waitForFunction((target) => Math.abs(Number(/scale\(([\d.]+)\)/u.exec(document.querySelector(".react-flow__viewport").style.transform)?.[1]) - target) < 0.001, zoom);
  await inView();
});

test("a workflow too wide to fit opens at 85% from its first step, with the minimap", async (t) => {
  const ids = Array.from({ length: 12 }, (_, i) => `step-${i + 1}`);
  const item = {
    kind: "workflow", id: "long-chain", name: "Long chain",
    steps: ids.map((id, i) => (i === 0 ? step(id, "Build", "claude-code") : step(id, `Step ${i + 1}`, "claude-code"))),
    edges: ids.slice(1).map((id, i) => ({ from: ids[i], to: id })),
  };
  const { page, canvas } = await openItem(t, item);
  assert.equal(await zoomOf(page), 0.85);
  const box = await canvas.boundingBox();
  const first = await canvas.getByRole("group", { name: "Build (Agent step)" }).boundingBox();
  assert.ok(first.x >= box.x && first.x + first.width <= box.x + box.width && first.y >= box.y && first.y + first.height <= box.y + box.height,
    "the first step is in view");
  const last = await canvas.getByRole("group", { name: "Step 12 (Agent step)" }).boundingBox();
  assert.ok(last.x > box.x + box.width, "the last step is off to the right");
  await page.getByRole("img", { name: "Minimap" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Minimap" }).getAttribute("aria-pressed"), "true");
});

// Atelier: the canvas and drawer are 22px cards; gates read sage and agent steps plum.
test("gates and agent steps read differently on the canvas", async (t) => {
  const { page, canvas } = await openEditor(t, { reducedMotion: "reduce" });
  const color = (token) => page.evaluate((token) => {
    const probe = document.createElement("span");
    probe.style.backgroundColor = `var(${token})`;
    document.body.append(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  }, token);
  const paint = (name) => canvas.getByRole("group", { name }).locator(".workflow-node").evaluate((node) => {
    const style = getComputedStyle(node);
    return { background: style.backgroundColor, radius: style.borderRadius, shadow: style.boxShadow };
  });
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
    const gate = await paint("Sign off (Human gate)");
    const agent = await paint("Build (Agent step)");
    assert.equal(gate.background, await color("--sage-tint"), `${theme} gate is sage`);
    assert.equal(agent.background, await color("--accent-tint"), `${theme} agent step is plum`);
    assert.equal(gate.radius, "16px");
    assert.equal(agent.radius, "16px");
    if (theme === "light") assert.notEqual(agent.shadow, "none", "nodes carry the node shadow");
    const frame = await canvas.evaluate((element) => ({ radius: getComputedStyle(element).borderRadius, background: getComputedStyle(element).backgroundColor, dots: !!element.querySelector(".react-flow__background") }));
    assert.equal(frame.radius, "22px", `${theme} canvas radius`);
    assert.equal(frame.background, theme === "light" ? "rgb(238, 241, 236)" : "rgb(20, 25, 21)", `${theme} canvas well`);
    assert.equal(frame.dots, true, "the canvas keeps its dot grid");
  }
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await settled(inspector);
  const drawer = await inspector.evaluate((element) => {
    const style = getComputedStyle(element);
    return { radius: style.borderRadius, shadow: style.boxShadow };
  });
  assert.equal(drawer.radius, "22px");
  assert.notEqual(drawer.shadow, "none");
});

test("workflow connections keep 3:1 against the canvas and a hovered step stays still under reduced motion", async (t) => {
  const { page, canvas } = await openEditor(t, { reducedMotion: "reduce" });
  const channel = (value) => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (color) => { const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(channel); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
    const { edge, well } = await page.evaluate(() => {
      const probe = (token) => {
        const span = document.createElement("span");
        span.style.backgroundColor = `var(${token})`;
        document.querySelector(".workflow-canvas").append(span);
        const color = getComputedStyle(span).backgroundColor;
        span.remove();
        return color;
      };
      return { edge: probe("--edge"), well: probe("--canvas-well") };
    });
    assert.ok(ratio(edge, well) >= 3, `${theme}: connection ${ratio(edge, well)}:1 against the canvas`);
  }
  await canvas.getByRole("group", { name: "Build (Agent step)" }).hover();
  const lift = await canvas.getByRole("group", { name: "Build (Agent step)" }).locator(".workflow-node").evaluate((node) => getComputedStyle(node).translate);
  assert.ok(lift === "none" || lift === "0px", `no lift under reduced motion: ${lift}`);
});

test("provider and status filters find rows beyond the first 50 workflows", async (t) => {
  const bulk = Object.fromEntries(Array.from({ length: 60 }, (_, index) => {
    const number = String(index + 1).padStart(3, "0");
    const last = index === 59;
    return [`workflow:bulk-${number}`, {
      summary: { draftVersion: last ? 2 : 1, approvedVersion: 1 },
      item: { kind: "workflow", id: `bulk-${number}`, name: `Bulk flow ${number}`,
        steps: [step("a", "A", last ? "copilot-cli" : "claude-code")], edges: [] },
      createdAt: last ? "2026-12-13T09:00:00.000Z" : "2026-12-12T09:00:00.000Z",
      review: last ? { changeId: "chg-60", version: 2 } : undefined,
    }];
  }));
  const page = await openConsole(t, identityFixture({ route: workflowApi(bulk) }), { initialHash: "#/workflows" });
  const pagination = page.getByRole("navigation", { name: "Pagination", exact: true });
  await pagination.getByText("1–10 of 60", { exact: true }).waitFor();
  // The newest update is row 60, so under the default sort it leads page 1 once details arrive.
  await rowFor(page, "Bulk flow 060").getByText("In review").waitFor();
  assert.equal(await page.getByText("Not loaded", { exact: true }).count(), 0);
  await chooseProvider(page, "GitHub Copilot CLI");
  await rowFor(page, "Bulk flow 060").waitFor();
  assert.equal(await page.getByRole("list", { name: "Workflows" }).getByRole("listitem").count(), 1);
  assert.equal(await page.getByRole("status").getByText("1 workflow found.").count(), 1);
});

test("Workflows pages the same way", async (t) => {
  const bulk = Object.fromEntries(Array.from({ length: 60 }, (_, index) => {
    const number = String(index + 1).padStart(3, "0");
    return [`workflow:bulk-${number}`, {
      summary: { draftVersion: 1, approvedVersion: 1 },
      item: { kind: "workflow", id: `bulk-${number}`, name: `Bulk flow ${number}`, steps: [step("a", "A", "claude-code")], edges: [] },
      createdAt: "2026-12-12T09:00:00.000Z",
    }];
  }));
  const page = await openConsole(t, identityFixture({ route: workflowApi(bulk) }), { initialHash: "#/workflows" });
  const pagination = page.getByRole("navigation", { name: "Pagination", exact: true });
  const rows = page.getByRole("list", { name: "Workflows", exact: true }).getByRole("listitem");
  await pagination.getByText("1–10 of 60", { exact: true }).waitFor();
  assert.equal(await rows.count(), 10);
  await pagination.getByRole("link", { name: "Next", exact: true }).click();
  await pagination.getByText("11–20 of 60", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => location.hash), "#/workflows?page=2");
  assert.equal(await pagination.getByRole("link", { name: "Page 2", exact: true }).getAttribute("aria-current"), "page");
  await pagination.getByRole("link", { name: "Page 6", exact: true }).click();
  await pagination.getByText("51–60 of 60", { exact: true }).waitFor();
  assert.equal(await rows.count(), 10);
  await page.getByRole("searchbox", { name: "Search workflows" }).fill("bulk flow");
  await pagination.getByText("1–10 of 60", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => location.hash), "#/workflows");
  await page.goto(new URL("#/workflows?page=9", page.url()).href);
  await pagination.getByText("51–60 of 60", { exact: true }).waitFor();
});


// UI polish: the list tells approved and proposed apart, the editor's chrome stays out of the canvas's way.
const fourProviders = {
  summary: { draftVersion: 1, approvedVersion: null },
  item: {
    kind: "workflow", id: "every-client", name: "Every client",
    steps: [step("a", "Plan", "claude-code"), step("b", "Build", "copilot-cli"), step("c", "Check", "codex"), step("d", "Ship", "antigravity")],
    edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "d" }],
  },
  createdAt: "2026-12-11T09:00:00.000Z",
};

test("workflow rows show the approved and draft versions side by side and at most two providers", async (t) => {
  const items = { ...workflowItems, "workflow:every-client": fourProviders };
  const page = await openConsole(t, identityFixture({ route: workflowApi(items) }),
    { initialHash: "#/workflows", viewport: { width: 1280, height: 900 } });
  const review = rowFor(page, "Pull request review");
  await review.getByText("Approved v1", { exact: true }).waitFor();
  await review.getByText("Draft v2 · in review", { exact: true }).waitFor();
  const never = rowFor(page, "Every client");
  await never.getByText("Not approved", { exact: true }).waitFor();
  await never.getByText("Draft v1", { exact: true }).waitFor();
  // Two chips in step order, then a quiet count; the rest are in the title and for assistive technology.
  assert.deepEqual(await never.locator(".workflow-providers [data-slot=badge]").allInnerTexts(), ["Claude Code", "GitHub Copilot CLI"]);
  await never.getByText("+2", { exact: true }).waitFor();
  assert.equal(await never.locator(".workflow-providers").getAttribute("title"), "Claude Code, GitHub Copilot CLI, OpenAI Codex, Google Antigravity");
  assert.match(await never.locator(".workflow-providers").textContent(), /OpenAI Codex.*Google Antigravity/u);
  const heights = await page.getByRole("list", { name: "Workflows" }).getByRole("listitem")
    .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
  assert.equal(new Set(heights).size, 1, `every row is one height at 1280: ${heights}`);
  assert.ok(heights[0] <= 68, `rows stay compact: ${heights[0]}`);
});

test("a filtered workflow list says so once, with one Clear filters", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi() }), { initialHash: "#/workflows", viewport: { width: 1280, height: 900 } });
  await rowFor(page, "Release train").waitFor();
  await chooseProvider(page, "OpenAI Codex");
  const empty = page.locator(".empty-state");
  await empty.getByText("No workflows match these filters.", { exact: true }).waitFor();
  assert.equal(await empty.locator(".catalog-icon").count(), 0, "no icon tile");
  assert.equal(await page.getByRole("button", { name: "Clear filters", exact: true }).count(), 1, "the toolbar's Clear steps aside");
  await empty.getByRole("button", { name: "Clear filters", exact: true }).click();
  await rowFor(page, "Release train").waitFor();
});

test("a workflow row keeps its provider count beside the last chip on one line", async (t) => {
  const items = { ...workflowItems, "workflow:every-client": fourProviders };
  const page = await openConsole(t, identityFixture({ route: workflowApi(items) }), { initialHash: "#/workflows", viewport: { width: 1280, height: 900 } });
  const never = rowFor(page, "Every client");
  await never.getByText("+2", { exact: true }).waitFor();
  const [more, chip] = await Promise.all([never.getByText("+2", { exact: true }).boundingBox(), never.locator(".workflow-providers [data-slot=badge]").last().boundingBox()]);
  assert.ok(more.x >= chip.x + chip.width, "the count follows the last chip");
  assert.ok(Math.abs((more.y + more.height / 2) - (chip.y + chip.height / 2)) <= 4, "the count shares the chips' line");
  const heights = await page.getByRole("list", { name: "Workflows" }).getByRole("listitem")
    .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
  assert.equal(new Set(heights).size, 1, `every row is one height: ${heights}`);
  assert.ok(heights[0] <= 68, `rows stay on one line: ${heights[0]}`);
});

for (const width of [1280, 768]) {
  test(`the editor's tool dock fits one row at ${width} with Save draft last`, async (t) => {
    const { page } = await openEditor(t, { viewport: { width, height: 900 } });
    const dock = page.getByRole("toolbar", { name: "Workflow actions" });
    const boxes = await dock.evaluate((element) => [...element.querySelectorAll("[data-dock-item]")]
      .filter((item) => item.getClientRects().length).map((item) => {
        const box = item.getBoundingClientRect();
        return { name: item.getAttribute("aria-label") ?? item.textContent.trim(), top: box.top, right: box.right };
      }));
    const tops = boxes.map(({ top }) => Math.round(top));
    assert.ok(Math.max(...tops) - Math.min(...tops) <= 2, `one row: ${JSON.stringify(boxes)}`);
    assert.equal(boxes.at(-1).name, "Save draft");
    assert.equal(Math.max(...boxes.map(({ right }) => right)), boxes.at(-1).right, "Save draft is the rightmost action");
    assert.ok((await dock.boundingBox()).height <= 56, "the dock is one control tall");
    // The rare actions wait in More.
    await dock.getByRole("button", { name: "More actions", exact: true }).click();
    const menu = page.getByRole("menu");
    await menu.getByRole("menuitem", { name: "Auto-layout" }).waitFor();
    assert.deepEqual(await menu.getByRole("menuitem").allInnerTexts().then((names) => names.map((name) => name.split("\n")[0].trim())),
      ["Auto-layout", "Download configuration", "Keyboard shortcuts"]);
  });
}

test("with unsaved edits and Submit for review the dock still fits one row, without horizontal scroll", async (t) => {
  const item = workflowItems["workflow:release-train"].item;
  const version = (number) => ({ version: number, digest: "d", author: "member@example.test", createdAt: "2026-12-12T09:00:00.000Z", item });
  for (const width of [1280, 768, 390]) {
    const { page, canvas } = await openEditor(t, {
      viewport: { width, height: 900 },
      route(_req, res, url) {
        if (url.pathname !== "/api/items/workflow%3Arelease-train") return false;
        reply(res, 200, { key: "workflow:release-train", kind: "workflow", id: "release-train", draft: { ...version(2), etag: "e" }, approved: version(1), review: null, versions: [] });
        return true;
      },
    });
    const dock = page.getByRole("toolbar", { name: "Workflow actions" });
    await dock.getByRole("button", { name: "Submit for review" }).waitFor();
    await canvas.getByRole("group", { name: "Build (Agent step)" }).focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowDown");
    await dock.getByText("Unsaved changes").waitFor({ timeout: 4000 });
    const fit = await dock.evaluate((element) => ({ height: element.getBoundingClientRect().height, overflow: element.scrollWidth - element.clientWidth,
      page: document.documentElement.scrollWidth - innerWidth }));
    assert.deepEqual({ overflow: fit.overflow, page: fit.page }, { overflow: 0, page: 0 }, `${width}: nothing spills`);
    if (width > 640) assert.ok(fit.height <= 56, `${width}: one row, ${fit.height}px`);
  }
});

test("with findings the dock still fits one row, and the count opens them", async (t) => {
  for (const width of [1280, 768]) {
    const { page } = await openDraft(t, pullRequestFlow(`ship-${width}`, {
      inputs: ["patch"], agent: { provider: "claude-code", produces: "pull-request", skills: ["retired"] },
    }), { route: workspaceCatalog, viewport: { width, height: 900 } });
    const dock = page.getByRole("toolbar", { name: "Workflow actions" });
    await dock.getByRole("region", { name: "Validation" }).getByText("1 error", { exact: true }).waitFor();
    const tops = await dock.evaluate((element) => [...element.querySelectorAll("[data-dock-item]")]
      .filter((item) => item.getClientRects().length).map((item) => Math.round(item.getBoundingClientRect().top)));
    assert.ok(Math.max(...tops) - Math.min(...tops) <= 2, `${width}: one row: ${tops}`);
    await showFindings(page);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${width}: the list doesn't widen the page`);
  }
});

test("a clean validation is one quiet line, not a tinted panel", async (t) => {
  const { page } = await openEditor(t);
  const panel = page.getByRole("region", { name: "Validation" });
  await panel.getByText("No problems found.", { exact: true }).waitFor();
  const look = await panel.evaluate((element) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--accent-tint)";
    element.append(probe);
    const tint = getComputedStyle(probe).color;
    probe.style.color = "var(--success)";
    const success = getComputedStyle(probe).color;
    probe.remove();
    const icon = element.querySelector("svg");
    return { height: element.getBoundingClientRect().height, background: getComputedStyle(element).backgroundColor, tint, success,
      icon: icon && getComputedStyle(icon).color };
  });
  assert.ok(look.height <= 40, `one line: ${look.height}`);
  assert.notEqual(look.background, look.tint, "never the drafts tint");
  assert.equal(look.background, "rgba(0, 0, 0, 0)", "on the page ground");
  assert.equal(look.icon, look.success, "the check is in the success role");
  await panel.getByRole("button", { name: "Re-validate", exact: true }).waitFor();
});

test("step cards and connection labels are 14px, and an output named like its kind isn't repeated", async (t) => {
  const item = {
    kind: "workflow", id: "readable", name: "Readable",
    steps: [
      { id: "plan", label: "Plan", type: "agent", agent: { provider: "claude-code", model: "sonnet", effort: "high", output: "plan", produces: "plan" } },
      { id: "approve", label: "Approve", type: "gate" },
      { id: "build", label: "Build", type: "agent", inputs: ["plan"], agent: { provider: "claude-code", output: "change-set", produces: "patch" } },
    ],
    edges: [{ from: "plan", to: "approve" }, { from: "approve", to: "build", when: "approved" }],
  };
  const { page, canvas } = await openItem(t, item);
  const plan = canvas.getByRole("group", { name: "Plan (Agent step)" });
  await plan.getByText("Claude Code · sonnet · High", { exact: true }).waitFor();
  assert.equal(await plan.getByText("plan", { exact: true }).count(), 0, "the output name matches its kind, so only the kind shows");
  const build = canvas.getByRole("group", { name: "Build (Agent step)" });
  await build.getByText("change-set", { exact: true }).waitFor();
  await build.getByText("Patch", { exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__edge-text").length === 1);
  const sizes = await page.evaluate(() => {
    const texts = [...document.querySelectorAll(".workflow-node *, .react-flow__edge-text")]
      .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()));
    return texts.map((element) => ({ text: element.textContent.trim().slice(0, 30), size: parseFloat(getComputedStyle(element).fontSize) }));
  });
  for (const { text, size } of sizes) assert.ok(size >= 14, `"${text}" is ${size}px`);
  assert.equal(Math.round((await plan.boundingBox()).width), 208, "cards are 13rem wide");
});

test("minimap steps stand out from the minimap at 3:1 in both themes", async (t) => {
  const { page } = await openEditor(t);
  await page.getByRole("button", { name: "Minimap" }).click();
  const minimap = page.getByRole("img", { name: "Minimap" });
  await minimap.waitFor();
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => { if (theme === "dark") document.documentElement.dataset.theme = "dark"; }, theme);
    const contrast = await page.locator(".react-flow__minimap-node").first().evaluate((node) => {
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const luminance = (color) => {
        context.fillStyle = "white"; context.fillRect(0, 0, 1, 1);
        context.fillStyle = color; context.fillRect(0, 0, 1, 1);
        const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3), (byte) => {
          const channel = byte / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const fill = luminance(getComputedStyle(node).fill);
      const ground = luminance(getComputedStyle(node.closest(".react-flow__minimap")).backgroundColor);
      return (Math.max(fill, ground) + 0.05) / (Math.min(fill, ground) + 0.05);
    });
    assert.ok(contrast >= 3, `${theme}: ${contrast.toFixed(2)}:1`);
  }
  const box = await page.locator(".react-flow__minimap svg").boundingBox();
  assert.deepEqual([Math.round(box.width), Math.round(box.height)], [160, 100]);
});

test("the editor header says what agents get instead of repeating the list's disclaimer", async (t) => {
  const { page } = await openEditor(t);
  await page.getByText("Agents get v1 until a draft is approved.", { exact: true }).waitFor();
  assert.equal(await page.getByText("This screen doesn’t start agent sessions.").count(), 0);
  const review = await openConsole(t, identityFixture({ route: workflowApi() }), { initialHash: editorHash("workflow:pr-review"), viewport: wide });
  await review.getByText("Agents get v1. Draft v2 is waiting for review.", { exact: true }).waitFor();
  const badges = review.locator(".detail-badges [data-slot=badge]");
  assert.deepEqual(await badges.allInnerTexts(), ["Approved v1", "Draft v2 · in review"]);
});

test("the canvas fades at the edge when steps run past it", async (t) => {
  const { canvas } = await openEditor(t, { viewport: { width: 1280, height: 1000 } });
  assert.equal(await canvas.getAttribute("data-overflow-end"), null, "nothing runs past the right edge");
  const ids = Array.from({ length: 12 }, (_, i) => `step-${i + 1}`);
  const long = await openItem(t, {
    kind: "workflow", id: "long-row", name: "Long row",
    steps: ids.map((id, i) => step(id, i === 0 ? "Build" : `Step ${i + 1}`, "claude-code")),
    edges: ids.slice(1).map((id, i) => ({ from: ids[i], to: id })),
  });
  await long.canvas.and(long.page.locator("[data-overflow-end]")).waitFor();
});

for (const viewport of [{ width: 1280, height: 900 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
  test(`at ${viewport.width}×${viewport.height} the canvas reaches the window's bottom, the page doesn't scroll and validation sits in the toolbar`, async (t) => {
    const { page, canvas } = await openEditor(t, { viewport });
    const dock = page.getByRole("toolbar", { name: "Workflow actions" });
    await dock.getByRole("region", { name: "Validation" }).getByText("No problems found.", { exact: true }).waitFor();
    const box = await canvas.boundingBox();
    const gap = viewport.height - (box.y + box.height);
    assert.ok(gap >= 0 && gap <= 32, `the canvas ends ${gap}px above the window's bottom`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 0, "the page doesn't scroll");
  });
}

/** The editor's Full screen switch, whichever way it is set. */
const fullScreenButton = (page) => page.getByRole("toolbar", { name: "Workflow actions" }).getByRole("button", { name: /^(Exit )?full screen$/iu });
const isFullScreen = async (page) => (await fullScreenButton(page).getAttribute("aria-pressed")) === "true";

test("Full screen hides the navigation and page heading, and the canvas fills the window", async (t) => {
  const { page, canvas } = await openEditor(t);
  const button = fullScreenButton(page);
  assert.equal(await button.getAttribute("aria-pressed"), "false");
  assert.equal(await button.getAttribute("aria-label"), "Full screen");
  const heading = page.getByRole("heading", { level: 1, name: "Release train" });
  await heading.waitFor();
  await button.click();
  await page.waitForFunction((element) => element.getAttribute("aria-pressed") === "true", await button.elementHandle());
  assert.equal(await button.getAttribute("aria-label"), "Exit full screen");
  await page.getByRole("navigation", { name: "Workspace" }).waitFor({ state: "hidden" });
  await heading.waitFor({ state: "hidden" });
  await page.getByRole("region", { name: "Validation" }).getByText("No problems found.", { exact: true }).waitFor();
  const box = await canvas.boundingBox();
  const cover = (box.width * box.height) / (1440 * 900);
  assert.ok(cover >= 0.95, `the canvas covers ${Math.round(cover * 100)}% of the window`);
  // The toolbar stays on top of the canvas, and the opening view keeps every step clear of it.
  await page.waitForFunction(() => {
    const dock = document.querySelector(".workflow-actions").getBoundingClientRect();
    const steps = [...document.querySelectorAll(".react-flow__node")].map((node) => node.getBoundingClientRect());
    return steps.length === 3 && steps.every((step) => step.top >= dock.bottom && step.bottom <= innerHeight);
  }, undefined, { timeout: 2500 });
  await button.click();
  await page.getByRole("navigation", { name: "Workspace" }).waitFor();
  await heading.waitFor();
  assert.equal(await button.getAttribute("aria-pressed"), "false");
});

test("F turns full screen on and off, except while typing, where it types an F", async (t) => {
  const { page, canvas } = await openEditor(t);
  await canvas.getByRole("group", { name: "Build (Agent step)" }).focus();
  await page.keyboard.press("f");
  await page.getByRole("navigation", { name: "Workspace" }).waitFor({ state: "hidden" });
  assert.equal(await isFullScreen(page), true);
  await page.keyboard.press("Shift+F");
  await page.getByRole("navigation", { name: "Workspace" }).waitFor();
  assert.equal(await isFullScreen(page), false);
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  const label = inspector.getByRole("textbox", { name: "Label", exact: true });
  await label.fill("Build ");
  await label.press("Shift+F");
  await label.press("f");
  assert.equal(await label.inputValue(), "Build Ff");
  assert.equal(await isFullScreen(page), false, "typing F in a field doesn't switch the view");
});

test("in full screen Escape closes the step drawer first, then leaves full screen", async (t) => {
  const { page, canvas } = await openEditor(t);
  await fullScreenButton(page).click();
  await page.getByRole("navigation", { name: "Workspace" }).waitFor({ state: "hidden" });
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await page.keyboard.press("Escape");
  await inspector.waitFor({ state: "hidden" });
  assert.equal(await isFullScreen(page), true, "the first Escape only closes the drawer");
  await page.keyboard.press("Escape");
  await page.getByRole("navigation", { name: "Workspace" }).waitFor();
  assert.equal(await isFullScreen(page), false);
});

test("the command palette, dialogs and toasts show over the canvas in full screen", async (t) => {
  const { page, canvas } = await openDraft(t, featureDelivery());
  await fullScreenButton(page).click();
  await page.getByRole("navigation", { name: "Workspace" }).waitFor({ state: "hidden" });
  /** True when the middle of `locator` is its own, not covered by the canvas. */
  const onTop = (locator) => locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  });
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Commands" });
  await palette.waitFor();
  assert.equal(await onTop(palette), true, "the command palette is on top");
  await page.keyboard.press("Escape");
  await palette.waitFor({ state: "detached" });
  assert.equal(await isFullScreen(page), true, "Escape closed the palette, not full screen");
  await canvas.click({ position: { x: 600, y: 400 } });
  await page.keyboard.press("?");
  const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await sheet.waitFor();
  assert.equal(await onTop(sheet), true, "the shortcut sheet is on top");
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  assert.equal(await isFullScreen(page), true);
  const inspector = await inspectStep(page, canvas, "Build (Agent step)", "Build");
  await inspector.getByRole("textbox", { name: "Label", exact: true }).fill("Build it");
  await page.keyboard.press("ControlOrMeta+s");
  const toast = toasts(page).getByText("Draft v2 saved", { exact: true });
  await toast.waitFor();
  assert.equal(await onTop(toast), true, "the toast is on top");
  assert.equal(await isFullScreen(page), true);
});

/** Steps the minimap or the view controls lie over, by name. */
const coveredSteps = (page) => page.evaluate(() => {
  const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const over = [".react-flow__minimap", ".workflow-view-controls"].map((selector) => document.querySelector(selector)?.getBoundingClientRect()).filter(Boolean);
  return [...document.querySelectorAll(".react-flow__node")].filter((node) => over.some((box) => hit(node.getBoundingClientRect(), box)))
    .map((node) => node.getAttribute("aria-label"));
});

test("with the minimap switched on, a tall workflow opens fitted clear of it", async (t) => {
  // Three rows of three: it fits at a readable zoom, so its bottom row lies along the bottom of the view.
  const ids = ["build", "b", "c", "d", "e", "f", "g", "h", "i"];
  const item = {
    kind: "workflow", id: "grid", name: "Grid",
    steps: ids.map((id, i) => step(id, i === 0 ? "Build" : `Step ${id.toUpperCase()}`, "claude-code")),
    edges: ids.slice(1).map((id, i) => ({ from: ids[i], to: id })),
    layout: Object.fromEntries(ids.map((id, i) => [id, { x: (i % 3) * 240, y: Math.floor(i / 3) * 160 }])),
  };
  const { page } = await openItem(t, item, { width: 1280, height: 900 });
  await page.evaluate(() => localStorage.setItem("muster.workflow-minimap", "shown"));
  await page.reload();
  await page.getByRole("img", { name: "Minimap" }).waitFor();
  await page.waitForFunction(() => document.querySelector(".react-flow__viewport")?.style.transform !== "translate(0px, 0px) scale(1)");
  const zoom = await zoomOf(page);
  assert.ok(zoom >= 0.85 && zoom <= 1, `it opens readable: ${zoom}`);
  assert.deepEqual(await coveredSteps(page), [], "no step is under the minimap or the view controls");
});

test("after the opening fit at 1280 the minimap and view controls cover no step", async (t) => {
  // The preview's sample workflow, laid out in one row with a loop back from Review, too wide to fit at 1280.
  const item = {
    kind: "workflow", id: "sample-delivery", name: "Sample delivery",
    steps: [
      { id: "plan", label: "Plan", type: "agent", agent: { provider: "claude-code", model: "sonnet", effort: "high", output: "plan", produces: "plan" } },
      { id: "approve-plan", label: "Approve plan", type: "gate", inputs: ["plan"] },
      { id: "implement", label: "Build", type: "agent", inputs: ["plan"], agent: { provider: "claude-code", model: "sonnet", output: "patch", produces: "patch" } },
      { id: "checks", label: "Run checks", type: "check", inputs: ["patch"] },
      { id: "review", label: "Review", type: "gate", inputs: ["patch"] },
      { id: "open-pr", label: "Open pull request", type: "agent", inputs: ["patch"], agent: { provider: "claude-code", model: "sonnet", effort: "medium",
        skills: ["create-pr"], templates: ["pr-description"], output: "pull-request", produces: "pull-request" } },
    ],
    edges: [{ from: "plan", to: "approve-plan" }, { from: "approve-plan", to: "implement", when: "approved" }, { from: "implement", to: "checks" },
      { from: "checks", to: "review", when: "passed" }, { from: "review", to: "implement", when: "changes_requested", max_rounds: 3 },
      { from: "review", to: "open-pr", when: "approved" }],
    layout: Object.fromEntries(["plan", "approve-plan", "implement", "checks", "review", "open-pr"].map((id, i) => [id, { x: i * 240, y: 0 }])),
  };
  const { page, canvas } = await openItem(t, item, { width: 1280, height: 900 });
  const minimap = page.getByRole("img", { name: "Minimap" });
  await minimap.waitFor();
  assert.deepEqual(await coveredSteps(page), [], "no step is under the minimap or the view controls");
  const first = await canvas.getByRole("group", { name: "Plan (Agent step)" }).boundingBox();
  const box = await canvas.boundingBox();
  assert.ok(first.x >= box.x && first.y >= box.y && first.y + first.height <= box.y + box.height, "the first step is in view");
});

test("the editor teaches that a selected step opens its settings, and the add button rests after the last step", async (t) => {
  const { page, canvas } = await openEditor(t);
  const hint = canvas.getByText("Select a step to edit it", { exact: true });
  await hint.waitFor();
  const build = canvas.getByRole("group", { name: "Build (Agent step)" });
  const drawer = page.getByRole("region", { name: "Step details" });
  // The first click only selects; the hint goes and the drawer stays closed.
  await build.click({ position: { x: 150, y: 40 } });
  await page.waitForFunction((element) => element.classList.contains("selected"), await build.elementHandle());
  await hint.waitFor({ state: "detached" });
  assert.equal(await drawer.isVisible(), false);
  // A second click on the body opens it, with focus on the step's own fields.
  await build.click({ position: { x: 150, y: 40 } });
  await drawer.getByRole("heading", { name: "Build", exact: true }).waitFor();
  const opacity = (name) => canvas.getByRole("button", { name }).evaluate((button) => getComputedStyle(button).opacity);
  const steps = await canvas.locator(".react-flow__node").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
  const last = steps.at(-1).replace(/ \(.*$/u, "");
  const first = steps[1].replace(/ \(.*$/u, "");
  assert.equal(await opacity(`Add a step after ${last}`), "1", "the add button after the last step is visible at rest");
  assert.equal(await opacity(`Add a step after ${first}`), "0", "an unselected step in the middle still reveals it on hover");
});

test("clicking a step's title or menu does not open its settings, and Workflow details focuses its heading", async (t) => {
  const { page, canvas } = await openEditor(t);
  const build = canvas.getByRole("group", { name: "Build (Agent step)" });
  await build.click({ position: { x: 150, y: 40 } });
  await page.waitForFunction((element) => element.classList.contains("selected"), await build.elementHandle());
  await build.getByRole("button", { name: "Actions for Build" }).click();
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("region", { name: "Step details" }).isVisible(), false);
  await page.getByRole("button", { name: "Workflow details" }).click();
  const inspector = page.getByRole("region", { name: "Workflow details" });
  await inspector.getByRole("heading", { name: "Workflow details", exact: true }).waitFor();
  assert.equal(await inspector.getByText("To edit a step", { exact: false }).count(), 0);
  const heading = await inspector.getByRole("heading", { name: "Workflow details", exact: true }).elementHandle();
  await page.waitForFunction((element) => element === document.activeElement, heading);
});

test("providers filter from Add filter, match any selected provider, and each shows as a chip that removes it", async (t) => {
  const page = await openConsole(t, identityFixture({ route: workflowApi() }), { initialHash: "#/workflows" });
  await rowFor(page, "Pull request review").getByText("In review").waitFor();
  await rowFor(page, "Release train").waitFor();
  const rows = page.getByRole("list", { name: "Workflows" }).getByRole("listitem");
  assert.equal(await page.getByRole("checkbox", { name: "Claude Code", exact: true }).count(), 0, "no provider checkboxes at rest");
  await page.getByRole("button", { name: "Add filter", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Add filter", exact: true });
  await picker.getByRole("checkbox", { name: "GitHub Copilot CLI", exact: true }).check();
  // The list follows each tick at once; there is nothing to apply.
  await rowFor(page, "Release train").waitFor({ state: "detached" });
  assert.equal(await rows.count(), 1);
  // Adding Claude Code keeps the Copilot row and brings in the Claude row: any of the selected, not all.
  await picker.getByRole("checkbox", { name: "Claude Code", exact: true }).check();
  await rowFor(page, "Release train").waitFor();
  assert.equal(await rows.count(), 2);
  await page.keyboard.press("Escape");
  await picker.waitFor({ state: "hidden" });
  const chips = page.getByRole("list", { name: "Provider filters", exact: true });
  assert.deepEqual(await chips.getByRole("button").allInnerTexts(), ["GitHub Copilot CLI", "Claude Code"]);
  await page.getByRole("button", { name: "Remove Claude Code filter", exact: true }).click();
  await rowFor(page, "Release train").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Remove GitHub Copilot CLI filter", exact: true }).click();
  await rowFor(page, "Release train").waitFor();
  assert.equal(await rows.count(), 2);
  assert.equal(await chips.count(), 0);
});
