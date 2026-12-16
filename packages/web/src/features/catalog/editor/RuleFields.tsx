import { useContext, useState } from "react";
import type { AuthoredItem } from "@std/core";
import { classificationSelectionLimit, type ClassificationLabel } from "@std/core/classification";
import { useResource } from "../../../shared/hooks/use-resource.ts";
import { visibleText } from "../../../shared/text.ts";
import { ListField, TextField } from "../../../shared/ui/fields.tsx";
import { Button, ChoiceSelect } from "../../../shared/ui/primitives.tsx";
import { ClassificationEnabled, labelsPath } from "../../classification/classification.ts";

type Rule = Extract<AuthoredItem, { kind: "rule" }>;
export const ruleSections = ["content", "details", "scope"] as const;
export type RuleSection = typeof ruleSections[number];
/** The tab that holds a field of a Rule, so a changed field can mark its tab. */
export const ruleSectionOf = (path: string[]): RuleSection => {
  const field = path[0] ?? "";
  if (["when", "tasks", "keywords", "slot"].includes(field)) return "scope";
  return ["summary", "body", "id", "kind"].includes(field) ? "content" : "details";
};
export const ruleLimits = { summary: 200, body: 1200 } as const;

/** A Stack and a Tech stack label name the same stack when they match ignoring case and anything but letters and digits. */
const stackName = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/**
 * When the Stacks that decide selection name a registered Tech stack label the Rule doesn't carry, one line offers to add
 * it, so the Library lists the Rule under that stack. The label lives with the other labels on the Details tab and, like
 * them, never changes selection.
 */
const StackLabelHint = ({ rule, setRule }: { rule: Rule; setRule: (rule: Rule) => void }) => {
  const { state } = useResource<{ labels: ClassificationLabel[] }>(labelsPath);
  if (!("data" in state)) return null;
  const carried = rule.classification?.stacks ?? [];
  const named = new Set((rule.when.stacks ?? []).map(stackName).filter(Boolean));
  const room = classificationSelectionLimit - carried.length;
  const missing = [...new Set(state.data.labels.filter((label) => label.facet === "stacks" && named.has(stackName(label.value))
    && !carried.includes(label.value)).map((label) => label.value))].slice(0, Math.max(room, 0));
  if (!missing.length) return null;
  const names = new Intl.ListFormat("en", { type: "conjunction" }).format(missing.map((label) => visibleText(label)));
  return <p className="stack-label-hint">
    <span>{missing.length === 1
      ? `Add the Tech stack label ${names} to list this Rule under ${names} in the Library.`
      : `Add the Tech stack labels ${names} to list this Rule under them in the Library.`}</span>
    <Button type="button" variant="outline" onClick={() => setRule({
      ...rule, classification: { ...rule.classification, stacks: [...carried, ...missing].sort() },
    })}>{missing.length === 1 ? "Add label" : "Add labels"}</Button>
  </p>;
};

