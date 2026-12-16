import type { AuthoredItem } from "@std/core";
import type { Kind } from "../../shared/api/authoring.ts";

/** Kinds whose starter is blank, so the form asks for each field rather than offering example values to replace. */
export const blankStarterKinds: ReadonlySet<Kind> = new Set(["rule", "skill", "template", "command"]);

export const starterItem = (kind: Kind, owner: string): AuthoredItem => {
  switch (kind) {
    case "rule": {
      const date = new Date();
      date.setUTCDate(date.getUTCDate() + 90);
      return {
        kind, id: "", when: {}, level: "should", summary: "", body: "", owner,
        review_by: date.toISOString().slice(0, 10),
      };
    }
    case "agent":
      return {
        kind, id: "coder", instructions: "Make the smallest change that satisfies the assignment.",
        done: ["Relevant tests pass."], rules: ["team/**"], kits: [], brief_cap: 6000, skip: false,
      };
    case "stack":
      return { kind, id: "typescript", detect: [{ file: "package.json", dep: "typescript" }], facts: "Run the workspace typecheck." };
    case "kit":
      return {
        kind, id: "review", name: "Review checklist", description: "What to check before approving a change.",
        summary: "Check behavior and boundary cases.", when: {}, files: [{
          path: "checklist.md", bytes: 42, sha256: "13b4ec1dfc86b9192d421b0809ed5167ca1585d7ecbd07ed151559c7da7758f5",
          body: "Check the request and its boundary cases.\n",
        }],
      };
    case "project":
      return {
        kind, id: "example-app", match: { remotes: [], roots: ["**/example-app"] }, mode: "observe",
        config: { test: "pnpm test", lint: "pnpm lint" }, ungated: [], stack_overrides: {}, log_paths: false,
      };
    case "settings":
      return {
        kind, id: "settings", brief_chars: 6000, read_chars: 4000, pull_chars: 8000, compact_chars: 8000,
        inject_on_read: false, tasks: { pagination: ["paging", "cursor"] },
      };
    case "fixture":
      return {
        kind, id: "paging-in-scope", project: "example-app", role: "coder", path: "src/paging.ts",
        stacks: ["typescript"], task: "Check paging boundaries", expect: ["team/check-boundaries"],
      };
    case "workflow":
      return {
        kind, id: "team/plan-implement-review", name: "Plan, implement, review",
        steps: [
          { id: "plan", label: "Plan", type: "agent", agent: { provider: "claude-code" } },
          { id: "implement", label: "Implement", type: "agent", inputs: ["plan"], agent: { provider: "codex" } },
          { id: "review", label: "Review", type: "gate", independent_of: "implement" },
        ],
        edges: [
          { from: "plan", to: "implement" },
          { from: "implement", to: "review" },
          { from: "review", to: "implement", when: "changes_requested", max_rounds: 3 },
        ],
      };
    // The ID follows the name as it is typed, so these start blank and show examples as placeholders.
    case "skill":
    case "template":
    case "command":
      return { kind, id: "", name: "", description: "", body: "" };
  }
};
