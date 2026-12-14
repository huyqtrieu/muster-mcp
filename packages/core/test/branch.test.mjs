import assert from "node:assert/strict";
import { test } from "node:test";
import { authoredItemSchema, branchName, branchPattern, lintStandards, loadStandards, matchesBranchPattern } from "@std/core";
import { goldenStandards } from "../test-support/fixtures.mjs";

test("matchesBranchPattern splits on / and matches without case", () => {
  const table = [
    ["release/1.2", "release/*", true],
    ["release/1/2", "release/*", false],
    ["release", "release/*", false],
    ["hotfix", "hotfix/**", true],
    ["hotfix/a", "hotfix/**", true],
    ["hotfix/a/b", "hotfix/**", true],
    ["hotfixes/a", "hotfix/**", false],
    ["release/rc", "release/**/rc", true],
    ["release/1/2/rc", "release/**/rc", true],
    ["release/1/2/rc2", "release/**/rc", false],
    ["Develop", "develop", true],
    ["develop", "DEVELOP", true],
    ["main", "maintenance", false],
    ["maintenance", "main", false],
    ["feature/x", "develop", false],
    ["feature-login", "feat*", true],
    ["a/b", "*", false],
    ["a/b", "**", true],
    ["v1.2", "v1.2", true],
    ["v1x2", "v1.2", false],
    ["x", "*x*", true],
    ["abcbd", "a*b*d", true],
    ["abcbe", "a*b*d", false],
    ["ab", "a**b", true],
    ["a/x/b", "a/*/b", true],
    ["a/b", "a/*/b", false],
    ["a/b", "a/**/b", true],
    ["axxxa", "*a", true],
    ["xa/b", "*a", false],
  ];
  for (const [branch, pattern, expected] of table) {
    assert.equal(matchesBranchPattern(branch, pattern), expected, `${branch} vs ${pattern}`);
  }
});

const invalid = [
  ["empty", ""],
  ["too long", "a".repeat(101)],
  ["a space", "feat ure"],
  ["a tilde", "feat~1"],
  ["a caret", "a^b"],
  ["a colon", "a:b"],
  ["a question mark", "a?b"],
  ["a bracket", "a[b"],
  ["a backslash", "a\\b"],
  ["non-ASCII", "café"],
  ["a leading dash", "-x"],
  ["a leading dot", ".x"],
  ["a .lock ending", "x.lock"],
  ["a dot ending", "x."],
  ["two dots", "a..b"],
  ["@{", "a@{b"],
  ["a double slash", "a//b"],
  ["a leading slash", "/a"],
  ["a trailing slash", "a/"],
  ["a part starting with a dot", "a/.b"],
  ["a part ending with .lock", "foo.lock/bar"],
  ["a part ending with a dot", "a./b"],
  ["@", "@"],
  ["HEAD", "HEAD"],
  ["head in lower case", "head"],
  ["refs/", "refs/heads/main"],
  ["heads/", "heads/main"],
  ["tags/", "tags/v1"],
  ["remotes/", "remotes/origin/main"],
  ["Refs/ in another case", "Refs/x"],
];

test("branch names and patterns reject each invalid form", () => {
  for (const [label, value] of invalid) {
    assert.equal(branchName.safeParse(value).success, false, `name: ${label}`);
    assert.equal(branchPattern.safeParse(value).success, false, `pattern: ${label}`);
  }
  for (const value of ["main", "develop", "release/1.2", "feature/x-y_z", "a".repeat(100)]) {
    assert.equal(branchName.safeParse(value).success, true, value);
    assert.equal(branchPattern.safeParse(value).success, true, value);
  }
});

test("a pattern ending in a ** segment and a slash is refused", () => {
  assert.equal(branchPattern.safeParse("a/**/").success, false);
  assert.equal(branchPattern.safeParse("a/**").success, true);
});

test("matching a pattern of many stars against a long branch that misses is fast", () => {
  const pattern = "*a".repeat(50);
  const branch = `${"a".repeat(99)}b`;
  assert.equal(branchPattern.safeParse(pattern).success, true);
  assert.equal(branchName.safeParse(branch).success, true);
  const started = performance.now();
  assert.equal(matchesBranchPattern(branch, pattern), false);
  assert.equal(matchesBranchPattern(`${"a/".repeat(49)}ab`, `${"**/".repeat(24)}*a*b`), true);
  assert.ok(performance.now() - started < 50, "matching took 50 ms or more");
});

test("only a pattern may use *", () => {
  for (const value of ["release/*", "hotfix/**", "*", "feat*"]) {
    assert.equal(branchPattern.safeParse(value).success, true, value);
    assert.equal(branchName.safeParse(value).success, false, value);
  }
});

const project = async () => (await loadStandards(goldenStandards())).find((item) => item.kind === "project");

test("a project's Git workflow needs a base branch and 1 to 20 unique protected branches", async () => {
  const base = await project();
  const parse = (git) => authoredItemSchema.safeParse({ ...base, git });
  const gitFlow = { base_branch: "develop", protected_branches: ["main", "develop", "release/*", "hotfix/*"] };
  assert.deepEqual(parse(gitFlow).data?.git, gitFlow);
  assert.equal(authoredItemSchema.parse(base).git, undefined);

  const patterns = (count) => Array.from({ length: count }, (_, i) => `release-${i}/*`);
  assert.equal(parse({ base_branch: "main", protected_branches: patterns(20) }).success, true);
  for (const [label, git] of [
    ["no protected branches", { base_branch: "main", protected_branches: [] }],
    ["21 protected branches", { base_branch: "main", protected_branches: patterns(21) }],
    ["a repeated entry", { base_branch: "main", protected_branches: ["main", "release/*", "main"] }],
    ["an entry repeated in another case", { base_branch: "main", protected_branches: ["main", "Main"] }],
    ["a pattern as the base", { base_branch: "release/*", protected_branches: ["main"] }],
    ["an invalid base", { base_branch: "refs/heads/main", protected_branches: ["main"] }],
    ["an invalid pattern", { base_branch: "main", protected_branches: ["main", "release//*"] }],
    ["no base", { protected_branches: ["main"] }],
    ["an unknown field", { ...gitFlow, default: "main" }],
  ]) {
    assert.equal(parse(git).success, false, label);
  }
  const repeated = parse({ base_branch: "main", protected_branches: ["main", "Main"] });
  assert.deepEqual(repeated.error.issues.map(({ path }) => path), [["git", "protected_branches", 1]]);
});

test("linting a project draft with a pattern of many stars is fast", async () => {
  const base = await project();
  const draft = authoredItemSchema.parse({
    ...base, git: { base_branch: `${"a".repeat(99)}b`, protected_branches: ["*a".repeat(50), "main"] },
  });
  lintStandards([base]);
  const started = performance.now();
  const codes = lintStandards([draft]).map(({ code }) => code);
  assert.ok(performance.now() - started < 50, "linting took 50 ms or more");
  assert.ok(codes.includes("project_base_unprotected"), codes.join(", "));
});
