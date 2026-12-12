import { useId } from "react";
import { claudeEffortLevels, type AuthoredItem } from "@std/core";
import { ListField, TextField } from "../../../shared/ui/fields.tsx";
import { ChoiceSelect } from "../../../shared/ui/primitives.tsx";

type Agent = Extract<AuthoredItem, { kind: "agent" }>;
type Native = NonNullable<Agent["native"]>;

const effortLabels = {
  low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max",
} satisfies Record<NonNullable<Native["effort"]>, string>;

export const AgentFields = ({ agent, setAgent, locked }: { agent: Agent; setAgent: (next: Agent) => void; locked: boolean }) => {
  const effort = useId();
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
      <TextField label="Instructions" value={agent.instructions} rows={5}
        onChange={(instructions) => setAgent({ ...agent, instructions })} />
      <ListField label="Definition of done" values={agent.done} onChange={(done) => setAgent({ ...agent, done })} />
    </section>
    <section className="flow editor-section" aria-label="Claude Code settings">
      <div className="flow section-intro">
        <h3>Claude Code settings</h3>
        <p className="muted">Optional settings for exported subagents. Saving this draft does not change a running agent.</p>
      </div>
      <div className="field-grid">
        <TextField label="Model" value={settings?.model ?? ""} onChange={(model) => updateNative({ model: model || undefined })}
          hint="Leave blank to use Claude Code's default, or enter an alias (e.g. sonnet) or a model ID." />
        <div className="field">
          <label htmlFor={effort}>Effort</label>
          <ChoiceSelect id={effort} label="Effort" descriptionId={`${effort}-hint`} value={settings?.effort ?? ""}
            onValueChange={(level) => updateNative({ effort: level || undefined })}
            options={[
              { value: "", label: "Use Claude Code default" },
              ...claudeEffortLevels.map((value) => ({ value, label: effortLabels[value] })),
            ]} />
          <small id={`${effort}-hint`}>Available levels depend on the selected model.</small>
        </div>
      </div>
      <TextField label="Claude Code description" value={settings?.description ?? ""}
        onChange={(description) => updateNative({ description })}
        hint="Optional. The export supplies a default description if left blank." />
    </section>
    <details className="fold">
      <summary>Rule and Kit selection</summary>
      <div className="field-grid">
        <ListField label="Rule globs" values={agent.rules} onChange={(rules) => setAgent({ ...agent, rules })} />
        <ListField label="Kits" values={agent.kits} onChange={(kits) => setAgent({ ...agent, kits })} />
        <TextField label="Default task" value={agent.default_task ?? ""}
          onChange={(task) => setAgent({ ...agent, default_task: task || undefined })} />
      </div>
    </details>
  </>;
};
