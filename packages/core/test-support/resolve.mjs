import { compileStandards, loadStandards } from "@std/core";
import { goldenStandards } from "./fixtures.mjs";

export const compileOptions = { version: 1, today: "2026-01-01" };

export function rule(id, fields = {}) {
  return {
    kind: "rule", id, when: {}, level: "should", summary: "Example rule.",
    body: "Example guidance.", owner: "fixture-maintainer", review_by: "2099-01-01",
    ...fields,
  };
}

export function fixture(fields = {}) {
  return {
    kind: "fixture", id: "sample-edit", project: "sample-project", role: "fixture-author",
    path: "src/example.ts", stacks: ["sample-stack"], expect: [], ...fields,
  };
}

export async function compileSample(...authored) {
  const base = (await loadStandards(goldenStandards())).filter(({ kind }) =>
    kind !== "rule" && kind !== "fixture");
  return compileStandards([...base, ...authored], compileOptions);
}
