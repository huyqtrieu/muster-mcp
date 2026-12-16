import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { review, submit } from "../test-support/changes.mjs";
import { read } from "../test-support/http.mjs";
import { command, itemPath, keyFor, rule, save, skill, template, workflow } from "../test-support/items.mjs";

const postgres = process.env.STD_AUTHORING_BACKEND === "postgres";
const { backend } = postgres
  ? await import("../../server/test-support/harness.mjs")
  : await import("../test-support/harness.mjs");

test("a local persona signs in and reads its current membership", async (t) => {
  const api = await backend(t);
  const anonymous = await read(await api.request("/api/me"), 401);
  assert.equal(anonymous.devSignIn, true, JSON.stringify(anonymous));

  const member = await api.signIn("member");
  assert.match(member.setCookie, /;\s*HttpOnly\b/i);
  assert.match(member.setCookie, /;\s*SameSite=(Strict|Lax)\b/i);
  assert.deepEqual(member.identity, { email: "member@example.test", role: "member" });
  assert.deepEqual(await read(await api.request("/api/me", member)), {
    ...member.identity, demo: true, ...(postgres ? { classificationEnabled: true } : {}),
  });
});

test("only an admin changes lower membership; disabled sessions stay revoked", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const maintainer = await api.signIn("maintainer");
  const admin = await api.signIn("admin");
  await read(await api.request("/api/members", member), 403);
  await read(await api.request("/api/members", maintainer), 403);
  const { members } = await read(await api.request("/api/members", admin));
  assert.equal(members.length, 3);

  const patch = (person, email, role, disabled) => api.request(`/api/members/${encodeURIComponent(email)}`, {
    ...person, method: "PATCH", json: { role, disabled },
  });
  await read(await patch(maintainer, member.identity.email, "member", true), 403);
  await read(await patch(admin, admin.identity.email, "member", true), 403);
  await read(await patch(admin, member.identity.email, "maintainer", false));
  assert.equal((await read(await api.request("/api/me", member))).role, "maintainer");
  await read(await patch(admin, member.identity.email, "member", true));
  await read(await api.request("/api/me", member), 401);
  await read(await api.request("/api/dev/session", { method: "POST", json: { persona: "member" } }), 401);
  await read(await patch(admin, member.identity.email, "member", false));
  await read(await api.request("/api/me", member), 401);
  assert.equal((await api.signIn("member")).identity.role, "member");
});

test("local sign-out revokes the cookie even if replayed", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const logout = await fetch(new URL("/api/dev/session", api.url), {
    method: "DELETE", headers: { Cookie: member.cookie, Origin: api.url.origin, "Content-Type": "application/json" },
  });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0\b/);
  await read(await api.request("/api/me", member), 401);
});

test("demo sessions are ignored outside the enabled loopback mode", async (t) => {
  const api = await backend(t);
  const admin = await api.signIn("admin");
  const base = "https://not-loopback.example.test";
  const nonlocal = await read(await api.request("/api/me", { ...admin, base }), 401);
  assert.equal(nonlocal.devSignIn, false);
  for (const method of ["POST", "DELETE"]) {
    await read(await api.request("/api/dev/session", {
      ...admin, method, base, origin: base, json: { persona: "admin" },
    }), 404);
  }

  const disabled = await backend(t, { enabled: false });
  const unauthorized = await read(await disabled.request("/api/me", {
    ...admin,
    headers: { "Cf-Access-Jwt-Assertion": "not-a-signed-jwt", "Cf-Access-Authenticated-User-Email": admin.identity.email },
  }), 401);
  assert.equal(unauthorized.devSignIn, false);
  await read(await disabled.request("/api/dev/session", { method: "POST", json: { persona: "admin" } }), 404);
});

test("demo sign-in rejects mutations without the exact origin, JSON media type and fixed persona", async (t) => {
  const api = await backend(t);
  const signIn = { method: "POST", json: { persona: "admin" } };
  await read(await api.request("/api/dev/session", { ...signIn, origin: "http://127.0.0.1:9999" }), 403);
  await read(await api.request("/api/dev/session", { ...signIn, origin: "" }), 403);
  await read(await api.request("/api/dev/session", { ...signIn, headers: { "Content-Type": "text/plain" } }), 415);
  await read(await api.request("/api/dev/session", { ...signIn, json: { persona: "someone@example.test" } }), 422);
  await read(await api.request("/api/dev/session", { ...signIn, json: { persona: "admin", role: "admin" } }), 422);
  await read(await api.request("/api/dev/session", { ...signIn, json: { persona: "x".repeat(1024) } }), 413);
});

test("Rule drafts use a single encoded key and competing saves leave one immutable version per successful edit", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const item = rule("api/cursor-pagination");
  const { key, draft, warnings } = await read(await save(api, member, item));
  assert.equal(key, keyFor(item));
  assert.equal(draft.version, 1);
  assert.deepEqual(draft.item, item);
  assert.equal(draft.author, member.identity.email);
  assert.match(draft.etag, /^"[^"]+"$/);
  assert.match(draft.digest, /^[0-9a-f]{12}$/);
  assert.equal(new Date(draft.createdAt).toISOString(), draft.createdAt);
  assert.deepEqual(warnings, []);
  await read(await save(api, member, item), 412);
  await read(await save(api, member, item, ""), 412);
  await read(await save(api, member, rule("different"), draft.etag, key), 422);

  const competing = await Promise.all([
    save(api, member, { ...item, body: "A new body." }, draft.etag),
    save(api, member, { ...item, body: "A different new body." }, draft.etag),
  ]);
  assert.deepEqual(competing.map((response) => response.status).sort(), [200, 412]);
  const winner = competing.find((response) => response.status === 200);
  const { draft: latest } = await read(winner);
  assert.equal(latest.version, 2);
  assert.notEqual(latest.etag, draft.etag);
  assert.notEqual(latest.digest, draft.digest);

  const detail = await read(await api.request(itemPath(key), member));
  assert.deepEqual(detail.draft, latest);
  assert.equal(detail.approved, null);
  assert.deepEqual(detail.versions.map(({ version }) => version), [2, 1]);
  const { etag: _etag, ...original } = draft;
  assert.deepEqual(await read(await api.request(`${itemPath(key)}/versions/1`, member)), original);
  await read(await api.request(`${itemPath(key)}/versions/3`, member), 404);
  assert.deepEqual(await read(await api.request("/api/items?kind=rule&q=CURSOR", member)), {
    items: [{ key, kind: "rule", id: item.id, draftVersion: 2, approvedVersion: null, etag: latest.etag, draftAuthor: member.identity.email, inReview: false, summary: item.summary }],
    next: null,
  });
  await assert.rejects(() => api.deleteVersion(key), /immutable/);
});

