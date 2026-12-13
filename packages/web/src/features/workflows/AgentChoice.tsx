import { checkAgentChoice, effortsFor, providers as registry, type Effort, type Provider, type ProviderModel } from "@std/core/providers";
import type { WorkflowClient } from "@std/core/workflow";
import { useId, useState } from "react";
import { visibleText } from "../../shared/text.ts";
import { TextField } from "../../shared/ui/fields.tsx";
import { ChoiceSelect } from "../../shared/ui/primitives.tsx";

export type AgentChoiceValue = { provider: string; model?: string; effort?: string };

const effortNames: Record<Effort, string> = {
  none: "None", minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max", ultra: "Ultra",
};

const isClient = (provider: string): provider is WorkflowClient => Object.hasOwn(registry, provider);

/** An effort in the provider's own words, such as Antigravity's "Extra" for xhigh. */
export const effortName = (provider: string, effort: string) => {
  const own = isClient(provider) ? registry[provider].effortLabels?.[effort as Effort] : undefined;
  return own ?? (Object.hasOwn(effortNames, effort) ? effortNames[effort as Effort] : effort);
};

/** Picked in place of a registry model; it starts with a NUL character, which no model ID contains. */
const customModel = "\0custom";
/** Leaves effort out, so the client's own default applies. */
const clientDefault = "";

const modelGroups = (provider: Provider) => {
  const option = (model: ProviderModel) => ({ value: model.id, label: model.label });
  return [
    { group: "Latest (alias)", options: provider.models.filter((model) => model.alias).map(option) },
    { group: "Pinned", options: provider.models.filter((model) => !model.alias && !model.legacy).map(option) },
    { group: "Legacy", options: provider.models.filter((model) => model.legacy).map(option) },
  ].filter((group) => group.options.length > 0);
};

/**
 * Provider, then model, then effort. Each choice limits the next: a provider switch that leaves the model
 * unavailable resets it to the provider's default, and an effort the new model rejects falls back to that model's default.
 * Resets are announced politely, because the controls change without the author touching them.
 */
