import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { read } from "../test-support/http.mjs";
import { itemPath, workflow } from "../test-support/items.mjs";
import { backend } from "../test-support/harness.mjs";

const script = fileURLToPath(new URL("../../../scripts/seed-workflows.mjs", import.meta.url));
const run = (...args) => promisify(execFile)(process.execPath, [script, ...args]).then(
  ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
  ({ code, stdout, stderr }) => ({ code, stdout, stderr }),
);

test("the workflow seeder adds the sample Skill, Template, the Rules they link and the workflows with their statuses once", async (t) => {
  const api = await backend(t);
  const origin = new URL(api.url).origin;
  const member = await api.signIn("member");
  // An existing key is left alone.
  await read(await api.request(`${itemPath("workflow:demo/issue-triage")}/draft`, {
    ...member, method: "PUT", headers: { "If-Match": "*" }, json: { ...workflow("demo/issue-triage"), name: "Mine" },
  }));

  const first = await run("--origin", origin);
  assert.equal(first.code, 0, first.stderr);
  assert.deepEqual(first.stdout.trim().split("\n"), [
    "Created rule:demo/docs/decision-records (approved)",
    "Created rule:demo/review/visible-diffs (rejected)",
    "Created rule:demo/testing/boundary-cases (approved)",
    "Created template:pr-description (approved)",
    "Created skill:create-pr (approved)",
    "Created command:review-pr (approved)",
    "Created workflow:demo/feature-delivery (approved)",
    "Created workflow:demo/parallel-implementation (approved)",
    "Created workflow:demo/research-first (in review)",
    "Created workflow:demo/hotfix-fast-path (draft)",
    "Skipped workflow:demo/issue-triage (already exists)",
    `Created 10 and skipped 1 of 11 items on ${origin}.`,
  ]);
  const detail = async (id) => read(await api.request(itemPath(`workflow:${id}`), member));
  for (const key of ["skill:create-pr", "template:pr-description", "command:review-pr", "rule:demo/docs/decision-records",
    "rule:demo/testing/boundary-cases"]) {
    assert.equal((await read(await api.request(itemPath(key), member))).approved.version, 1, key);
  }
  // The Skill keeps the Rules and Template it links, which the seeder added first.
  const createPr = (await read(await api.request(itemPath("skill:create-pr"), member))).approved.item;
  assert.deepEqual([createPr.rules, createPr.templates], [["demo/review/visible-diffs", "demo/docs/decision-records"], ["pr-description"]]);
  const delivery = (await detail("demo/feature-delivery")).approved.item;
  assert.deepEqual(delivery.steps.at(-1).agent.skills, ["create-pr"]);
  const approved = await detail("demo/parallel-implementation");
  assert.equal(approved.approved.version, 1);
  assert.equal(approved.approved.item.steps.length, 7);
  assert.deepEqual(approved.approved.item.layout.compare, { x: 720, y: 0 });
  const inReview = await detail("demo/research-first");
  assert.equal(inReview.approved, null);
  assert.ok(inReview.review?.changeId);
  const draft = await detail("demo/hotfix-fast-path");
  assert.equal(draft.approved, null);
  assert.equal(draft.review, null);
  assert.equal((await detail("demo/issue-triage")).draft.item.name, "Mine");

  const second = await run("--origin", origin);
  assert.equal(second.code, 0, second.stderr);
  assert.match(second.stdout, /Created 0 and skipped 11 of 11 items/u);
  const { changes } = await read(await api.request("/api/changes", member));
  assert.deepEqual(changes.map(({ status }) => status).sort(), ["approved", "approved", "approved", "open", "rejected"]);
});

test("the workflow seeder refuses an origin that isn't loopback", async () => {
  for (const origin of ["https://muster.example.test", "http://10.0.0.5:8787", "not a url"]) {
    const result = await run("--origin", origin);
    assert.equal(result.code, 1, origin);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.trim(), origin);
  }
  assert.match((await run("--origin", "http://192.168.1.2:8787")).stderr, /only writes to a local console on a loopback host/u);
});