test("drafts share a canonical identity for equivalent Rule IDs", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const nfd = rule("team/cafe\u0301");
  const nfc = rule("team/caf\u00e9");
  const { key, draft } = await read(await save(api, member, nfd));
  assert.equal(key, keyFor(nfc));
  assert.deepEqual(draft.item, nfc);
  assert.equal((await read(await api.request(itemPath(keyFor(nfd)), member))).key, key);
  await read(await save(api, member, nfc), 412);
  const change = await read(await submit(api, member, [{ key: keyFor(nfd), etag: draft.etag }]), 201);
  assert.equal(change.items[0].key, key);
  const { items } = await read(await api.request("/api/items", member));
  assert.deepEqual(items.map((item) => item.key), [key]);
  const following = await read(await save(api, member, rule("team/later")));
  const after = await read(await api.request(`/api/items?after=${encodeURIComponent(keyFor(nfd))}`, member));
  assert.deepEqual(after.items.map((item) => item.key), [following.key]);
});

test("the authoring catalog finds Rules by latest Summary or ID before paging", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  if (postgres) {
    const admin = await api.signIn("admin");
    for (const [facet, value] of [["stacks", "nestjs"], ["roles", "reviewer"], ["roles", "coder"]]) {
      await read(await api.request("/api/classification/labels", { ...admin, method: "POST", json: { facet, value } }), 201);
    }
  }
  const classification = { stacks: ["nestjs"], roles: ["reviewer"] };
  const matchingFacets = postgres ? { classification } : {};
  const summary = "Check retry windows for Café?";
  const ids = ["guide/entry-00-café-ος",
    ...Array.from({ length: 50 }, (_, index) => `guide/entry-${String(index + 1).padStart(2, "0")}`)];
  const catalogSummary = (id) => `${summary} ${id === ids[0] ? "ος Straße" : "ΟΣ Straẞe"}`;
  const latest = (id) => ({ ...rule(id), ...matchingFacets, summary: catalogSummary(id) });
  const firstDraft = await read(await save(api, member, { ...latest(ids[0]), summary: "Old guidance" }));
  await read(await save(api, member, latest(ids[0]), firstDraft.draft.etag));
  await Promise.all(ids.slice(1).map(async (id) => read(await save(api, member, latest(id)))));
  // Matching keys straddle a long run of nonmatches within the same Kind and classification.
  await Promise.all(Array.from({ length: 110 }, async (_, index) => {
    const id = `guide/entry-49-gap-${String(index).padStart(3, "0")}`;
    await read(await save(api, member, { ...rule(id), ...matchingFacets }));
  }));
  await read(await save(api, member, { ...rule("guide/entry-51"), ...matchingFacets }));

  await read(await save(api, member, { ...rule("archive/body-only", summary), ...matchingFacets }));
  await read(await save(api, member, { kind: "stack", id: "retry-jobs", detect: [{ file: "package.json" }] }));
  await read(await save(api, member, {
    kind: "kit", id: "recovery", name: "Recovery", description: "Local examples", summary, when: {}, files: [],
  }));
  if (postgres) {
    await read(await save(api, member, {
      ...latest("archive/wrong-role"), classification: { ...classification, roles: ["coder"] },
    }));
  }

  const list = async (filters) => read(await api.request(`/api/items?${new URLSearchParams(filters)}`, member));
  const filters = { kind: "rule", q: "  wINdOwS for CAFÉ?  ", ...(postgres ? { stacks: "NestJS", roles: "reviewer" } : {}) };
  const first = await list(filters);
  assert.deepEqual(first.items.map(({ id }) => id), ids.slice(0, 50));
  assert.ok(first.items.every((item) => item.summary === catalogSummary(item.id) && !("body" in item) && !("item" in item)));
  assert.equal(first.next, "rule:guide/entry-49");
  const last = await list({ ...filters, after: first.next });
  assert.deepEqual(last.items.map(({ id, summary }) => ({ id, summary })),
    [{ id: "guide/entry-50", summary: catalogSummary("guide/entry-50") }]);
  assert.equal(last.next, null);

  for (const q of ["CAFÉ? ΟΣ", "café? ος"]) {
    const greek = { ...filters, q };
    const page = await list(greek);
    assert.deepEqual(page, first);
    assert.deepEqual(await list({ ...greek, after: page.next }), last);
  }
  const byId = await list({ q: "ENTRY-00-CAFÉ-ΟΣ" });
  assert.deepEqual(byId.items.map(({ key, summary }) => ({ key, summary })), [{ key: firstDraft.key, summary: catalogSummary(ids[0]) }]);
  assert.deepEqual(await list({ q: "old guidance" }), { items: [], next: null });
  assert.deepEqual(await list({ kind: "rule", q: "retry-jobs" }), { items: [], next: null });
  assert.deepEqual(await list({ kind: "kit", q: "retry" }), { items: [], next: null });
  assert.deepEqual((await list({ q: "RECOVERY" })).items.map(({ key, summary }) => ({ key, summary })),
    [{ key: "kit:recovery", summary: null }]);

  await read(await save(api, member, rule("archive/escaped-spelling", "Straße")));
  for (const q of ["straße", "STRAẞE"]) {
    const spelling = { ...filters, q };
    const page = await list(spelling);
    assert.deepEqual(page, first);
    assert.deepEqual(await list({ ...spelling, after: page.next }), last);
  }
  assert.deepEqual(await list({ q: "strasse" }), { items: [], next: null });
});

test("the authoring catalog lists and searches escaped Rule Summaries without decoding other fields", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const summary = 'Compare "encoded"\\text\tseparately';
  const items = [
    { ...rule("guide/null-byte", "Keep \u0000 as authored."), summary: `${summary}\u0000` },
    { ...rule("guide/unpaired-unit", "Keep \uD800 as authored."), summary: `${summary}\uD800` },
  ];
  for (const item of items) {
    item.when.paths = ['src/"summary":*.ts'];
    const saved = await read(await save(api, member, item));
    const immutable = await read(await api.request(`${itemPath(saved.key)}/versions/1`, member));
    assert.deepEqual(immutable.item, item);
    assert.equal(immutable.digest, saved.draft.digest);
  }
  const expected = items.map((item) => ({ key: keyFor(item), summary: item.summary }));
  for (const filters of [{ kind: "rule" }, { kind: "rule", q: '"ENCODED"\\text\tseparately' }]) {
    const { items, next } = await read(await api.request(`/api/items?${new URLSearchParams(filters)}`, member));
    assert.deepEqual(items.map(({ key, summary }) => ({ key, summary })), expected);
    assert.equal(next, null);
  }
});

