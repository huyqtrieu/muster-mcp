/** Every word the approved-versus-proposed pair uses, so each screen tells it the same way. */
export const versionCopy = {
  approvedHeading: "Reaching agents today",
  proposedHeading: "Proposed",
  notApproved: "Not approved",
  notApprovedNote: "Nothing reaches agents yet. A review must approve a version first.",
  noDraft: "No draft in progress.",
  viewApproved: "View approved text",
  openChange: "Open the Change",
  changes: "Changes",
  superseded: "Superseded",
  approvedBadge: (version: number) => `Approved v${version}`,
  draftBadge: (version: number, inReview = false) => `Draft v${version}${inReview ? " · in review" : ""}`,
  version: (version: number) => `Version ${version}`,
  viewApprovedVersion: (version: number) => `View approved v${version}`,
  history: (count: number) => `Version history (${count})`,
  /** What agents get, said under a workflow's title. */
  agentsGet: (approved: number) => `Agents get v${approved} until a draft is approved.`,
  agentsGetWhileReview: (approved: number, draft: number) => `Agents get v${approved}. Draft v${draft} is waiting for review.`,
  agentsGetNothing: "Not approved yet. Agents don’t get this workflow.",
} as const;
