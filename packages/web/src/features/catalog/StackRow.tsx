import { useEffect } from "react";
import type { ClassificationLabel } from "@std/core/classification";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { visibleText } from "../../shared/text.ts";
import { StackRowSkeleton } from "../../shared/ui/skeletons.tsx";
import { SmoothTab, SmoothTabList, SmoothTabs } from "../../shared/ui/smooth-tabs.tsx";
import { labelsPath } from "../classification/classification.ts";
import { StackIcon, stackDisplayName } from "../classification/StackIcon.tsx";

/** A row this short sits beside the search on a wide list; a longer one keeps its own row. */
const inlineLimit = { labels: 4, characters: 32 };

/**
 * "All stacks" and one segment per registered Tech stack label, in label order. It chooses one stack; the Add filter
 * popover still chooses several. While the labels load its tray stands in place, so the toolbar doesn't move when the
 * segments arrive; it is absent when the labels can't be read and when there are no stacks. Each segment shows the
 * stack's display name ("TypeScript"); the filter keeps the stored label. `onStacks` hears which stacks the row offers
 * (undefined while they load), so the toolbar needn't also show the chosen one as an applied filter.
 */
export const StackRow = ({ value, onChange, onStacks }: {
  value?: readonly string[]; onChange: (stacks: string[]) => void; onStacks?: (stacks: readonly string[] | undefined) => void;
}) => {
  const { state } = useResource<{ labels: ClassificationLabel[] }>(labelsPath);
  const stacks = "data" in state ? [...new Set(state.data.labels.filter((label) => label.facet === "stacks").map((label) => label.value))] : [];
  const offered = "loading" in state ? undefined : stacks.join("\n");
  useEffect(() => onStacks?.(offered === undefined ? undefined : offered ? offered.split("\n") : []), [offered, onStacks]);
  if ("loading" in state) return <StackRowSkeleton />;
  if (!stacks.length) return null;
  const current = value ?? [];
  // Several stacks chosen in Add filter match no single segment, so none is shown as chosen.
  const chosen = !current.length ? "" : current.length === 1 && stacks.includes(current[0]!) ? current[0]! : null;
  const inline = stacks.length <= inlineLimit.labels && stacks.join("").length <= inlineLimit.characters;
  return <div className="catalog-stack-group" data-inline={inline || undefined}>
    <div className="kind-tray">
      <SmoothTabs kind="radio" value={chosen} onValueChange={(stack) => onChange(stack ? [stack] : [])}>
        <SmoothTabList variant="segments" aria-label="Stack">
          <SmoothTab value="">All stacks</SmoothTab>
          {stacks.map((stack) => <SmoothTab key={stack} value={stack} className="stack-segment">
            <StackIcon value={stack} />{visibleText(stackDisplayName(stack))}
          </SmoothTab>)}
        </SmoothTabList>
      </SmoothTabs>
    </div>
  </div>;
};
