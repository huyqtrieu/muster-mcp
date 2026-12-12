import { useState } from "react";
import { classificationFacets, type ClassificationFacet, type ClassificationLabel } from "@std/core/classification";
import { Plus } from "lucide-react";
import { request } from "../../shared/api/authoring.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { Failure, Loading } from "../../shared/ui/feedback.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { Badge, Button, ChoiceSelect, Input } from "../../shared/ui/primitives.tsx";
import { facetNames, labelsPath } from "./classification.ts";
import { ClassificationLabelText } from "./StackIcon.tsx";

const groups = classificationFacets.map((facet) => ({ value: facet, label: facetNames[facet] }));

export const ClassificationAdmin = () => {
  const { state, reload } = useResource<{ labels: ClassificationLabel[] }>(labelsPath);
  const [facet, setFacet] = useState<ClassificationFacet>("stacks");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState<unknown>();
  const add = async () => {
    if (busy || !value.trim()) return;
    setBusy(true);
    setError(undefined);
    setAdded(false);
    try {
      await request<ClassificationLabel>(labelsPath, { method: "POST", body: { facet, value } });
      setValue("");
      setAdded(true);
      reload();
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
    }
  };
  const example = { stacks: "e.g. NestJS", roles: "e.g. reviewer", tags: "e.g. logging" }[facet];
  return <>
    <PageHeading title="Classification" />
    <section className="panel classification-manager" aria-label="Manage shared labels">
      <form className="classification-form" aria-label="Add a shared label" onSubmit={(event) => { event.preventDefault(); void add(); }}>
        <div className="field">
          <label htmlFor="label-facet">Label group</label>
          <ChoiceSelect id="label-facet" label="Label group" value={facet} disabled={busy} options={groups} onValueChange={setFacet} />
        </div>
        <label className="field"><span>Label</span>
          <Input value={value} onChange={(event) => { setValue(event.target.value); setAdded(false); setError(undefined); }}
            disabled={busy} maxLength={128} placeholder={example} required />
        </label>
        <Button type="submit" disabled={busy || !value.trim()}><Plus aria-hidden="true" />{busy ? "Adding..." : "Add label"}</Button>
      </form>
      {added && <div role="status" className="classification-feedback"><span>Label added.</span></div>}
      {error !== undefined && <div className="classification-feedback"><Failure error={error} /></div>}
      {"loading" in state ? <div className="classification-feedback"><Loading what="labels" /></div> : "error" in state ?
        <div className="classification-feedback"><Failure error={state.error} retry={reload} /></div> :
        <table className="data-table classification-table" aria-label="Shared labels">
          <thead><tr><th scope="col">Group</th><th scope="col">Labels</th><th scope="col">Total</th></tr></thead>
          <tbody>{classificationFacets.map((group) => {
            const values = state.data.labels.filter((label) => label.facet === group).map(({ value }) => value);
            return <tr key={group}>
              <th scope="row">{facetNames[group]}</th>
              <td>{values.length ? <ul className="classification-chips">
                {values.map((value) => <li key={value}><Badge variant="outline">
                  <ClassificationLabelText facet={group} value={value} />
                </Badge></li>)}
              </ul> : <span className="muted">No labels</span>}</td>
              <td className="muted">{values.length}</td>
            </tr>;
          })}</tbody>
        </table>}
    </section>
  </>;
};
