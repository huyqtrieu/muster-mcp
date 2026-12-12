import assert from "node:assert/strict";
import { test } from "node:test";
import { compileStandards, composeBrief } from "@std/core";
import { compileOptions, rule } from "../test-support/resolve.mjs";

function kit(id, fields = {}) {
  return { kind: "kit", id, name: id, description: "", summary: "s".repeat(75), when: {}, files: [], ...fields };
}

async function assignment({ cap = 6000, profile, config = { test: "run the fixture" }, targets, items }) {
  const { snapshot, diagnostics } = await compileStandards([
    {
      kind: "settings", id: "settings", brief_chars: 6000, read_chars: 4000, pull_chars: 8000, compact_chars: 8000,
      inject_on_read: false, tasks: { feature: ["implement"] },
    },
    { kind: "agent", id: "coder", instructions: "Keep the edit local.", done: [], rules: [], kits: [],
      brief_cap: cap, skip: false, ...profile },
    { kind: "project", id: "brief-project", match: { roots: [], remotes: [] }, mode: "inject", config,
      ungated: [], stack_overrides: {}, log_paths: false },
    ...items,
  ], compileOptions);
  assert.ok(snapshot, JSON.stringify(diagnostics));
  const input = { project: snapshot.projects[0], role: profile?.id ?? "coder", task: "Implement it.",
    targets: targets ?? [{ path: "src/example.ts", stacks: [] }] };
  return { snapshot, input, brief: composeBrief(snapshot, input) };
}

test("brief drops the lowest-ranked shoulds before cutting the kit index to two", async () => {
  const bodyA = "A".repeat(1050);
  const bodyB = "B".repeat(1200);
  const items = [
    rule("required-a", { level: "must", body: bodyA }),
    rule("required-b", { level: "must", body: bodyB }),
    ...Array.from({ length: 11 }, (_, i) => rule(`low-${String(i).padStart(2, "0")}`, { summary: "s".repeat(200) })),
    rule("a-specific", { when: { paths: ["src/**"] }, summary: "S".repeat(200), body: "Full should body not for a Brief." }),
    kit("kit-a"), kit("kit-b"), kit("kit-c"), kit("kit-d"),
  ];
  const { brief } = await assignment({ items });
  assert.ok(brief.text.length <= 6000);
  assert.equal(brief.truncated, true);
  assert.match(brief.text, /^\[should a-specific@.*\(pull id rule:a-specific for the full text\)$/mu);
  assert.doesNotMatch(brief.text, /Full should body|\[should low-0[01]@/u);
  assert.match(brief.text, /^\[should low-02@/mu);
  assert.match(brief.text, /^2 more should rules: pull path$/mu);
  assert.match(brief.text, /^- kit:kit-d:/mu);
  assert.ok(brief.units.some((id) => /^rule:a-specific@[0-9a-f]{12}$/u.test(id)));
  assert.ok(!brief.units.some((id) => /^(?:kit:|rule:low-0[01]@)/u.test(id)));

  const smaller = await assignment({ items, cap: 3000 });
  assert.ok(smaller.brief.text.length <= 3000);
  assert.equal(smaller.brief.truncated, true);
  assert.match(smaller.brief.text, /^12 more should rules: pull path$/mu);
  assert.deepEqual(smaller.brief.text.match(/^-\s+kit:kit-./gmu), ["- kit:kit-a", "- kit:kit-b"]);
  assert.ok(smaller.brief.text.includes(bodyA));
  assert.ok(smaller.brief.text.includes(bodyB));
  assert.deepEqual(smaller.brief.units.map((id) => id.split("@")[0]),
    ["agent:coder", "project:brief-project", "rule:required-a", "rule:required-b"]);
  assert.deepEqual(composeBrief(smaller.snapshot, smaller.input), smaller.brief);
});

test("brief overflow keeps whole must bodies or pull IDs, never clipped guidance", async () => {
  const items = [
    rule("long-check", { level: "must", body: "BEGIN LONG RULE\n```\n" + "x".repeat(1100) + "\n```" }),
    rule("short-check", { level: "must", body: "Check it." }),
  ];
  const { snapshot, input, brief } = await assignment({
    items, cap: 300, profile: { instructions: "Keep the edit local. ".repeat(20) },
    config: { test: "run-the-fixture ".repeat(20) },
  });
  assert.ok(brief.text.length <= 300);
  assert.equal(brief.truncated, true);
  assert.match(brief.text, /^pull id rule:long-check$/mu);
  assert.match(brief.text, /^\[must short-check@[0-9a-f]{12}\] Check it\.$/mu);
  assert.doesNotMatch(brief.text, /BEGIN LONG RULE|```/u);
  assert.deepEqual(brief.units.map((id) => id.split("@")[0]), ["rule:short-check"]);
  assert.deepEqual(composeBrief(snapshot, input), brief);

  const tiny = await assignment({ items, cap: 25 });
  assert.equal(tiny.brief.text, "pull id rule:long-check\n");
  assert.deepEqual(tiny.brief.units, []);
  assert.equal(tiny.brief.truncated, true);
});

test("brief caps section text and does not deliver empty or undisplayed sections", async () => {
  const longRole = "synthetic-coder-with-a-long-but-valid-role";
  const paths = ["first.ts", `second-${"é".repeat(200)}.ts`, "third.ts", "fourth.ts", "fifth.ts"];
  const items = [
    ...["a", "b", "c"].map((id) => ({ kind: "stack", id, detect: [], facts: "Example\n" + "f".repeat(248) })),
    ...["a", "b", "c", "d", "e"].map((id) => kit(`longer-kit-${id}`, { summary: "s".repeat(80) })),
  ];
  const { brief } = await assignment({
    items, profile: { id: longRole, instructions: " \n", done: [""] },
    config: { test: "  ", lint: "", folders: {}, do_not_touch: [] },
    targets: paths.map((path) => ({ path, stacks: ["a", "b", "c"], versions: new Map([["a", "2+" + "x".repeat(100)]]) })),
  });
  const [header, stack, kits, more] = brief.text.trimEnd().split("\n\n");
  assert.ok(header.length <= 250);
  assert.match(header.split("\n")[0], /paths first\.ts, second-.*…, third\.ts \(\+2 more\)$/u);
  const stackLines = stack.split("\n");
  assert.equal(stackLines.length, 2);
  assert.match(stackLines[0], /^STACK a: Example f/u);
  assert.match(stackLines[1], /^STACK b: Example f/u);
  assert.ok(stackLines.every((line) => line.length <= 300));
  assert.ok(kits.length <= 400 && kits.startsWith("KITS"));
  assert.match(kits, /^- kit:longer-kit-a:/mu);
  assert.doesNotMatch(kits, /longer-kit-e/u);
  assert.match(more, /^MORE:.*path/u);
  assert.ok(more.length <= 150);
  assert.doesNotMatch(brief.text, /^(ROLE|PROJECT|RULES)\b/mu);
  assert.deepEqual(brief.units.map((id) => id.split("@")[0]), ["stack:a", "stack:b"]);
  assert.equal(brief.truncated, true);
});
