import { FileText } from "lucide-react";
import type { ReactNode } from "react";
import { ApiError } from "../api/authoring.ts";
import { visibleText } from "../text.ts";
import { Button, Skeleton } from "./primitives.tsx";

export const Loading = ({ what }: { what: string }) => (
  <div className="panel loading-skeleton" role="status">
    <span className="sr-only">Loading {what}…</span>
    <div aria-hidden="true">
      <Skeleton className="h-3 w-2/5" /><Skeleton className="h-3 w-3/4" /><Skeleton className="h-3 w-3/5" />
    </div>
  </div>
);

export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="empty panel"><span className="catalog-icon"><FileText size={17} aria-hidden="true" /></span><p>{children}</p></div>
);

const errorMessage = (error: unknown): string => {
  if (!(error instanceof ApiError)) return "Could not reach the authoring API. Check the local server and try again.";
  if (error.status === 401) return "Sign in again. Your session is missing or has ended.";
  const detail = typeof error.problem.detail === "string" ? error.problem.detail : "";
  const code = typeof error.problem.error === "string" ? error.problem.error.replaceAll("_", " ") : "";
  if (error.status === 403) return detail || "You don’t have permission to do that.";
  return detail || code || `The server rejected the request (HTTP ${error.status}).`;
};

export const Failure = ({ error, retry }: { error: unknown; retry?: () => void }) => (
  <div className="notice error" role="alert">
    <p>{visibleText(errorMessage(error))}</p>
    {retry && <Button type="button" variant="outline" onClick={retry}>Try again</Button>}
  </div>
);