test("Agent Profile draft versions preserve Claude Code effort and reject unknown levels", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const profile = {
    kind: "agent", id: "reviewer", instructions: "Review boundaries.", done: [], rules: [], kits: [],
    brief_cap: 6000, skip: false, native: { description: "Review changes.", model: "sonnet", effort: "medium" },
  };
  const { key, draft } = await read(await save(api, member, profile));
  assert.deepEqual(draft.item.native, profile.native);
  await read(await save(api, member, { ...profile, native: { ...profile.native, effort: "unlimited" } }, draft.etag), 422);
  const { draft: next } = await read(await save(api, member, {
    ...profile, native: { ...profile.native, effort: "high" },
  }, draft.etag));
  assert.equal(next.item.native.effort, "high");
  assert.notEqual(next.digest, draft.digest);
  assert.equal((await read(await api.request(`${itemPath(key)}/versions/1`, member))).item.native.effort, "medium");
});

test("authored Kit metadata describes the exact UTF-8 bytes saved in history", async (t) => {
  const api = await backend(t);
  const maintainer = await api.signIn("maintainer");
  const body = "const value = 'e\u0301'  \r\n";
  const file = {
    path: "snippets/demo.ts", body, bytes: 23,
    sha256: createHash("sha256").update(body).digest("hex"),
  };
  const item = { kind: "kit", id: "demo", name: "Demo", description: "", summary: "Demo", when: {}, files: [file] };
  const badHash = { ...file, sha256: createHash("sha256").update(body.normalize("NFC")).digest("hex") };
  const invalid = await read(await save(api, maintainer, { ...item, files: [badHash] }), 422);
  assert.ok(invalid.diagnostics.some(({ field }) => field === "files.0.sha256"));
  await read(await save(api, maintainer, { ...item, files: [{ ...file, bytes: 22 }] }), 422);
  await read(await save(api, maintainer, { ...item, files: [file, file] }), 422);
  const { draft } = await read(await save(api, maintainer, item));
  assert.deepEqual(draft.item, item);
  const stored = await read(await api.request(`${itemPath(keyFor(item))}/versions/1`, maintainer));
  assert.equal(stored.item.files[0].body, body);
});

test("save rejects shared schema and lint errors without requiring a compiled corpus", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const item = rule("shapes/demo", "x".repeat(1201));
  const invalid = await read(await save(api, member, item), 422);
  assert.ok(invalid.diagnostics.some(({ code }) => code === "rule_body_limit"));
  await read(await save(api, member, { ...item, body: "bad\u202Etext" }), 422);
  await read(await save(api, member, { ...item, body: "valid", unexpected: "reject" }), 422);
  const { draft, warnings } = await read(await save(api, member, {
    ...item, body: "Valid.", keywords: ["pager"], tasks: ["not-yet-defined"],
  }));
  assert.equal(draft.version, 1);
  assert.ok(warnings.some(({ code }) => code === "must_keyword_gate"));
});

test("migration keeps existing items and accepts workflow", async (t) => {
  // D1 names migrations by file, TypeORM by class.
  const api = await backend(t, { withheldMigration: postgres ? "WorkflowKind1797200000000" : "workflow_kind" });
  const [member, maintainer] = await Promise.all(["member", "maintainer"].map(api.signIn));
  const first = await read(await save(api, member, rule("team/kept")));
  const approval = await read(await submit(api, member, [{ key: first.key, etag: first.draft.etag }]), 201);
  await read(await review(api, maintainer, approval.id, "approve"));
  const { draft } = await read(await save(api, member, rule("team/kept", "A pending edit."), first.draft.etag));
  const open = await read(await submit(api, member, [{ key: first.key, etag: draft.etag }]), 201);
  const flow = workflow("team/delivery");
  // The earlier schema refuses the workflow kind.
  assert.equal((await save(api, member, flow)).status, 500);
  const snapshot = async () => ({
    rule: await read(await api.request(itemPath(first.key), member)),
    change: await read(await api.request(`/api/changes/${open.id}`, member)),
    items: await read(await api.request("/api/items", member)),
  });
  const before = await snapshot();
  assert.equal(before.rule.approved.version, 1);
  assert.equal(before.rule.review.changeId, open.id);

  await api.applyWithheldMigration();
  assert.deepEqual(await snapshot(), before);
  const saved = await read(await save(api, member, flow));
  assert.equal(saved.key, "workflow:team/delivery");
  assert.deepEqual(saved.draft.item, flow);
  const change = await read(await submit(api, member, [{ key: saved.key, etag: saved.draft.etag }]), 201);
  await read(await review(api, maintainer, change.id, "approve"));
  assert.deepEqual((await read(await api.request(itemPath(saved.key), member))).approved.item, flow);
  const after = await snapshot();
  assert.deepEqual(after.rule, before.rule);
  assert.deepEqual(after.change, before.change);
  assert.deepEqual(after.items.items.map(({ key }) => key), [first.key, saved.key]);
});

test("a Skill and a Template are saved, submitted and approved like other items", async (t) => {
  const api = await backend(t);
  const [member, maintainer] = await Promise.all(["member", "maintainer"].map(api.signIn));
  const items = [skill("create-pr"), template("pr-description")];
  const saved = [];
  for (const item of items) saved.push(await read(await save(api, member, item)));
  assert.deepEqual(saved.map(({ key }) => key), ["skill:create-pr", "template:pr-description"]);
  const change = await read(await submit(api, member, saved.map(({ key, draft }) => ({ key, etag: draft.etag }))), 201);
  await read(await review(api, maintainer, change.id, "approve"));
  for (const [index, item] of items.entries()) {
    const stored = await read(await api.request(itemPath(saved[index].key), member));
    assert.deepEqual(stored.approved.item, item);
    assert.equal(stored.approved.version, 1);
  }
});

