import { useRef, useState } from "react";
import { classificationFacets, type ClassificationFacet, type ClassificationLabel } from "@std/core/classification";
import { Plus } from "lucide-react";
import { request } from "../../shared/api/authoring.ts";
import { visibleText } from "../../shared/text.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { Failure } from "../../shared/ui/feedback.tsx";
import { ClassificationTableSkeleton } from "../../shared/ui/skeletons.tsx";
import { pageNotes } from "../../shared/page-notes.ts";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { Badge, Button, ChoiceSelect, Input } from "../../shared/ui/primitives.tsx";
import { facetNames, labelsPath } from "./classification.ts";
import { ClassificationLabelText } from "./StackIcon.tsx";

const groups = classificationFacets.map((facet) => ({ value: facet, label: facetNames[facet] }));
const groupNames = groups.map(({ label }) => label);
/** A label sent to the server and not yet answered, shown in its group at once. */
type PendingLabel = ClassificationLabel & { attempt: number };
/** An add the server refused, kept with its label so each failure line says which label it is about. */
type Refusal = { label: PendingLabel; problem: unknown };
const sameLabel = (a: ClassificationLabel, b: ClassificationLabel) => a.facet === b.facet && a.value === b.value;

/**
 * Shared labels by group. Adding one is optimistic, since labels never affect Rule selection: the chip shows at once,
 * pending, and the field clears for the next label; a refusal takes the chip out and puts its text back in the field.
 */
export const ClassificationAdmin = () => {
  const { state, reload, stale } = useResource<{ labels: ClassificationLabel[] }>(labelsPath);
  const [facet, setFacet] = useState<ClassificationFacet>("stacks");
  const [value, setValue] = useState("");
  const [pending, setPending] = useState<PendingLabel[]>([]);
  // Labels the server confirmed, kept until the reload that follows lists them, so a confirmed chip never blinks out.
  const [confirmed, setConfirmed] = useState<ClassificationLabel[]>([]);
  const [added, setAdded] = useState(false);
  const [refusals, setRefusals] = useState<Refusal[]>([]);
  const attempts = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  const add = async () => {
    const text = value;
    if (!text.trim()) return;
    const label: PendingLabel = { facet, value: text.trim(), attempt: ++attempts.current };
    setPending((current) => [...current, label]);
    setValue("");
    setRefusals([]);
    setAdded(false);
    // Ready for the next label, whether it was sent with Enter or with the button.
    field.current?.focus();
    try {
      const saved = await request<ClassificationLabel>(labelsPath, { method: "POST", body: { facet, value: text } });
      setConfirmed((current) => [...current, { facet: saved.facet, value: saved.value }]);
      setAdded(true);
      reload();
    } catch (problem) {
      // The field gets its text, and the group its choice, back unless a new label has been typed in since.
      if (!field.current?.value.trim()) {
        setValue(text);
        setFacet(label.facet);
      }
      setRefusals((current) => [...current, { label, problem }]);
    } finally {
      setPending((current) => current.filter((entry) => entry.attempt !== label.attempt));
    }
  };
  // Once data has shown, a reload keeps it in place, busy, instead of falling back to the loader.
  const data = "data" in state ? state.data : stale;
  const refreshing = !("data" in state) && data !== undefined;
  const listed = data ? [...data.labels, ...confirmed.filter((label) => !data.labels.some((entry) => sameLabel(entry, label)))] : [];
  const example = { stacks: "e.g. NestJS", roles: "e.g. reviewer", tags: "e.g. logging" }[facet];
  return <>
    <PageHeading title="Classification" />
    <p className="page-note">{pageNotes.classification}</p>
    <section className="panel classification-manager" aria-label="Manage shared labels">
      <div className="classification-side">
        <form className="classification-form" aria-label="Add a shared label" onSubmit={(event) => { event.preventDefault(); void add(); }}>
          <div className="field">
            <label htmlFor="label-facet">Label group</label>
            <ChoiceSelect id="label-facet" label="Label group" value={facet} options={groups} onValueChange={setFacet} />
          </div>
          <label className="field"><span>Label</span>
            <Input ref={field} value={value} onChange={(event) => { setValue(event.target.value); setAdded(false); setRefusals([]); }}
              maxLength={128} placeholder={example} required />
          </label>
          <Button type="submit" disabled={!value.trim()}><Plus aria-hidden="true" />Add label</Button>
        </form>
        {added && <div role="status" className="classification-feedback"><span>Label added.</span></div>}
        {refusals.map(({ label, problem }) => <div key={label.attempt} className="classification-feedback"><Failure error={problem}>
          <p>“{visibleText(label.value)}” wasn’t added to {facetNames[label.facet]}.</p>
        </Failure></div>)}
      </div>
      <div className="classification-main">
        {"error" in state ? <div className="classification-feedback"><Failure error={state.error} retry={reload} /></div> :
          data === undefined ? <ClassificationTableSkeleton groups={groupNames} /> :
          <table className="data-table classification-table" aria-label="Shared labels" aria-busy={refreshing || undefined}>
            <thead><tr><th scope="col">Group</th><th scope="col">Labels</th></tr></thead>
            <tbody>{classificationFacets.map((group) => {
              const values = listed.filter((label) => label.facet === group).map(({ value }) => value);
              const adding = pending.filter((label) => label.facet === group);
              return <tr key={group}>
                <th scope="row">{facetNames[group]}</th>
                <td>{values.length || adding.length ? <ul className="classification-chips">
                  {values.map((value) => <li key={value}><Badge variant="outline">
                    <ClassificationLabelText facet={group} value={value} literal />
                  </Badge></li>)}
                  {adding.map((label) => <li key={`pending-${label.attempt}`} className="classification-chip-pending"><Badge variant="outline">
                    <ClassificationLabelText facet={group} value={label.value} literal /><span className="sr-only"> (adding)</span>
                  </Badge></li>)}
                </ul> : <span className="muted">No labels yet</span>}</td>
              </tr>;
            })}</tbody>
          </table>}
      </div>
    </section>
  </>;
};
