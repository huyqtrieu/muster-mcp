import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const golden = new URL("../../../fixtures/golden/", import.meta.url);

/** A sample Skill as a client would submit it: CRLF and trailing spaces that canonical text drops. */
export const skill = (overrides = {}) => ({
  kind: "skill",
  id: "create-pr",
  name: "Create a pull request",
  description: "Use when a step opens the pull request.",
  body: "# Create a pull request \r\n\r\nPush one new branch, then open the pull request.\r\n",
  classification: { tags: ["delivery"] },
  ...overrides,
});

export const template = (overrides = {}) => ({
  kind: "template",
  id: "pr-description",
  name: "Pull request description",
  description: "The pull request description.",
  body: "## Summary\n\n## Why\n\n## How it was tested\n\n## Risks\n",
  classification: { tags: ["delivery"] },
  ...overrides,
});

/** A sample Command: a prompt an agent runs by name, with CRLF and trailing spaces that canonical text drops. */
export const command = (overrides = {}) => ({
  kind: "command",
  id: "review-pr",
  name: "Review a pull request",
  description: "Review a pull request against the team standards.",
  argument_hint: "[pr-number]",
  body: "Review pull request $ARGUMENTS. \r\n\r\nList blocking findings first.\r\n",
  classification: { tags: ["delivery"] },
  ...overrides,
});

export function goldenStandards() {
  const root = fileURLToPath(new URL("standards/", golden));
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = resolve(entry.parentPath, entry.name);
      return { path: relative(root, file).split(sep).join("/"), text: readFileSync(file, "utf8") };
    });
}