export function AgentChoice({ value, onChange, providers: offered = Object.keys(registry) as WorkflowClient[] }: {
  value: AgentChoiceValue;
  /** `typing` is "model" while the author types a custom model ID, so an editor can treat the keystrokes as one edit. */
  onChange: (next: AgentChoiceValue, typing?: "model") => void;
  providers?: WorkflowClient[];
}) {
  const id = useId();
  const [customPicked, setCustomPicked] = useState(false);
  // What the author typed, kept as typed: the stored model is trimmed, and a prefix may match a registry ID on the way.
  const [customText, setCustomText] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const provider = isClient(value.provider) ? registry[value.provider] : undefined;

  /** Keeps the effort when the model takes it; otherwise falls back to the model's default and says so. */
  const settle = (target: Provider, model: string | undefined, effort: string | undefined): AgentChoiceValue => {
    const choice = { provider: target.id, ...(model !== undefined ? { model } : {}) };
    const { efforts } = effortsFor(target.id, model ?? target.defaultModel);
    if (effort === undefined || efforts.includes(effort as Effort)) return { ...choice, ...(effort !== undefined ? { effort } : {}) };
    const entry = target.models.find((candidate) => candidate.id === (model ?? target.defaultModel));
    const fallback = entry?.defaultEffort;
    setAnnouncement(`${visibleText(entry?.label ?? model ?? target.defaultModel)} doesn’t offer ${effortName(target.id, effort)}, so the effort is now `
      + (fallback ? `${effortName(target.id, fallback)}.` : efforts.length ? `the ${target.label} default.` : "not set."));
    return { ...choice, ...(fallback ? { effort: fallback } : {}) };
  };

  const chooseProvider = (client: WorkflowClient) => {
    if (client === value.provider) return;
    const next = registry[client];
    const current = value.model ?? provider?.defaultModel;
    setCustomPicked(false);
    setCustomText(null);
    if (current !== undefined && next.models.some((model) => model.id === current)) {
      onChange(settle(next, value.model, value.effort));
      return;
    }
    const fallback = next.models.find((model) => model.id === next.defaultModel);
    const effort = fallback?.defaultEffort;
    onChange({ provider: client, model: next.defaultModel, ...(effort ? { effort } : {}) });
    const was = current === undefined ? "the current model" : visibleText(provider?.models.find((model) => model.id === current)?.label ?? current);
    setAnnouncement(`${next.label} doesn’t offer ${was}, so the model is now ${fallback?.label ?? next.defaultModel}`
      + (effort ? ` and the effort ${effortName(client, effort)}.` : "."));
  };

  const providerField = offered.length > 1 && <div className="field">
    <label htmlFor={`${id}-provider`}>Provider</label>
    <ChoiceSelect id={`${id}-provider`} label="Provider" value={provider?.id ?? null} placeholder="Choose a provider"
      options={offered.map((client) => ({ value: client, label: registry[client].label }))} onValueChange={chooseProvider} />
  </div>;
  const status = <p className="sr-only" role="status" aria-live="polite">{announcement}</p>;

  if (!provider) return <div className="agent-choice">
    {providerField}
    <p className="field-error">Unknown provider <code>{visibleText(value.provider)}</code>. Choose one of the listed providers.</p>
    {status}
  </div>;

  const modelId = value.model ?? provider.defaultModel;
  const model = provider.models.find((entry) => entry.id === modelId);
  const custom = customPicked || !model;
  const { efforts } = effortsFor(provider.id, modelId);
  const effortOptions = efforts.map((effort): { value: string; label: string } => ({
    value: effort, label: effortName(provider.id, effort) + (effort === model?.defaultEffort ? " (default)" : ""),
  }));
  if (value.effort !== undefined && !efforts.includes(value.effort as Effort)) {
    effortOptions.push({ value: value.effort, label: `${effortName(provider.id, value.effort)} (not offered)` });
  }
  const issues = checkAgentChoice(value);
  const modelWarning = issues.find((issue) => issue.field === "model");
  const effortIssue = issues.find((issue) => issue.field === "effort");
  const showModelId = model !== undefined && !custom && model.id !== model.label;
  // The typed text stands while it still matches the stored model; after an undo, the stored model wins.
  const typed = customText !== null && customText.trim() === (value.model ?? "") ? customText : model ? "" : value.model ?? "";

  return <div className="agent-choice">
    {providerField}
    <div className="agent-choice-row">
      <div className="field agent-choice-model">
        <label htmlFor={`${id}-model`}>Model</label>
        <ChoiceSelect id={`${id}-model`} label="Model" descriptionId={showModelId ? `${id}-model-hint` : undefined}
          value={custom ? customModel : modelId}
          options={[...modelGroups(provider), { value: customModel, label: "Custom model…" }]}
          onValueChange={(picked) => {
            if (picked === customModel) {
              setCustomPicked(true);
              setCustomText("");
              return;
            }
            setCustomPicked(false);
            setCustomText(null);
            onChange(settle(provider, picked, value.effort));
          }} />
        {showModelId && <small id={`${id}-model-hint`}>
          <code>{model.id}</code>{model.resolvesTo && <> resolves to <code>{model.resolvesTo}</code></>}
        </small>}
      </div>
      <div className="field agent-choice-effort">
        <label htmlFor={`${id}-effort`}>Effort</label>
        <ChoiceSelect id={`${id}-effort`} label="Effort" disabled={efforts.length === 0}
          value={efforts.length === 0 ? null : value.effort ?? clientDefault}
          // Base UI reads "" as no choice and would show a placeholder over "Use … default", so only a disabled menu has one.
          placeholder={efforts.length === 0 ? "This model has no effort setting" : undefined}
          options={[{ value: clientDefault, label: `Use ${provider.label} default` }, ...effortOptions]}
          onValueChange={(effort) => {
            const { effort: _dropped, ...rest } = value;
            onChange(effort === clientDefault ? rest : { ...rest, effort });
          }} />
        {effortIssue && <small className="field-error">{effortIssue.message}</small>}
      </div>
    </div>
    {custom && <>
      <TextField label="Custom model ID" value={typed}
        hint={`Enter the model ID exactly as ${provider.label} expects it.`}
        onChange={(text) => {
          setCustomPicked(true);
          setCustomText(text);
          onChange(settle(provider, text.trim() || undefined, value.effort), "model");
        }} />
      {modelWarning && <p className="notice warning" role="note">{modelWarning.message} It offers every effort level {provider.label} lists.</p>}
    </>}
    <p className="agent-choice-source">
      Checked against <a href={provider.source} target="_blank" rel="noreferrer">{provider.label} docs</a>
      {" on "}<time dateTime={provider.verifiedAt}>{provider.verifiedAt}</time>
      {provider.confidence === "summary" ? ", from a docs summary; verify." : "."}
    </p>
    {status}
  </div>;
}
