import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { review, submit } from "../test-support/changes.mjs";
import { read } from "../test-support/http.mjs";
import { itemPath, keyFor, rule, save } from "../test-support/items.mjs";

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
    items: [{ key, kind: "rule", id: item.id, draftVersion: 2, approvedVersion: null, etag: latest.etag }],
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
  assert.deepEqual(change.items, [{ key, version: 1, before: null, after: item }]);
  await read(await save(api, member, { ...item, body: "A later draft." }, draft.etag));
  await read(await submit(api, member, selection), 412);
  assert.deepEqual(await read(await api.request(`/api/changes/${change.id}`, maintainer)), change);
  const { items: _items, ...summary } = change;
  assert.deepEqual(await read(await api.request("/api/changes", member)), { changes: [summary] });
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
  assert.deepEqual(next.items, [{ key: initial.key, version: 2, before: item, after: later }]);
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
  assert.equal(items.length, 17);
  const key = "rule:demo/api/cursor-pagination";
  const example = await read(await api.request(itemPath(key), member));
  assert.equal(example.approved.version, 1);
  assert.equal(example.draft.version, 2);
  const next = await read(await save(api, member, { ...example.draft.item, body: "A local preview edit." }, example.draft.etag));
  await read(await api.request("/api/members/member@example.test", { ...admin, method: "PATCH", json: { role: "member", disabled: true } }));
  const changes = await read(await api.request("/api/changes", admin));
  assert.deepEqual(changes.changes.map(({ status }) => status).sort(), ["approved", "approved", "open", "open", "rejected"]);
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
