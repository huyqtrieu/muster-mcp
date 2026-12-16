import { claudeEffortLevels, type AuthoredItem } from "@std/core";
import { ChevronDown } from "lucide-react";
import { ListField, TextField } from "../../../shared/ui/fields.tsx";
import { AgentChoice } from "../../workflows/AgentChoice.tsx";
import { LinkFields } from "./LinkFields.tsx";

type Agent = Extract<AuthoredItem, { kind: "agent" }>;
type Native = NonNullable<Agent["native"]>;
type NativeEffort = NonNullable<Native["effort"]>;

/** Claude Code's "Default" model is what an unset model already means, so choosing it leaves the model out. */
const defaultModel = "default";
const isNativeEffort = (effort: string | undefined): effort is NativeEffort =>
  (claudeEffortLevels as readonly string[]).includes(effort ?? "");

export const AgentFields = ({ agent, setAgent, locked }: { agent: Agent; setAgent: (next: Agent) => void; locked: boolean }) => {
  const settings = agent.native;

  const updateNative = (patch: Partial<Native>) => {
    const native = { description: "", ...settings, ...patch };
    const configured = native.description || native.model || native.effort ||
      native.tools !== undefined || native.disallowedTools !== undefined || native.omit_claude_md !== undefined;
    setAgent({ ...agent, native: configured ? native : undefined });
  };

  return <>
    <section className="flow" aria-label="Profile instructions">
      {!locked && <TextField label="ID" value={agent.id} onChange={(id) => setAgent({ ...agent, id })}
        hint="Use a single role name, such as reviewer." />}
      <TextField label="Instructions" value={agent.instructions} rows={3} grow
        onChange={(instructions) => setAgent({ ...agent, instructions })} />
      <ListField label="Definition of done" values={agent.done} rows={3} onChange={(done) => setAgent({ ...agent, done })} />
    </section>
    <section className="flow editor-section profile-settings" aria-label="Claude Code settings">
      <div className="flow section-intro">
        <h3>Claude Code settings</h3>
        <p className="muted">Optional settings for exported subagents. Saving this draft does not change a running agent.</p>
      </div>
      <AgentChoice providers={["claude-code"]}
        value={{ provider: "claude-code", ...(settings?.model ? { model: settings.model } : {}), ...(settings?.effort ? { effort: settings.effort } : {}) }}
        onChange={({ model, effort }) => updateNative({
          model: model === defaultModel ? undefined : model,
          // The registry only offers Claude Code levels here, so anything else means "use the default".
          effort: isNativeEffort(effort) ? effort : undefined,
        })} />
      <TextField label="Claude Code description" value={settings?.description ?? ""}
        onChange={(description) => updateNative({ description })}
        hint="Optional. The export supplies a default description if left blank." />
    </section>
    <LinkFields item={agent} setItem={setAgent} links={["skills", "templates"]} />
    <details className="fold">
      <summary>Rule and Kit selection<ChevronDown className="disclosure-arrow" aria-hidden="true" /></summary>
      <div className="field-grid">
        <ListField label="Rule globs" values={agent.rules} onChange={(rules) => setAgent({ ...agent, rules })} />
        <ListField label="Kits" values={agent.kits} onChange={(kits) => setAgent({ ...agent, kits })} />
        <TextField label="Default task" value={agent.default_task ?? ""}
          onChange={(task) => setAgent({ ...agent, default_task: task || undefined })} />
      </div>
    </details>
  </>;
};