test("a Command is saved, submitted and approved, and the kind needs its migration", async (t) => {
  const api = await backend(t, { withheldMigration: postgres ? "CommandKind1797400000000" : "command_kind" });
  const [member, maintainer] = await Promise.all(["member", "maintainer"].map(api.signIn));
  const item = command("review-pr");
  // The earlier schema refuses the command kind.
  assert.equal((await save(api, member, item)).status, 500);
  await api.applyWithheldMigration();
  const saved = await read(await save(api, member, item));
  assert.equal(saved.key, "command:review-pr");
  const change = await read(await submit(api, member, [{ key: saved.key, etag: saved.draft.etag }]), 201);
  await read(await review(api, maintainer, change.id, "approve"));
  const stored = await read(await api.request(itemPath(saved.key), member));
  assert.deepEqual(stored.approved.item, item);
  assert.equal(stored.approved.version, 1);
});

test("a draft save refuses a link to an ID no item in the workspace has, drafts included", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  // Drafts only: a link to an item that exists only as a draft is accepted, and delivery lists it until it is approved.
  for (const item of [rule("team/draft-rule"), template("pr-description"), skill("create-pr")]) await read(await save(api, member, item));
  const linking = { ...skill("ship-it"), rules: ["team/draft-rule", "team/gone"], templates: ["pr-description", "create-pr"] };
  const invalid = await read(await save(api, member, linking), 422);
  assert.equal(invalid.error, "invalid_item");
  assert.deepEqual(invalid.diagnostics.map(({ severity, code, field, message }) => [severity, code, field, message]), [
    ["error", "skill_rule_unknown", "rules.1", "No Rule team/gone in this workspace."],
    // A Skill with that ID is not a Template.
    ["error", "skill_template_unknown", "templates.1", "No Template create-pr in this workspace."],
  ]);
  await read(await api.request(itemPath(keyFor(linking)), member), 404);
  const command_ = { ...command("review-pr"), rules: ["team/missing"] };
  assert.deepEqual((await read(await save(api, member, command_), 422)).diagnostics.map(({ code }) => code), ["command_rule_unknown"]);
  const agent = {
    kind: "agent", id: "reviewer", rules: ["team/**"], kits: [], brief_cap: 5000, done: ["List the findings."], skip: false,
    instructions: "Review the change.", skills: ["create-pr", "ship-it"], templates: ["pr-description"],
  };
  assert.deepEqual((await read(await save(api, member, agent), 422)).diagnostics.map(({ code, field }) => [code, field]), [
    ["agent_skill_unknown", "skills.1"],
  ]);
  const saved = await read(await save(api, member, { ...linking, rules: ["team/draft-rule"], templates: ["pr-description"] }));
  assert.deepEqual(saved.warnings, []);
  assert.deepEqual((await read(await save(api, member, { ...agent, skills: ["create-pr", "ship-it"] }))).warnings, []);
});

test("used by lists the Skills, Commands and Agent Profiles whose approved version or draft links an item", async (t) => {
  const api = await backend(t);
  const [member, maintainer] = await Promise.all(["member", "maintainer"].map(api.signIn));
  const usedBy = async (key, identity = member, status = 200) => read(await api.request(`${itemPath(key)}/used-by`, identity), status);
  const approve = async (saved) => {
    const change = await read(await submit(api, member, saved.map(({ key, draft }) => ({ key, etag: draft.etag }))), 201);
    await read(await review(api, maintainer, change.id, "approve"));
  };
  const base = [rule("team/paging"), rule("team/other"), template("pr-description")];
  const stored = [];
  for (const item of base) stored.push(await read(await save(api, member, item)));
  const createPr = { ...skill("create-pr"), rules: ["team/paging"], templates: ["pr-description"] };
  // Mentions the ID as text without linking it.
  const mentions = { ...skill("mentions"), description: "team/paging", rules: ["team/other"] };
  const reviewPr = command("review-pr");
  const agent = {
    kind: "agent", id: "reviewer", rules: ["team/**"], kits: [], brief_cap: 5000, done: ["List the findings."], skip: false,
    instructions: "Review the change.", skills: ["create-pr"], templates: ["pr-description"],
  };
  for (const item of [createPr, mentions, reviewPr]) stored.push(await read(await save(api, member, item)));
  await approve(stored);
  stored.push(await read(await save(api, member, agent)));
  assert.deepEqual(await usedBy("rule:team/paging"), { key: "rule:team/paging", usedBy: [
    { key: "skill:create-pr", kind: "skill", id: "create-pr", in: "approved", approvedVersion: 1, draftVersion: 1, title: "Create a pull request" },
  ] });

  // A draft that adds the link, a draft that keeps it and a draft that drops it.
  const reviewDraft = await read(await save(api, member, { ...reviewPr, rules: ["team/paging"] }, stored[5].draft.etag));
  await read(await save(api, member, { ...createPr, name: "Open a pull request" }, stored[3].draft.etag));
  await read(await save(api, member, { ...mentions, rules: ["team/other"], templates: [] }, stored[4].draft.etag));
  assert.deepEqual((await usedBy("rule:team/paging")).usedBy, [
    { key: "command:review-pr", kind: "command", id: "review-pr", in: "draft", approvedVersion: 1, draftVersion: 2, title: "Review a pull request" },
    { key: "skill:create-pr", kind: "skill", id: "create-pr", in: "both", approvedVersion: 1, draftVersion: 2, title: "Create a pull request" },
  ]);
  await read(await save(api, member, { ...createPr, rules: ["team/other"] }, (await read(await api.request(itemPath("skill:create-pr"), member))).draft.etag));
  assert.deepEqual((await usedBy("rule:team/paging")).usedBy.map((entry) => [entry.key, entry.in, entry.draftVersion]),
    [["command:review-pr", "draft", 2], ["skill:create-pr", "approved", 3]]);
  assert.equal(reviewDraft.draft.version, 2);

  // A Template is used by Skills, Commands and Agent Profiles; a Skill by Agent Profiles; other kinds by nothing.
  assert.deepEqual((await usedBy("template:pr-description")).usedBy.map((entry) => [entry.key, entry.in, entry.title]),
    [["agent:reviewer", "draft", null], ["skill:create-pr", "both", "Create a pull request"]]);
  assert.deepEqual((await usedBy("skill:create-pr", maintainer)).usedBy.map(({ key }) => key), ["agent:reviewer"]);
  assert.deepEqual(await usedBy("agent:reviewer"), { key: "agent:reviewer", usedBy: [] });
  await usedBy("rule:team/gone", member, 404);
  assert.equal((await api.request(`${itemPath("rule:team/paging")}/used-by`)).status, 401);
});

