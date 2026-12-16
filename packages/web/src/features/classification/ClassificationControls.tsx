import { useId } from "react";
import { classificationFacets, classificationSelectionLimit, type Classification, type ClassificationLabel } from "@std/core/classification";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { Failure } from "../../shared/ui/feedback.tsx";
import { Badge, ChoiceMultiSelect, Skeleton } from "../../shared/ui/primitives.tsx";
import { LoadingStatus } from "../../shared/ui/skeletons.tsx";
import { facetNames, labelsPath } from "./classification.ts";
import { classificationLabelName, ClassificationLabelText, StackIcon } from "./StackIcon.tsx";

export const classificationCount = (value?: Classification) =>
  classificationFacets.reduce((total, facet) => total + (value?.[facet]?.length ?? 0), 0);

export const ClassificationChips = ({ value, selected, limit = 3 }: {
  value?: Classification; selected?: Classification; limit?: number;
}) => {
  const selections = classificationFacets.flatMap((facet) => (value?.[facet] ?? []).map((label) => ({ facet, label })));
  if (!selections.length) return null;
  const prioritized = classificationFacets.flatMap((facet) => {
    const match = selections.find((entry) => entry.facet === facet && selected?.[facet]?.includes(entry.label));
    return match ? [match] : [];
  });
  const chips = [...prioritized, ...selections.filter((entry) => !prioritized.includes(entry))];
  return <span className="classification-chips">
    {chips.slice(0, limit).map(({ facet, label }) => <Badge key={`${facet}:${label}`} variant="outline"
      title={`${facetNames[facet]}: ${classificationLabelName(facet, label)}`}><ClassificationLabelText facet={facet} value={label} /></Badge>)}
    {selections.length > limit && <Badge>+{selections.length - limit}</Badge>}
  </span>;
};

export const ClassificationControls = ({ value, onChange, disabled }: {
  value?: Classification; onChange: (value: Classification) => void; disabled?: boolean;
}) => {
  const { state, reload } = useResource<{ labels: ClassificationLabel[] }>(labelsPath);
  const id = useId();
  // One field per group, its label in place, so the fields land where their shapes were.
  if ("loading" in state) return <div className="classification-controls" aria-busy="true">
    <LoadingStatus what="labels" />
    {classificationFacets.map((facet) => <div className="field" key={facet} aria-hidden="true">
      <span>{facetNames[facet]}</span>
      <Skeleton className="skeleton-control" />
    </div>)}
  </div>;
  if ("error" in state) return <Failure error={state.error} retry={reload} />;
  if (!state.data.labels.length && !classificationCount(value)) {
    return <p className="muted text-sm">No labels yet. An admin can add them in Classification.</p>;
  }
  return <div className="classification-controls">
    {classificationFacets.map((facet) => {
      const current = value?.[facet] ?? [];
      const choices = [...new Set([...state.data.labels.filter((entry) => entry.facet === facet).map((entry) => entry.value), ...current])].sort();
      const limitReached = current.length >= classificationSelectionLimit;
      const fieldId = `${id}-${facet}`;
      const selectionId = current.length > 1 ? `${fieldId}-selection` : undefined;
      return <div className="field" key={facet}>
        <label htmlFor={fieldId}>{facetNames[facet]}</label>
        <ChoiceMultiSelect id={fieldId} label={facetNames[facet]} descriptionId={selectionId}
          value={current} disabled={disabled || !choices.length}
          placeholder={choices.length ? "Select labels" : "No labels"}
          options={choices.map((choice) => ({
            value: choice, label: classificationLabelName(facet, choice), disabled: limitReached && !current.includes(choice),
            icon: facet === "stacks" ? <StackIcon value={choice} /> : undefined,
          }))}
          onValueChange={(selected) => onChange({ ...value, [facet]: [...selected].sort() })} />
        {selectionId && <div id={selectionId}><ClassificationChips value={{ [facet]: current }} /></div>}
        {limitReached && <small className="muted">Up to {classificationSelectionLimit} labels per group.</small>}
      </div>;
    })}
  </div>;
};
