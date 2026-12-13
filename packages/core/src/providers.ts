import type { WorkflowClient } from "./workflow.ts";

export const effortLevels = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"] as const;
export type Effort = typeof effortLevels[number];

export type ProviderModel = {
  id: string;
  label: string;
  efforts: readonly Effort[];
  defaultEffort?: Effort;
  alias?: true;
  resolvesTo?: string;
  latest?: true;
  legacy?: true;
};

export type Provider = {
  id: WorkflowClient;
  label: string;
  source: string;
  verifiedAt: string;
  confidence: "docs" | "summary";
  defaultModel: string;
  models: readonly ProviderModel[];
  effortLabels?: Partial<Record<Effort, string>>;
  providerEfforts: readonly Effort[];
};

const verifiedAt = "2026-12-12";

const lmhxm = ["low", "medium", "high", "xhigh", "max"] as const;
const lmhm = ["low", "medium", "high", "max"] as const;
const lmhx = ["low", "medium", "high", "xhigh"] as const;
const lmh = ["low", "medium", "high"] as const;

const claudeCode: Provider = {
  id: "claude-code",
  label: "Claude Code",
  source: "https://code.claude.com/docs/en/model-config",
  verifiedAt,
  confidence: "docs",
  defaultModel: "default",
  providerEfforts: lmhxm,
  models: [
    { id: "default", label: "Default", alias: true, efforts: lmhxm, defaultEffort: "medium" },
    { id: "opus", label: "Opus (latest)", alias: true, resolvesTo: "claude-opus-5-5", efforts: lmhxm, defaultEffort: "medium" },
    { id: "sonnet", label: "Sonnet (latest)", alias: true, resolvesTo: "claude-sonnet-5-5", efforts: lmhxm, defaultEffort: "medium" },
    { id: "haiku", label: "Haiku (latest)", alias: true, resolvesTo: "claude-haiku-5-5", efforts: lmhxm, defaultEffort: "medium" },
    { id: "fable", label: "Fable (latest)", alias: true, resolvesTo: "claude-fable-5-2", efforts: lmhxm, defaultEffort: "medium" },
    { id: "opusplan", label: "Opus plan, Sonnet execute", alias: true, efforts: lmhxm },
    { id: "opus[1m]", label: "Opus, 1M context", alias: true, efforts: lmhxm },
    { id: "sonnet[1m]", label: "Sonnet, 1M context", alias: true, efforts: lmhxm },
    { id: "claude-opus-5-5", label: "Claude Opus 5.5", latest: true, efforts: lmhxm, defaultEffort: "medium" },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", latest: true, efforts: lmhxm, defaultEffort: "medium" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", latest: true, efforts: lmhxm, defaultEffort: "medium" },
    { id: "claude-fable-5-2", label: "Claude Fable 5.2", latest: true, efforts: lmhxm, defaultEffort: "medium" },
    { id: "claude-opus-4-6", label: "Claude Opus 4.6", legacy: true, efforts: lmhm },
    { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6", legacy: true, efforts: lmhm },
  ],
};

const copilotAnthropic = (id: string, label: string, extra: Partial<ProviderModel> = {}): ProviderModel => ({ id, label, efforts: lmhxm, ...extra });
const copilotOther = (id: string, label: string): ProviderModel => ({ id, label, efforts: lmhx });

const copilotCli: Provider = {
  id: "copilot-cli",
  label: "GitHub Copilot CLI",
  source: "https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference",
  verifiedAt,
  confidence: "summary",
  defaultModel: "claude-sonnet-5.5",
  providerEfforts: ["none", "minimal", "low", "medium", "high", "xhigh", "max"],
  models: [
    { id: "auto", label: "Auto", alias: true, efforts: lmhx },
    copilotAnthropic("claude-sonnet-5.5", "Claude Sonnet 5.5"),
    copilotAnthropic("claude-opus-5.5", "Claude Opus 5.5"),
    copilotAnthropic("claude-haiku-5.5", "Claude Haiku 5.5"),
    copilotAnthropic("claude-haiku-4.5", "Claude Haiku 4.5"),
    copilotOther("gpt-6.2-sol", "GPT-6.2 Sol"),
    copilotOther("gpt-6.1-sol", "GPT-6.1 Sol"),
    copilotOther("gpt-6.1-terra", "GPT-6.1 Terra"),
    copilotOther("gpt-6.2-astra", "GPT-6.2 Astra"),
    copilotOther("gpt-6-astra", "GPT-6 Astra"),
    copilotOther("gpt-6-luna", "GPT-6 Luna"),
    copilotOther("gpt-5.4", "GPT-5.4"),
    copilotOther("gpt-5.3-codex", "GPT-5.3 Codex"),
    copilotOther("gemini-4-hydrogen", "Gemini 4 Hydrogen"),
    copilotOther("gemini-3.8-flash", "Gemini 3.8 Flash"),
    copilotOther("gemini-3.7-flash", "Gemini 3.7 Flash"),
  ],
};