test("a workflow draft with an invalid graph is rejected", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const flow = workflow("team/unbounded");
  delete flow.edges[2].max_rounds;
  const invalid = await read(await save(api, member, flow), 422);
  assert.equal(invalid.error, "invalid_item");
  assert.deepEqual(invalid.diagnostics.map(({ code, field }) => [code, field]), [["workflow_unbounded_loop", "edges.2"]]);
  await read(await api.request(itemPath(keyFor(flow)), member), 404);
});

test("the approved standards endpoint returns approved versions only, in pages", async (t) => {
  const api = await backend(t);
  const [member, maintainer] = await Promise.all(["member", "maintainer"].map(api.signIn));
  const anonymousItems = (await api.request("/api/items")).status;
  assert.equal(anonymousItems, 401);
  assert.equal((await api.request("/api/standards/approved")).status, 401);

  const approve = async (items) => {
    const saved = [];
    for (const item of items) saved.push(await read(await save(api, member, item)));
    const change = await read(await submit(api, member, saved.map(({ key, draft }) => ({ key, etag: draft.etag }))), 201);
    await read(await review(api, maintainer, change.id, "approve"));
    return saved;
  };
  const first = rule("docs/first");
  const [{ draft }] = await approve([first]);
  await read(await save(api, member, { ...first, body: "An unapproved draft." }, draft.etag));
  await read(await save(api, member, rule("docs/draft-only")));
  const one = await read(await api.request("/api/standards/approved", member));
  assert.deepEqual(one.items.map(({ key, version, item }) => [key, version, item]), [["rule:docs/first", 1, first]]);
  assert.equal(one.next, null);
  assert.match(one.catalog, /^[0-9a-f]{64}$/);

  const rest = Array.from({ length: 50 }, (_, index) => rule(`docs/bulk-${String(index).padStart(2, "0")}`));
  await approve(rest);
  const seen = [];
  let after = "";
  let pages = 0;
  let catalog;
  do {
    const page = await read(await api.request(`/api/standards/approved?after=${encodeURIComponent(after)}`, member));
    seen.push(...page.items.map(({ key }) => key));
    catalog = page.catalog;
    after = page.next ?? null;
    pages += 1;
  } while (after !== null);
  assert.ok(pages > 1);
  assert.deepEqual(seen, ["rule:docs/first", ...rest.map(keyFor)].sort());
  assert.notEqual(catalog, one.catalog);
});

test("catalog rows say who wrote the draft and whether it is in review", async (t) => {
  const api = await backend(t);
  const [member, maintainer] = await Promise.all(["member", "maintainer"].map(api.signIn));
  const row = async (key) => (await read(await api.request("/api/items", member))).items.find((entry) => entry.key === key);
  const item = rule("docs/marker");
  const { key, draft } = await read(await save(api, member, item));
  assert.deepEqual([(await row(key)).draftAuthor, (await row(key)).inReview], [member.identity.email, false]);
  const change = await read(await submit(api, member, [{ key, etag: draft.etag }]), 201);
  assert.equal((await row(key)).inReview, true);
  await read(await review(api, maintainer, change.id, "approve"));
  assert.deepEqual([(await row(key)).draftAuthor, (await row(key)).inReview], [member.identity.email, false]);

  const next = await read(await save(api, member, { ...item, body: "Revised." }, draft.etag));
  assert.deepEqual([(await row(key)).draftAuthor, (await row(key)).inReview], [member.identity.email, false]);
  const second = await read(await submit(api, member, [{ key, etag: next.draft.etag }]), 201);
  assert.equal((await row(key)).inReview, true);
  await read(await save(api, member, { ...item, body: "Revised again." }, next.draft.etag));
  assert.equal((await row(key)).inReview, false, "a newer draft is not the one under review");
  await read(await review(api, maintainer, second.id, "reject"));
  assert.equal((await row(key)).inReview, false);
});

test("a Change freezes the author's selected draft versions", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const maintainer = await api.signIn("maintainer");
  const item = rule("docs/tracer");
  const { key, draft } = await read(await save(api, member, item));
  const selection = [{ key, etag: draft.etag }];
  await read(await submit(api, maintainer, selection), 403);
  await read(await submit(api, member, [...selection, ...selection]), 422);

  const change = await read(await submit(api, member, selection), 201);
  assert.equal(typeof change.id, "string");
  assert.equal(change.status, "open");
  assert.equal(change.author, member.identity.email);
  assert.equal(change.reviewer, null);
  assert.equal(change.note, null);
  assert.deepEqual(change.items, [{ key, version: 1, beforeVersion: null, before: null, after: item }]);
  await read(await save(api, member, { ...item, body: "A later draft." }, draft.etag));
  await read(await submit(api, member, selection), 412);
  assert.deepEqual(await read(await api.request(`/api/changes/${change.id}`, maintainer)), change);
  const { items: _items, ...summary } = change;
  assert.deepEqual(await read(await api.request("/api/changes", member)), { changes: [summary] });
});

test("changes page with limit, offset and status and report totals and counts", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const maintainer = await api.signIn("maintainer");
  const ids = [];
  for (let index = 0; index < 30; index += 1) {
    const { key, draft } = await read(await save(api, member, rule(`paging/rule-${index}`)));
    const change = await read(await submit(api, member, [{ key, etag: draft.etag }], `Change ${index}`), 201);
    ids.push(change.id);
    // The newest Changes are reviewed, so the open ones are the oldest and only lead the paged list because of its order.
    if (index >= 21) await read(await review(api, maintainer, change.id, "approve"));
    else if (index >= 15) await read(await review(api, maintainer, change.id, "reject", "Not yet."));
  }
  const all = (await read(await api.request("/api/changes", member))).changes;
  assert.equal(all.length, 30);
  assert.deepEqual(Object.keys(await read(await api.request("/api/changes", member))), ["changes"]);

  const first = await read(await api.request("/api/changes?limit=25&offset=0", member));
  // Every status leads with the open Changes, newest first inside each group; the unpaged list stays newest first.
  const lead = [...all.filter(({ status }) => status === "open"), ...all.filter(({ status }) => status !== "open")];
  assert.notDeepEqual(lead, all);
  assert.deepEqual(first.changes, lead.slice(0, 25));
  assert.deepEqual(first.changes.slice(0, 15).map(({ status }) => status), Array(15).fill("open"));
  assert.equal(first.total, 30);
  assert.deepEqual(first.counts, { all: 30, open: 15, approved: 9, rejected: 6 });
  const second = await read(await api.request("/api/changes?limit=25&offset=25", member));
  assert.deepEqual(second.changes, lead.slice(25));
  assert.equal(second.total, 30);
  assert.deepEqual((await read(await api.request("/api/changes?limit=25&offset=60", member))).changes, []);

  const open = await read(await api.request("/api/changes?limit=10&offset=10&status=open", member));
  // The open list is a review queue: oldest first, while every other list is newest first.
  assert.deepEqual(open.changes, all.filter(({ status }) => status === "open").reverse().slice(10, 15));
  assert.equal(open.total, 15);
  assert.deepEqual(open.counts, { all: 30, open: 15, approved: 9, rejected: 6 });
  const rejected = await read(await api.request("/api/changes?status=rejected", member));
  assert.deepEqual(rejected.changes.map(({ status }) => status), Array(6).fill("rejected"));
  assert.equal(rejected.total, 6);

  for (const bad of ["limit=0", "limit=101", "limit=x", "limit=-1", "limit=2&offset=-1", "limit=2&offset=1.5", "offset=5", "status=done"]) {
    await read(await api.request(`/api/changes?${bad}`, member), 422);
  }
});

