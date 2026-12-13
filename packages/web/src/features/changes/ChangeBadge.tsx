import type { ChangeStatus } from "../../shared/api/authoring.ts";
import { Badge } from "../../shared/ui/primitives.tsx";

export const statusNames = { open: "Open", approved: "Approved", rejected: "Rejected" } satisfies Record<ChangeStatus, string>;

export const ChangeBadge = ({ status }: { status: ChangeStatus }) => (
  <Badge variant={status === "open" ? "draft" : status}>{statusNames[status]}</Badge>
);
