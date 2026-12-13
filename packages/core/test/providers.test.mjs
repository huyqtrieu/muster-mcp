import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAgentChoice, claudeEffortLevels, effortsFor, providers } from "@std/core";

test("every provider lists a default model that exists", () => {
  for (const provider of Object.values(providers)) {
    assert.ok(provider.models.some((model) => model.id === provider.defaultModel), provider.id);
  }
});

test("Gemini 3.1 Pro only allows low and high", () => {
  assert.deepEqual(effortsFor("antigravity", "Gemini 3.1 Pro").efforts, ["low", "high"]);
});

test("unknown models fall back to provider efforts", () => {
  assert.deepEqual(effortsFor("codex", "gpt-7-x"), { efforts: ["low", "medium", "high", "xhigh", "max", "ultra"], known: false });
});

test("checkAgentChoice flags an unsupported effort with allowed values", () => {
  const issues = checkAgentChoice({ provider: "antigravity", model: "Gemini 3.1 Pro", effort: "medium" });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].severity, "error");
  assert.equal(issues[0].field, "effort");
  assert.ok(issues[0].message.includes("low, high"));
});

test("checkAgentChoice warns, not errors, on an unlisted effort from a summary-confidence provider", () => {
  assert.equal(providers["copilot-cli"].confidence, "summary");
  const issues = checkAgentChoice({ provider: "copilot-cli", model: "gpt-5.4", effort: "max" });
  assert.deepEqual(issues.map(({ severity, field }) => [severity, field]), [["warning", "effort"]]);
  assert.ok(issues[0].message.includes("docs summary"));
  assert.ok(issues[0].message.includes("verify"));
});

test("checkAgentChoice still errors outside a summary provider's provider-wide efforts", () => {
  const copilot = checkAgentChoice({ provider: "copilot-cli", model: "gpt-5.4", effort: "ultra" });
  assert.deepEqual(copilot.map(({ severity, field }) => [severity, field]), [["error", "effort"]]);
  const codex = checkAgentChoice({ provider: "codex", model: "gpt-6.2-sol", effort: "minimal" });
  assert.deepEqual(codex.map(({ severity, field }) => [severity, field]), [["error", "effort"]]);
});

test("checkAgentChoice keeps errors for docs-confidence providers", () => {
  assert.equal(providers.antigravity.confidence, "docs");
  assert.equal(providers["claude-code"].confidence, "docs");
  const issues = checkAgentChoice({ provider: "claude-code", model: "claude-opus-4-6", effort: "xhigh" });
  assert.deepEqual(issues.map(({ severity }) => severity), ["error"]);
});

test("checkAgentChoice warns about custom models", () => {
  const issues = checkAgentChoice({ provider: "claude-code", model: "my-proxy-model" });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].severity, "warning");
  assert.equal(issues[0].field, "model");
});

test("checkAgentChoice rejects unknown providers", () => {
  assert.deepEqual(checkAgentChoice({ provider: "nope" }).map((issue) => issue.field), ["provider"]);
});

test("claudeEffortLevels still matches Claude Code 5.x", () => {
  assert.deepEqual([...claudeEffortLevels], ["low", "medium", "high", "xhigh", "max"]);
});