test("open changes list oldest first", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const maintainer = await api.signIn("maintainer");
  const titles = [];
  for (let index = 0; index < 4; index += 1) {
    const { key, draft } = await read(await save(api, member, rule(`queue/rule-${index}`)));
    titles.push((await read(await submit(api, member, [{ key, etag: draft.etag }], `Queued ${index}`), 201)).title);
  }
  const first = await read(await api.request("/api/changes?status=open", member));
  assert.deepEqual(first.changes.map(({ title }) => title), titles, "open Changes start with the oldest");
  const { id } = first.changes[0];
  await read(await review(api, maintainer, id, "approve"));
  const closed = await read(await api.request("/api/changes?status=approved", member));
  assert.deepEqual(closed.changes.map(({ title }) => title), [titles[0]]);
  assert.deepEqual((await read(await api.request("/api/changes?limit=10&status=open", member))).changes.map(({ title }) => title),
    titles.slice(1));
  assert.deepEqual((await read(await api.request("/api/changes", member))).changes.map(({ title }) => title),
    [...titles].reverse(), "the unpaged list stays newest first");
});

test("changes filter by author=me", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const maintainer = await api.signIn("maintainer");
  const mine = [];
  for (const [index, who] of [member, maintainer, member, member].entries()) {
    const { key, draft } = await read(await save(api, who, rule(`mine/rule-${index}`)));
    const change = await read(await submit(api, who, [{ key, etag: draft.etag }], `Own ${index}`), 201);
    if (who === member) mine.push(change);
  }
  await read(await review(api, maintainer, mine[0].id, "approve"));
  const titles = async (query, who = member) =>
    (await read(await api.request(`/api/changes?${query}`, who))).changes.map(({ title }) => title);
  assert.deepEqual(await titles("author=me"), ["Own 3", "Own 2", "Own 0"], "unpaged stays newest first");
  assert.deepEqual(await titles("author=me", maintainer), ["Own 1"]);
  assert.equal((await titles("")).length, 4, "without the filter everyone's Changes are listed");
  assert.deepEqual(await titles("author="), await titles(""), "an empty author means no filter");
  const open = await read(await api.request("/api/changes?author=me&status=open", member));
  assert.deepEqual(open.changes.map(({ title }) => title), ["Own 2", "Own 3"], "the open queue is oldest first");
  assert.equal(open.total, 2);
  const paged = await read(await api.request("/api/changes?author=me&limit=10", member));
  assert.deepEqual(paged.counts, { all: 3, open: 2, approved: 1, rejected: 0 }, "counts reflect the author filter");
  assert.deepEqual(paged.changes.map(({ title }) => title), ["Own 3", "Own 2", "Own 0"], "open first, then newest first");
  const other = await read(await api.request("/api/changes?author=me&limit=10", maintainer));
  assert.deepEqual(other.counts, { all: 1, open: 1, approved: 0, rejected: 0 });
  await read(await api.request("/api/changes?author=someone@example.test", member), 422);
});

test("changes report when they were decided", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const maintainer = await api.signIn("maintainer");
  const changes = [];
  for (let index = 0; index < 3; index += 1) {
    const { key, draft } = await read(await save(api, member, rule(`decided/rule-${index}`)));
    changes.push(await read(await submit(api, member, [{ key, etag: draft.etag }], `Decided ${index}`), 201));
  }
  assert.equal(changes[0].reviewedAt, null, "an open Change has no decision time");
  // The oldest submission is decided last, so decision order differs from submission order.
  const rejected = await read(await review(api, maintainer, changes[1].id, "reject"));
  const approved = await read(await review(api, maintainer, changes[0].id, "approve"));
  for (const decided of [rejected, approved]) {
    assert.equal(new Date(decided.reviewedAt).toISOString(), decided.reviewedAt);
    assert.ok(decided.reviewedAt >= decided.createdAt);
  }
  assert.ok(approved.reviewedAt >= rejected.reviewedAt);
  assert.deepEqual(await read(await api.request(`/api/changes/${approved.id}`, member)), approved);
  const byTitle = (list) => Object.fromEntries(list.map(({ title, reviewedAt }) => [title, reviewedAt]));
  const expected = { "Decided 0": approved.reviewedAt, "Decided 1": rejected.reviewedAt, "Decided 2": null };
  assert.deepEqual(byTitle((await read(await api.request("/api/changes", member))).changes), expected);
  assert.deepEqual(byTitle((await read(await api.request("/api/changes?limit=10", member))).changes), expected);
});

test("concurrent draft submissions reuse one live Change", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const { key, draft } = await read(await save(api, member, rule("review/one-change")));
  const selection = [{ key, etag: draft.etag }];
  const responses = await Promise.all([
    submit(api, member, selection, "First proposal"),
    submit(api, member, selection, "Second proposal"),
  ]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201]);
  const created = await read(responses.find(({ status }) => status === 201), 201);
  assert.equal(created.title, responses[0].status === 201 ? "First proposal" : "Second proposal");
  assert.deepEqual(await read(responses.find(({ status }) => status === 200)), created);
  assert.deepEqual((await read(await api.request("/api/changes", member))).changes.map(({ id }) => id), [created.id]);
});

