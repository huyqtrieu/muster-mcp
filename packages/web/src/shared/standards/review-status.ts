/** "" is All; the others read the proposed state, so a draft ahead of the approved version is what's being worked on. */
export type StatusFilter = "" | "draft" | "review" | "approved";
export type ReviewStatus = Exclude<StatusFilter, "">;

export const statusOptions = [
  { value: "", label: "All" }, { value: "draft", label: "Draft" },
  { value: "review", label: "In review" }, { value: "approved", label: "Approved" },
] as const satisfies readonly { value: StatusFilter; label: string }[];

export const readStatus = (value: string | null): StatusFilter =>
  statusOptions.find((option) => option.value && option.value === value)?.value ?? "";

/** The state a list row is filtered by, from its version numbers: null when it has neither version. */
export const reviewStatus = (approved: number, draft: number, inReview: boolean): ReviewStatus | null =>
  draft > approved ? inReview ? "review" : "draft" : approved ? "approved" : null;