export const RuleFields = ({ rule, setRule, locked, section }: {
  rule: Rule; setRule: (rule: Rule) => void; locked: boolean; section: RuleSection;
}) => {
  const classificationEnabled = useContext(ClassificationEnabled);
  // Ask for a summary once the author has written or cleared one, not on a fresh, untouched form.
  const [summaryTouched, setSummaryTouched] = useState(rule.summary !== "");
  const length = (text: string) => Array.from(text).length;
  const count = (text: string, limit: number) => `${length(text)} / ${limit} characters`;
  if (section === "content") return <section className="flow" aria-label="Rule content">
      <p className="section-help">Write the guidance agents should follow.</p>
      {!locked && <TextField label="ID" value={rule.id} onChange={(id) => setRule({ ...rule, id })}
        placeholder="e.g. backend/pagination" hint="A relative path that names this Rule. It can’t change after the first save." />}
      <TextField label="Summary" value={rule.summary} rows={2} grow onChange={(summary) => { setSummaryTouched(true); setRule({ ...rule, summary }); }}
        placeholder="e.g. Use cursors for collection endpoints."
        error={summaryTouched && rule.summary.trim() === "" ? "Enter a summary. Reviewers and agents read it first." : undefined}
        hint={count(rule.summary, ruleLimits.summary)} hintOver={length(rule.summary) > ruleLimits.summary} />
      <TextField label="Body" value={rule.body} rows={4} grow onChange={(body) => setRule({ ...rule, body })}
        placeholder="e.g. Return an opaque next cursor. Cover empty pages and the final page."
        hint={count(rule.body, ruleLimits.body)} hintOver={length(rule.body) > ruleLimits.body} />
    </section>;
  if (section === "details") return <section className="flow" aria-label="Rule attributes">
      <p className="section-help">Set the rule level, owner, and review date.</p>
      <div className="configuration-grid">
        <label className="field"><span>Level</span>
          <ChoiceSelect label="Level" value={rule.level} onValueChange={(level) => setRule({ ...rule, level })}
            options={[{ value: "must", label: "Must" }, { value: "should", label: "Should" }]} />
          <small>Must is required guidance. Only a Should with an empty body can switch off its slot.</small>
        </label>
        <TextField label="Owner" value={rule.owner} onChange={(owner) => setRule({ ...rule, owner })}
          hint="Who keeps this Rule current." />
        <TextField label="Review by" value={rule.review_by} type="date" onChange={(review_by) => setRule({ ...rule, review_by })}
          hint="When the owner should check this Rule again." />
      </div>
    </section>;
  return <section className="flow" aria-label="Rule scope">
      <p className="section-help">Decide when agents receive this Rule. Leave every field blank to apply it everywhere.</p>
      <div className="rule-scope-grid">
        <fieldset className="scope-group" aria-describedby="scope-entry-hint">
          <legend>Applicability</legend>
          <div className="configuration-grid">
            <ListField label="Path globs" hint="Applies when a target file matches." placeholder="e.g. src/api/**" values={rule.when.paths}
              onChange={(paths) => setRule({ ...rule, when: { ...rule.when, paths: paths.length ? paths : undefined } })} />
            <TextField label="Slot" value={rule.slot ?? ""} placeholder={rule.id || "e.g. api/pagination"}
              hint="Rules sharing a slot replace each other. Blank uses the Rule ID."
              onChange={(slot) => setRule({ ...rule, slot: slot || undefined })} />
            <ListField label="Stacks" hint="Applies when the repository has one of these Stacks." placeholder="e.g. typescript" values={rule.when.stacks}
              onChange={(stacks) => setRule({ ...rule, when: { ...rule.when, stacks: stacks.length ? stacks : undefined } })} />
            <ListField label="Projects" hint="Applies only in these Projects." placeholder="e.g. example-app" values={rule.when.projects}
              onChange={(projects) => setRule({ ...rule, when: { ...rule.when, projects: projects.length ? projects : undefined } })} />
          </div>
        </fieldset>
        <fieldset className="scope-group" aria-describedby="scope-entry-hint">
          <legend>Task matching</legend>
          <div className="flow">
            <ListField label="Task tags" hint="Applies when the task has one of these tags from Settings." placeholder="e.g. bugfix" values={rule.tasks}
              onChange={(tasks) => setRule({ ...rule, tasks: tasks.length ? tasks : undefined })} />
            <ListField label="Keywords" hint="Applies when the task text contains one of these words or phrases." placeholder="e.g. pagination"
              values={rule.keywords}
              onChange={(keywords) => setRule({ ...rule, keywords: keywords.length ? keywords : undefined })} />
          </div>
        </fieldset>
      </div>
      {classificationEnabled && <StackLabelHint rule={rule} setRule={setRule} />}
      <small id="scope-entry-hint" className="muted">All fields are optional. Use one entry per line.</small>
    </section>;
};
