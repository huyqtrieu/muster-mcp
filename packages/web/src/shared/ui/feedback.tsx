import type { ReactNode } from "react";
import { ApiError } from "../api/authoring.ts";
import { visibleText } from "../text.ts";
import { Button, Skeleton } from "./primitives.tsx";
import { EmptyState } from "./kokonut/empty-state.tsx";
import { Loader } from "./kokonut/loader.tsx";

/**
 * A page or section that is still loading: Kokonut UI's quiet loader in the panel the content will fill. Inside a panel that
 * already frames it, `framed` is false: two skeleton records stand where the list will be, with the label for assistive tech.
 */
export const Loading = ({ what, framed = true }: { what: string; framed?: boolean }) => framed ? (
  <div className="panel loading-quiet"><Loader label={`Loading ${what}…`} /></div>
) : (
  <div className="loading-records" role="status">
    <span className="sr-only">{`Loading ${what}…`}</span>
    {[0, 1].map((row) => <div key={row} className="record" aria-hidden="true">
      <div className="record-primary">
        <span className="skeleton-line loading-record-name"><Skeleton /></span>
        <span className="skeleton-line loading-record-meta"><Skeleton /></span>
      </div>
    </div>)}
  </div>
);

export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <EmptyState title={children} action={action} />;

const errorMessage = (error: unknown, fallback?: string, collection = false): string => {
  if (!(error instanceof ApiError)) return fallback ?? "Could not reach the authoring API. Check the local server and try again.";
  if (fallback && (error.status < 400 || error.status >= 500)) return fallback;
  // A list that isn't there is unavailable, not a missing record.
  if (fallback && collection && error.status === 404) return fallback;
  if (error.status === 401) return "Sign in again. Your session is missing or has ended.";
  const detail = typeof error.problem.detail === "string" ? error.problem.detail : "";
  const code = typeof error.problem.error === "string" ? error.problem.error.replaceAll("_", " ") : "";
  if (error.status === 403) return detail || "You don’t have permission to do that.";
  if (error.status === 404) return detail || "That record doesn’t exist or is no longer available.";
  return detail || code || `The server rejected the request (HTTP ${error.status}).`;
};

/** Client errors (other than timeouts and rate limits) won't succeed on retry, so they offer no "Try again". */
const retryable = (error: unknown) =>
  !(error instanceof ApiError) || error.status === 408 || error.status === 429 || error.status < 400 || error.status >= 500;

export const isNotFound = (error: unknown) => error instanceof ApiError && error.status === 404;

export const Failure = ({ error, retry, fallback, collection, children }: {
  error: unknown; retry?: () => void; fallback?: string;
  /** The request lists a collection, so a 404 reports the fallback instead of a missing record. */
  collection?: boolean; children?: ReactNode;
}) => (
  <div className="notice error" role="alert">
    <p>{visibleText(errorMessage(error, fallback, collection))}</p>
    {children}
    {retry && retryable(error) && <Button type="button" variant="outline" onClick={retry}>Try again</Button>}
  </div>
);

export const NotFound = ({ what, children }: { what: ReactNode; children?: ReactNode }) => (
  <div className="notice error flow" role="alert">
    <p>{what}</p>
    {children}
  </div>
);
