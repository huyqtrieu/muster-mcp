export function rule(id, body = "Return a cursor for the next page.") {
  return {
    kind: "rule", id, when: {}, level: "must", summary: "Use cursors", body,
    owner: "Team", review_by: "2099-01-01",
  };
}

export const skill = (id, body = "# Create a pull request\n\nPush one new branch, then open the pull request.\n") => ({
  kind: "skill", id, name: "Create a pull request", description: "Use when a step opens the pull request.", body,
});

export const template = (id, body = "## Summary\n\n## Why\n\n## How it was tested\n\n## Risks\n") => ({
  kind: "template", id, name: "Pull request description", description: "The pull request description.", body,
});

export const command = (id, body = "Review pull request $ARGUMENTS and list the risks.\n") => ({
  kind: "command", id, name: "Review a pull request", description: "Review a pull request.", body, argument_hint: "<pull request number>",
});

export function workflow(id) {
  const agent = (extra = {}) => ({ provider: "claude-code", ...extra });
  return {
    kind: "workflow", id, name: "Plan, Implement, Review",
    steps: [
      { id: "plan", label: "Plan", type: "agent", agent: agent({ output: "plan.md" }) },
      { id: "implement", label: "Implement", type: "agent", inputs: ["plan"], agent: agent() },
      // A gate may send work back on "changes_requested" without the patch input a review agent step needs.
      { id: "review", label: "Review", type: "gate", independent_of: "implement" },
    ],
    edges: [
      { from: "plan", to: "implement" },
      { from: "implement", to: "review" },
      { from: "review", to: "implement", when: "changes_requested", max_rounds: 3 },
    ],
  };
}

export const keyFor = ({ kind, id }) => `${kind}:${id}`;
export const itemPath = (key) => `/api/items/${encodeURIComponent(key)}`;

export function save(api, identity, item, etag = "*", key = keyFor(item)) {
  return api.request(`${itemPath(key)}/draft`, {
    ...identity, method: "PUT", headers: { "If-Match": etag }, json: item,
  });
}
