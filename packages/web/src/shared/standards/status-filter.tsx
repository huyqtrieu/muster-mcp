import { SmoothTab, SmoothTabList, SmoothTabs } from "../ui/smooth-tabs.tsx";
import { statusOptions, type StatusFilter } from "./review-status.ts";

/** The same four segments on Standards and Workflows; the choice applies as soon as it is made. */
export const StatusSegments = ({ value, onChange }: { value: StatusFilter; onChange: (status: StatusFilter) => void }) =>
  <SmoothTabs kind="radio" value={value} onValueChange={onChange}>
    <SmoothTabList variant="segments" aria-label="Status">
      {statusOptions.map((option) => <SmoothTab key={option.value || "all"} value={option.value}>{option.label}</SmoothTab>)}
    </SmoothTabList>
  </SmoothTabs>;
