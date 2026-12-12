import type { AuthoredItem } from "@std/core";
import { ListField, TextField } from "../../../shared/ui/fields.tsx";
import { ChoiceSelect } from "../../../shared/ui/primitives.tsx";

type Rule = Extract<AuthoredItem, { kind: "rule" }>;
export const ruleSections = ["content", "details", "scope"] as const;
export type RuleSection = typeof ruleSections[number];

export const RuleFields = ({ rule, setRule, locked, section }: {
  rule: Rule; setRule: (rule: Rule) => void; locked: boolean; section: RuleSection;
}) => {
  const count = (text: string, limit: number) => `${Array.from(text).length} / ${limit} characters`;
  if (section === "content") return <section className="flow" aria-label="Rule content">
      <div className="form-section-title"><h2>Rule content</h2><p>Write the guidance agents should follow.</p></div>
      <TextField label="Summary" value={rule.summary} rows={2} grow onChange={(summary) => setRule({ ...rule, summary })}
        hint={count(rule.summary, 200)} />
      <TextField label="Body" value={rule.body} rows={4} onChange={(body) => setRule({ ...rule, body })}
        hint={count(rule.body, 1200)} />
    </section>;
  if (section === "details") return <section className="flow" aria-label="Rule attributes">
      <div className="form-section-title"><h2>Rule details</h2><p>Set the rule level, owner, and review date.</p></div>
      <div className="configuration-grid">
        {!locked && <TextField label="ID" value={rule.id} onChange={(id) => setRule({ ...rule, id })}
          hint="Use a relative ID such as backend/pagination." />}
        <label className="field"><span>Level</span>
          <ChoiceSelect label="Level" value={rule.level} onValueChange={(level) => setRule({ ...rule, level })}
            options={[{ value: "must", label: "Must" }, { value: "should", label: "Should" }]} />
        </label>
        <TextField label="Owner" value={rule.owner} onChange={(owner) => setRule({ ...rule, owner })} />
        <TextField label="Review by" value={rule.review_by} type="date" onChange={(review_by) => setRule({ ...rule, review_by })} />
      </div>
    </section>;
  return <section className="flow" aria-label="Rule scope">
      <div className="rule-scope-grid">
        <fieldset className="scope-group" aria-describedby="scope-entry-hint">
          <legend>Applicability</legend>
          <div className="configuration-grid">
            <ListField label="Path globs" hint="" values={rule.when.paths}
              onChange={(paths) => setRule({ ...rule, when: { ...rule.when, paths: paths.length ? paths : undefined } })} />
            <TextField label="Slot" value={rule.slot ?? ""} onChange={(slot) => setRule({ ...rule, slot: slot || undefined })} />
            <ListField label="Stacks" hint="" values={rule.when.stacks}
              onChange={(stacks) => setRule({ ...rule, when: { ...rule.when, stacks: stacks.length ? stacks : undefined } })} />
            <ListField label="Projects" hint="" values={rule.when.projects}
              onChange={(projects) => setRule({ ...rule, when: { ...rule.when, projects: projects.length ? projects : undefined } })} />
          </div>
        </fieldset>
        <fieldset className="scope-group" aria-describedby="scope-entry-hint">
          <legend>Task matching</legend>
          <div className="flow">
            <ListField label="Task tags" hint="" values={rule.tasks}
              onChange={(tasks) => setRule({ ...rule, tasks: tasks.length ? tasks : undefined })} />
            <ListField label="Keywords" hint="" values={rule.keywords}
              onChange={(keywords) => setRule({ ...rule, keywords: keywords.length ? keywords : undefined })} />
          </div>
        </fieldset>
      </div>
      <small id="scope-entry-hint" className="muted">All fields are optional. Use one entry per line.</small>
    </section>;
};