test("a retry racing rejection returns an open Change snapshot", async (t) => {
  const api = await backend(t);
  const [member, maintainer] = await Promise.all(["member", "maintainer"].map(api.signIn));
  // Keep the remaining draft eligible whichever request wins, so both results are valid.
  const { key, draft } = await read(await save(api, member, rule("review/retry-during-rejection")));
  const selection = [{ key, etag: draft.etag }];
  let open = await read(await submit(api, member, selection, "Initial proposal"), 201);
  for (let attempt = 0; attempt < 12; attempt++) {
    const title = `Retry ${attempt}`;
    const [submission, rejection] = await Promise.all([
      submit(api, member, selection, title),
      review(api, maintainer, open.id, "reject", "Try again."),
    ]);
    assert.equal((await read(rejection)).status, "rejected");
    if (submission.status === 200) {
      assert.deepEqual(await read(submission), open);
      open = await read(await submit(api, member, selection, title), 201);
    } else {
      const created = await read(submission, 201);
      assert.notEqual(created.id, open.id);
      assert.deepEqual(created, { ...open, id: created.id, title, createdAt: created.createdAt });
      open = created;
    }
  }
});

test("overlapping draft submissions can create only one live Change", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const a = await read(await save(api, member, rule("review/overlap-a")));
  const b = await read(await save(api, member, rule("review/overlap-b")));
  const c = await read(await save(api, member, rule("review/overlap-c")));
  const first = { key: a.key, etag: a.draft.etag };
  const shared = { key: b.key, etag: b.draft.etag };
  const last = { key: c.key, etag: c.draft.etag };
  const responses = await Promise.all([
    submit(api, member, [first, shared]),
    submit(api, member, [last, shared]),
  ]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
  const created = await read(responses.find(({ status }) => status === 201), 201);
  assert.deepEqual(await read(responses.find(({ status }) => status === 409), 409), {
    error: "draft_already_in_review", detail: "Reload the item to find its open Change.",
  });
  const original = responses[0].status === 201 ? first : last;
  assert.deepEqual(await read(await submit(api, member, [shared, original], "Retry in reverse")), created);
  await read(await submit(api, member, [shared]), 409);
  assert.deepEqual((await read(await api.request("/api/changes", member))).changes.map(({ id }) => id), [created.id]);
});

test("legacy overlapping Changes reuse the oldest exact match, breaking ties by ID", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const a = await read(await save(api, member, rule("review/legacy-a")));
  const b = await read(await save(api, member, rule("review/legacy-b")));
  const first = { key: a.key, version: a.draft.version };
  const both = [first, { key: b.key, version: b.draft.version }];
  const legacy = (suffix, title, day, items) => ({
    id: `00000000-0000-4000-8000-00000000000${suffix}`, title, items, createdAt: `2026-01-0${day}T00:00:00.000Z`,
  });
  const expected = legacy(3, "Original full Change", 2, both);
  const history = [
    legacy(4, "Same-time full Change", 2, both),
    legacy(1, "Newer full Change", 3, both),
    legacy(2, "Oldest partial Change", 1, [first]),
    expected,
  ];
  await api.seedOpenChanges(member.identity.email, history);

  const reused = await read(await submit(api, member, [b, a].map(({ key, draft }) => ({ key, etag: draft.etag }))));
  assert.equal(reused.id, expected.id);
  assert.equal(reused.title, expected.title);
  assert.deepEqual(reused.items.map(({ key, version }) => ({ key, version })), both);
  assert.deepEqual((await read(await api.request(itemPath(b.key), member))).review, {
    changeId: expected.id, version: b.draft.version,
  });
  assert.equal((await read(await api.request("/api/changes", member))).changes.length, history.length);
});

test("a stale batch releases all its review slots, and rejection releases the resubmitted draft", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const maintainer = await api.signIn("maintainer");
  const a = await read(await save(api, member, rule("review/batch-a")));
  const b = await read(await save(api, member, rule("review/batch-b")));
  const first = { key: a.key, etag: a.draft.etag };
  const second = { key: b.key, etag: b.draft.etag };
  const item = async (key) => read(await api.request(itemPath(key), member));
  assert.equal((await item(a.key)).review, null);
  const batch = await read(await submit(api, member, [first, second]), 201);
  assert.deepEqual((await item(a.key)).review, { changeId: batch.id, version: a.draft.version });
  assert.deepEqual((await item(b.key)).review, { changeId: batch.id, version: b.draft.version });
  const next = await read(await save(api, member, rule("review/batch-b", "Version two."), b.draft.etag));
  assert.equal((await item(b.key)).review, null);
  await read(await submit(api, member, [second]), 412);
  const nextSelection = [{ key: next.key, etag: next.draft.etag }];
  const replacement = await read(await submit(api, member, nextSelection), 201);
  await read(await review(api, maintainer, replacement.id, "approve"));
  assert.equal((await read(await submit(api, member, nextSelection), 409)).error, "already_approved");
  assert.equal((await item(b.key)).review, null);
  assert.equal((await item(a.key)).review, null);
  assert.equal((await read(await review(api, maintainer, batch.id, "approve"), 409)).error, "stale_basis");
  assert.deepEqual(await read(await api.request(`/api/changes/${batch.id}`, member)), batch);

  const resubmitted = await read(await submit(api, member, [first]), 201);
  assert.notEqual(resubmitted.id, batch.id);
  assert.deepEqual((await item(a.key)).review, { changeId: resubmitted.id, version: a.draft.version });
  await read(await review(api, maintainer, resubmitted.id, "reject"));
  assert.equal((await item(a.key)).review, null);
  assert.notEqual((await read(await submit(api, member, [first]), 201)).id, resubmitted.id);
});

test("an independent reviewer approves or rejects the frozen version, not a later draft", async (t) => {
  const api = await backend(t);
  const [admin, maintainer, member] = await Promise.all(["admin", "maintainer", "member"].map(api.signIn));
  const item = rule("team/review");
  const initial = await read(await save(api, admin, item));
  const selection = [{ key: initial.key, etag: initial.draft.etag }];
  const change = await read(await submit(api, admin, selection), 201);
  await read(await review(api, admin, change.id, "approve"), 403);
  await read(await review(api, member, change.id, "approve"), 403);

  const later = { ...item, body: "A later version for another review." };
  const { draft } = await read(await save(api, admin, later, initial.draft.etag));
  const approved = await read(await review(api, maintainer, change.id, "approve", "Reviewed the original."));
  assert.equal(approved.status, "approved");
  assert.equal(approved.reviewer, maintainer.identity.email);
  assert.equal(approved.note, "Reviewed the original.");
  await read(await review(api, maintainer, change.id, "reject"), 409);

  const next = await read(await submit(api, admin, [{ key: initial.key, etag: draft.etag }]), 201);
  assert.deepEqual(next.items, [{ key: initial.key, version: 2, beforeVersion: 1, before: item, after: later }]);
  const rejected = await read(await review(api, maintainer, next.id, "reject"));
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.note, null);
  const detail = await read(await api.request(itemPath(initial.key), member));
  assert.deepEqual(detail.approved.item, item);
  assert.deepEqual(detail.draft, draft);

  assert.deepEqual(await api.audit(), [change, next].map(({ id }) => ({ actor: maintainer.identity.email, object: id })));
  await assert.rejects(() => api.deleteAudit(change.id), /append-only/);
});

