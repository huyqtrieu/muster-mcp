import { Popover } from "@base-ui/react/popover";
import { classificationFacets, classificationSelectionLimit, type Classification, type ClassificationFacet, type ClassificationLabel } from "@std/core/classification";
import { Plus, X } from "lucide-react";
import { useState, type Ref } from "react";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { visibleText } from "../../shared/text.ts";
import { Failure } from "../../shared/ui/feedback.tsx";
import { Button } from "../../shared/ui/primitives.tsx";
import { facetNames, labelsPath } from "../classification/classification.ts";
import { ClassificationLabelText } from "../classification/StackIcon.tsx";

export const ClassificationFilter = ({ value, triggerRef, onApply }: {
  value?: Classification;
  triggerRef: Ref<HTMLButtonElement>;
  onApply: (value: Classification) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<Classification>({});
  return <Popover.Root open={open} onOpenChange={(next) => {
    if (next) setSelection(value ?? {});
    setOpen(next);
  }}>
    <Popover.Trigger ref={triggerRef} render={<Button type="button" variant="outline" className="catalog-add-filter" />}>
      <Plus aria-hidden="true" />Add filter
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner positionMethod="fixed" align="end" sideOffset={6} collisionPadding={8} className="filter-positioner">
        <Popover.Popup className="filter-popup">
          <div className="filter-popup-header">
            <Popover.Title>Add filter</Popover.Title>
            <Popover.Close render={<Button type="button" variant="ghost" size="icon" aria-label="Close filters" />}>
              <X aria-hidden="true" />
            </Popover.Close>
          </div>
          <FilterOptions value={selection} onChange={setSelection} />
          <div className="filter-popup-footer">
            <Popover.Close render={<Button type="button" variant="ghost" />}>Cancel</Popover.Close>
            <Button type="button" onClick={() => { setOpen(false); onApply(selection); }}>Apply filters</Button>
          </div>
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>;
};

const FilterOptions = ({ value, onChange }: { value: Classification; onChange: (value: Classification) => void }) => {
  const { state, reload } = useResource<{ labels: ClassificationLabel[] }>(labelsPath);
  return <div className="filter-options">
    {"loading" in state ? <p className="muted" role="status">Loading labels...</p> :
      "error" in state ? <Failure error={state.error} retry={reload} /> :
        classificationFacets.map((facet) => {
          const current = value[facet] ?? [];
          const labels = [...new Set([...state.data.labels.filter((entry) => entry.facet === facet).map((entry) => entry.value), ...current])].sort();
          return <fieldset className="filter-group" key={facet}>
            <legend>{facetNames[facet]}</legend>
            {labels.length ? <div className="filter-options-list">{labels.map((label) => {
              const checked = current.includes(label);
              return <label className="checkbox" key={label}>
                <input type="checkbox" checked={checked} disabled={!checked && current.length >= classificationSelectionLimit}
                  onChange={() => onChange({
                    ...value, [facet]: checked ? current.filter((entry) => entry !== label) : [...current, label].sort(),
                  })} />
                <ClassificationLabelText facet={facet} value={label} />
              </label>;
            })}</div> : <small className="muted">No labels</small>}
          </fieldset>;
        })}
  </div>;
};

export const AppliedFilters = ({ value, onRemove }: {
  value?: Classification;
  onRemove: (facet: ClassificationFacet, value: string) => void;
}) => {
  const labels = classificationFacets.flatMap((facet) => (value?.[facet] ?? []).map((label) => ({ facet, label })));
  if (!labels.length) return null;
  return <ul className="applied-filters" aria-label="Applied filters">
    {labels.map(({ facet, label }) => <li key={`${facet}:${label}`}>
      <Button type="button" variant="outline" className="applied-filter"
        aria-label={`Remove ${facetNames[facet]}: ${visibleText(label)}`} onClick={() => onRemove(facet, label)}>
        <span className="filter-facet">{facetNames[facet]}:</span>{" "}
        <ClassificationLabelText facet={facet} value={label} /><X aria-hidden="true" />
      </Button>
    </li>)}
  </ul>;
};
