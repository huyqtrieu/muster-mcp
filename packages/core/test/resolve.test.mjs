import assert from "node:assert/strict";
import { test } from "node:test";
import * as core from "@std/core";
import { compileSample, rule } from "../test-support/resolve.mjs";

test("resolve applies every declared path, stack, project and Role condition", async () => {
  const { snapshot } = await compileSample(
    rule("shared"),
    rule("sample/scoped", { when: {
      paths: ["fallback/**", "**/*.ts"], stacks: ["sample-stack", "extra"], projects: ["sample-project"],
    } }),
  );
  const scope = {
    project: snapshot.projects[0], path: ".src/example.ts",
    stacks: ["sample-stack", "extra"], role: "fixture-author",
  };
  const ids = (input) => core.resolveRules(snapshot, input).selected.map(({ id }) => id);
  assert.deepEqual(ids(scope).sort(), ["sample/scoped", "shared"]);
  for (const [example, reason] of [
    [{ ...scope, path: "src/example.rb" }, /path/u],
    [{ ...scope, stacks: ["sample-stack"] }, /stack/u],
    [{ ...scope, project: { ...scope.project, id: "other-project" } }, /project/u],
    [{ ...scope, role: "main" }, /Role/u],
  ]) {
    assert.deepEqual(ids(example), ["shared"]);
    const scoped = core.resolveRules(snapshot, example).entries.find(({ rule }) => rule.id === "sample/scoped");
    assert.equal(scoped.status, "dropped");
    assert.match(scoped.reason, reason);
  }
});

test("resolve returns no applicable rules for an ungated path", async () => {
  const { snapshot } = await compileSample(rule("shared"));
  const result = core.resolveRules(snapshot, {
    project: snapshot.projects[0], path: "notes/.draft", stacks: [], role: "main",
  });
  assert.deepEqual(result.selected, []);
  assert.deepEqual(result.entries, []);
  assert.match(result.emptyReason, /ungated.*notes\/\*\*/u);
});

test("resolve ranks slot winners by project, stack specificity, path, then Role", async () => {
  const project = { projects: ["sample-project"] };
  const stacks = { stacks: ["sample-stack", "extra"] };
  const path = { paths: ["src/**"] };
  const { snapshot } = await compileSample(
    rule("project-override", { slot: "project", when: project }),
    rule("sample/no-project", { slot: "project", when: { ...stacks, ...path } }),
    rule("stack-override", { slot: "stack", when: stacks }),
    rule("sample/one-stack", { slot: "stack", when: { ...path, stacks: ["extra"] } }),
    rule("path-override", { slot: "path", when: path }),
    rule("sample/no-path", { slot: "path" }),
    rule("sample/role-override", { slot: "role" }),
    rule("generic", { slot: "role" }),
    rule("required", { level: "must" }),
  );
  const result = core.resolveRules(snapshot, {
    project: snapshot.projects[0], path: "src/example.ts", role: "fixture-author", stacks: stacks.stacks,
  });
  assert.deepEqual(result.selected.map(({ id }) => id), [
    "required", "sample/role-override", "path-override", "stack-override", "project-override",
  ]);
  assert.match(result.entries.find(({ rule }) => rule.id === "sample/no-project").reason,
    /lower rank than project-override/u);
});

test("resolve protects a must from a more specific should and identifies the weakening overlay", async () => {
  const { snapshot } = await compileSample(
    rule("mandatory", { level: "must", slot: "style" }),
    rule("weaker", { slot: "style", when: { paths: ["src/**"] } }),
  );
  const result = core.resolveRules(snapshot, {
    project: snapshot.projects[0], path: "src/example.ts", role: "main", stacks: [],
  });
  assert.deepEqual(result.selected.map(({ id }) => id), ["mandatory"]);
  const weaker = result.entries.find(({ rule }) => rule.id === "weaker");
  assert.equal(weaker.status, "dropped");
  assert.match(weaker.reason, /cannot replace must mandatory/u);
  assert.match(result.problems[0].message, /overlay weakens must.*style.*weaker.*mandatory/u);
});