test("competing approvals on the same approved basis cannot both commit", async (t) => {
  const api = await backend(t);
  const [member, maintainer, admin] = await Promise.all(["member", "maintainer", "admin"].map(api.signIn));
  const first = await read(await save(api, member, rule("team/basis")));
  const original = await read(await submit(api, member, [{ key: first.key, etag: first.draft.etag }]), 201);
  const { draft: second } = await read(await save(api, member, rule("team/basis", "Second version."), first.draft.etag));
  const newer = await read(await submit(api, member, [{ key: first.key, etag: second.etag }]), 201);
  const responses = await Promise.all([
    review(api, maintainer, original.id, "approve"),
    review(api, admin, newer.id, "approve"),
  ]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
  const winner = await read(responses.find(({ status }) => status === 200));
  const stale = await read(responses.find(({ status }) => status === 409), 409);
  assert.equal(stale.error, "stale_basis");
  assert.equal((await read(await api.request(itemPath(first.key), member))).approved.version, winner.items[0].version);
  assert.equal((await api.audit()).length, 1);
  const staleChange = [original, newer].find(({ id }) => id !== winner.id);
  const rejected = await read(await review(api, maintainer, staleChange.id, "reject", "Superseded by another approval."));
  assert.equal(rejected.status, "rejected");
  assert.equal((await read(await api.request(itemPath(first.key), member))).approved.version, winner.items[0].version);
});

test("the app export endpoint is unavailable to an authenticated member", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  await read(await api.request("/api/export", member), 404);
});

test("bulk import is unavailable and leaves authoring data unchanged", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const item = rule("team/obsolete-import");
  await read(await api.request("/api/import", {
    ...member, method: "POST", json: { title: "Former import request", items: [item] },
  }), 404);
  await read(await api.request(itemPath(keyFor(item)), member), 404);
  assert.deepEqual(await read(await api.request("/api/changes", member)), { changes: [] });
});

test("draft lint uses the approved Settings vocabulary without treating unknown tasks as errors", async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const maintainer = await api.signIn("maintainer");
  const settings = {
    kind: "settings", id: "settings", brief_chars: 6000, read_chars: 4000, pull_chars: 8000, compact_chars: 8000,
    inject_on_read: false, tasks: { paging: ["cursor"] },
  };
  const { key, draft } = await read(await save(api, member, settings));
  const change = await read(await submit(api, member, [{ key, etag: draft.etag }]), 201);
  await read(await review(api, maintainer, change.id, "approve"));
  const { warnings } = await read(await save(api, member, { ...rule("team/task"), tasks: ["paging", "future"] }));
  assert.deepEqual(warnings.map(({ code, field }) => [code, field]), [["unknown_task", "tasks.1"]]);
});

test("Nest logs requests by route and ID without session tokens or authored content", { skip: !postgres }, async (t) => {
  const api = await backend(t);
  const member = await api.signIn("member");
  const item = rule("team/private-log-probe", "Do not include this content in a log.");
  const response = await save(api, member, item);
  await read(response);
  const requestId = response.headers.get("x-request-id");
  assert.match(requestId, /^[0-9a-f-]{36}$/);
  const entry = api.logs.find((log) => log?.requestId === requestId);
  assert.equal(entry?.route, "/api/items/:key/draft");
  assert.equal(entry.method, "PUT");
  assert.equal(entry.status, 200);
  assert.ok(entry.durationMs >= 0);
  const serialized = JSON.stringify(api.logs);
  for (const value of [member.cookie, member.cookie.split("=")[1], item.id, item.body]) {
    assert.ok(!serialized.includes(value));
  }
});

test("Nest reports a database startup error without logging connection identifiers", { skip: !postgres }, () => {
  const url = new URL(process.env.STD_AUTHORING_TEST_DATABASE_URL);
  url.username = "missing_synthetic_log_probe";
  const entrypoint = fileURLToPath(new URL("../../server/dist/main.js", import.meta.url));
  const result = spawnSync(process.execPath, [entrypoint], {
    env: { DATABASE_URL: url.href }, encoding: "utf8", timeout: 5000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  const logs = result.stdout + result.stderr;
  assert.match(logs, /authoring\.startup_failed/);
  assert.equal(logs.includes(url.username), false, "Startup logs included the connection username.");
});

test("the Nest preview seed is complete and preserves edits when a demo persona is disabled", { skip: !postgres }, async (t) => {
  const api = await backend(t);
  await api.seedPreview();
  const [admin, member] = await Promise.all(["admin", "member"].map(api.signIn));
  const { items } = await read(await api.request("/api/items", member));
  assert.equal(items.length, 26);
  const key = "rule:demo/api/cursor-pagination";
  const example = await read(await api.request(itemPath(key), member));
  assert.equal(example.approved.version, 1);
  assert.equal(example.draft.version, 2);
  const next = await read(await save(api, member, { ...example.draft.item, body: "A local preview edit." }, example.draft.etag));
  await read(await api.request("/api/members/member@example.test", { ...admin, method: "PATCH", json: { role: "member", disabled: true } }));
  const changes = await read(await api.request("/api/changes", admin));
  assert.deepEqual(changes.changes.map(({ status }) => status).sort(), ["approved", "approved", "approved", "approved", "approved", "approved", "approved", "open", "open", "open", "rejected"]);
  await api.seedPreview();
  assert.deepEqual(await read(await api.request("/api/changes", admin)), changes);
  assert.deepEqual((await read(await api.request(itemPath(key), admin))).draft, next.draft);
  await read(await api.request("/api/me", member), 401);
});

test("a failed Nest preview seed rolls back all fixture writes", { skip: !postgres }, async (t) => {
  const api = await backend(t);
  await api.blockChangeInserts();
  await assert.rejects(() => api.seedPreview(), /check constraint/);
  const admin = await api.signIn("admin");
  assert.deepEqual(await read(await api.request("/api/items", admin)), { items: [], next: null });
  assert.deepEqual(await read(await api.request("/api/changes", admin)), { changes: [] });
  assert.deepEqual(await api.audit(), []);
});