const codexEfforts = ["low", "medium", "high", "xhigh", "max", "ultra"] as const;

const codex: Provider = {
  id: "codex",
  label: "OpenAI Codex",
  source: "https://learn.chatgpt.com/docs/config-file/config-reference",
  verifiedAt,
  confidence: "summary",
  defaultModel: "account-default",
  providerEfforts: codexEfforts,
  models: [
    { id: "account-default", label: "Account default", alias: true, efforts: codexEfforts },
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", efforts: codexEfforts },
  ],
};

const antigravityModel = (label: string, efforts: readonly Effort[], defaultEffort: Effort | undefined = "medium"): ProviderModel => ({
  id: label,
  label,
  efforts,
  ...(defaultEffort ? { defaultEffort } : {}),
});

const antigravity: Provider = {
  id: "antigravity",
  label: "Google Antigravity",
  source: "https://antigravity.google/docs/models",
  verifiedAt,
  confidence: "docs",
  defaultModel: "Gemini 4 Neon",
  effortLabels: { xhigh: "Extra" },
  providerEfforts: lmhx,
  models: [
    antigravityModel("Gemini 4 Neon", lmhx),
    antigravityModel("Gemini 4 Hydrogen", lmhx),
    antigravityModel("Gemini 4 Carbon", lmh),
    antigravityModel("Gemini 4 Argon", lmh),
    antigravityModel("Gemini 3.8 Flash", lmh),
    antigravityModel("Gemini 3.7 Flash", lmh),
    antigravityModel("Gemini 3.6 Flash", lmh),
    antigravityModel("Gemini 3.1 Pro", ["low", "high"], "high"),
    antigravityModel("Claude Opus 5.5", lmh),
    antigravityModel("Orchestrator (Neon)", [], undefined),
  ],
};

export const providers: Readonly<Record<WorkflowClient, Provider>> = {
  "claude-code": claudeCode,
  "copilot-cli": copilotCli,
  codex,
  antigravity,
};

export function effortsFor(provider: WorkflowClient, model: string): { efforts: readonly Effort[]; known: boolean } {
  const entry = providers[provider];
  const found = entry.models.find((candidate) => candidate.id === model);
  return found ? { efforts: found.efforts, known: true } : { efforts: entry.providerEfforts, known: false };
}

export type AgentChoiceIssue = { severity: "error" | "warning"; field: "provider" | "model" | "effort"; message: string };

export function checkAgentChoice(choice: { provider: string; model?: string; effort?: string }): AgentChoiceIssue[] {
  if (!Object.hasOwn(providers, choice.provider)) {
    return [{ severity: "error", field: "provider", message: `Unknown provider "${choice.provider}". Use one of: ${Object.keys(providers).join(", ")}.` }];
  }
  const provider = providers[choice.provider as WorkflowClient];
  const issues: AgentChoiceIssue[] = [];
  const model = choice.model ?? provider.defaultModel;
  const { efforts, known } = effortsFor(provider.id, model);
  if (choice.model !== undefined && !known) {
    issues.push({ severity: "warning", field: "model", message: `Model "${choice.model}" is not in the ${provider.label} registry; treating it as a custom model.` });
  }
  if (choice.effort !== undefined) {
    if (!(effortLevels as readonly string[]).includes(choice.effort)) {
      issues.push({ severity: "error", field: "effort", message: `Unknown effort "${choice.effort}". Use one of: ${effortLevels.join(", ")}.` });
    } else if (!efforts.includes(choice.effort as Effort)) {
      const allowed = efforts.length ? efforts.join(", ") : "none (this model takes no effort setting)";
      // A summary-confidence model list may be incomplete, so an effort the provider supports elsewhere is only a warning.
      if (known && provider.confidence === "summary" && provider.providerEfforts.includes(choice.effort as Effort)) {
        issues.push({ severity: "warning", field: "effort", message:
          `Effort "${choice.effort}" is not listed for ${model} in a docs summary; verify it with ${provider.label}. Listed: ${allowed}.` });
      } else {
        issues.push({ severity: "error", field: "effort", message: `Effort "${choice.effort}" is not supported by ${model}. Allowed: ${allowed}.` });
      }
    }
  }
  return issues;
}