test("resolve explains a top-ranked tie without silently picking one of the rules", async () => {
  const when = { paths: ["src/**"] };
  const { snapshot } = await compileSample(
    rule("fallback", { slot: "style" }),
    rule("overlay-a", { slot: "style", when }),
    rule("overlay-b", { slot: "style", when }),
  );
  const result = core.resolveRules(snapshot, {
    project: snapshot.projects[0], path: "src/example.ts", role: "main", stacks: [],
  });
  assert.deepEqual(result.selected.map(({ id }) => id), ["overlay-a", "overlay-b"]);
  assert.match(result.problems[0].message, /CONFLICT.*style.*overlay-a.*overlay-b/u);
  assert.match(result.entries.find(({ rule }) => rule.id === "overlay-b").reason, /tied/u);
});

test("resolve emits tombstones for held rules replaced or switched off in the new scope", async () => {
  const when = { paths: ["src/**"] };
  const { snapshot } = await compileSample(
    rule("old-style", { slot: "style" }),
    rule("new-style", { slot: "style", when }),
    rule("old-notes", { slot: "notes" }),
    rule("no-notes", { slot: "notes", when, body: "" }),
    rule("must-keep", { slot: "safety", level: "must" }),
    rule("attempt-off", { slot: "safety", when, body: "" }),
  );
  const result = core.resolveRules(snapshot, {
    project: snapshot.projects[0], path: "src/example.ts", role: "main", stacks: [],
  }, new Map([["style", "old-style"], ["notes", "old-notes"], ["safety", "must-keep"]]));
  assert.deepEqual(result.selected.map(({ id }) => id), ["must-keep", "new-style"]);
  assert.deepEqual(result.tombstones.sort((a, b) => a.slot.localeCompare(b.slot)), [
    { slot: "notes", previous: "old-notes", replacement: "no-notes", disabled: true },
    { slot: "style", previous: "old-style", replacement: "new-style", disabled: false },
  ]);
  assert.equal(result.entries.find(({ rule }) => rule.id === "no-notes").status, "disabled");
  assert.match(result.entries.find(({ rule }) => rule.id === "old-notes").reason, /switched off by no-notes/u);
});

test("resolve without a task indexes in-scope task-dependent Rules without applying the Profile default", async () => {
  const when = { paths: ["src/**"] };
  const { snapshot } = await compileSample(
    rule("generic", { slot: "style" }),
    rule("by-tag", { slot: "style", when, tasks: ["exercise"] }),
    rule("by-keyword", { keywords: ["example"] }),
    rule("elsewhere", { when: { paths: ["elsewhere/**"] }, keywords: ["example"] }),
  );
  const result = core.resolveRules(snapshot, {
    project: snapshot.projects[0], path: "src/example.ts", role: "fixture-author", stacks: [],
  });
  assert.deepEqual(result.selected.map(({ id }) => id), ["generic"]);
  assert.deepEqual(result.entries.filter(({ status }) => status === "indexed").map(({ rule }) => rule.id),
    ["by-keyword", "by-tag"]);
  assert.match(result.entries.find(({ rule }) => rule.id === "by-tag").reason, /no task supplied/u);
  assert.deepEqual(result.problems, []);
});

test("task selection uses the Profile default, but does not match a path glob without a target", async () => {
  const { snapshot } = await compileSample(
    rule("generic"),
    rule("by-tag", { tasks: ["exercise"], when: { stacks: ["sample-stack"] } }),
    rule("by-path", { when: { paths: ["**"] } }),
    rule("by-keyword", { keywords: ["example"] }),
  );
  const scope = { project: snapshot.projects[0], stacks: ["sample-stack"], task: "Something else." };
  const author = core.resolveRules(snapshot, { ...scope, role: "fixture-author" });
  assert.deepEqual(author.taskTags, ["exercise"]);
  assert.deepEqual(author.selected.map(({ id }) => id), ["generic", "by-tag"]);
  const main = core.resolveRules(snapshot, { ...scope, role: "main" });
  assert.deepEqual(main.taskTags, []);
  assert.deepEqual(main.selected.map(({ id }) => id), ["generic"]);
});
