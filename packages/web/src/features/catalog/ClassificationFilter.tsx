import { Popover } from "@base-ui/react/popover";
import { classificationFacets, classificationSelectionLimit, type Classification, type ClassificationFacet, type ClassificationLabel } from "@std/core/classification";
import { Plus, X } from "lucide-react";
import { useState, type ReactNode, type Ref } from "react";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { Failure } from "../../shared/ui/feedback.tsx";
import { Button } from "../../shared/ui/primitives.tsx";
import { Line, LoadingStatus } from "../../shared/ui/skeletons.tsx";
import { facetNames, labelsPath } from "../classification/classification.ts";
import { classificationLabelName, ClassificationLabelText } from "../classification/StackIcon.tsx";

/**
 * The "Add filter" button and its popover, shared by the lists that keep their less used filters behind it. The popover
 * holds `children`: a filter list, and on Standards its Apply footer.
 */
export const FilterPopover = ({ triggerRef, open, onOpenChange, children }: {
  triggerRef?: Ref<HTMLButtonElement>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) => <Popover.Root open={open} onOpenChange={(next) => onOpenChange?.(next)}>
  <Popover.Trigger ref={triggerRef} render={<Button type="button" variant="outline" className="catalog-add-filter" />}>
    <Plus aria-hidden="true" /><span className="catalog-add-filter-label">Add filter</span>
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
        {children}
      </Popover.Popup>
    </Popover.Positioner>
  </Popover.Portal>
</Popover.Root>;

export const ClassificationFilter = ({ value, triggerRef, onApply }: {
  value?: Classification;
  triggerRef: Ref<HTMLButtonElement>;
  onApply: (value: Classification) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<Classification>({});
  return <FilterPopover triggerRef={triggerRef} open={open} onOpenChange={(next) => {
    if (next) setSelection(value ?? {});
    setOpen(next);
  }}>
    <FilterOptions value={selection} onChange={setSelection} onApply={() => { setOpen(false); onApply(selection); }} />
  </FilterPopover>;
};

/** The labels to choose from, and Apply once there is something to apply. With no labels at all, it says who adds them. */
const FilterOptions = ({ value, onChange, onApply }: {
  value: Classification; onChange: (value: Classification) => void; onApply: () => void;
}) => {
  const { state, reload } = useResource<{ labels: ClassificationLabel[] }>(labelsPath);
  const none = "data" in state && state.data.labels.length === 0 && classificationFacets.every((facet) => !value[facet]?.length);
  return <>
  <div className="filter-options" aria-busy={"loading" in state || undefined}>
    {"loading" in state ? <>
      <LoadingStatus what="labels" />
      {/* Each group with its name in place and two label rows, the shape of the checkboxes that replace them. */}
      {classificationFacets.map((facet) => <div className="filter-group" key={facet} aria-hidden="true">
        <p className="filter-group-name">{facetNames[facet]}</p>
        <div className="filter-options-list">{["5rem", "4rem"].map((width) => <span className="checkbox" key={width}>
          <span className="skeleton-checkbox" /><Line size={width} />
        </span>)}</div>
      </div>)}
    </> :
      "error" in state ? <Failure error={state.error} retry={reload} /> :
        none ? <p className="muted">No labels yet. An admin can add them in Classification.</p> :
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
  </div>
  {"data" in state && !none && <div className="filter-popup-footer">
    <Popover.Close render={<Button type="button" variant="ghost" />}>Cancel</Popover.Close>
    <Button type="button" onClick={onApply}>Apply filters</Button>
  </div>}
  </>;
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
        aria-label={`Remove ${facetNames[facet]}: ${classificationLabelName(facet, label)}`} onClick={() => onRemove(facet, label)}>
        <span className="filter-facet">{facetNames[facet]}:</span>{" "}
        <ClassificationLabelText facet={facet} value={label} /><X aria-hidden="true" />
      </Button>
    </li>)}
  </ul>;
};
