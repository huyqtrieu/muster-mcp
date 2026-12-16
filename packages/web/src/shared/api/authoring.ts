import type { AuthoredItem, Classification, LintDiagnostic } from "@std/core";
import type { UsedByEntry } from "@std/core/authoring";

export type TeamRole = "member" | "maintainer" | "admin";
export type Identity = { email: string; role: TeamRole };
export type Kind = AuthoredItem["kind"];

export const canAuthor = (identity: Identity): boolean => {
  return identity.role === "member" || identity.role === "maintainer" || identity.role === "admin";
};

export const isActor = (identity: Identity, email: string): boolean => {
  return identity.email.trim().toLowerCase() === email.trim().toLowerCase();
};

export const kindNames = {
  rule: "Rule",
  agent: "Agent Profile",
  stack: "Stack",
  kit: "Kit",
  project: "Project",
  settings: "Settings",
  fixture: "Fixture",
  workflow: "Workflow",
  skill: "Skill",
  template: "Template",
  command: "Command",
} satisfies Record<Kind, string>;

/** Each kind's name for one and for many, as counts and group headings say it. */
export const kindPlurals = {
  rule: ["Rule", "Rules"], agent: ["Agent Profile", "Agent Profiles"], stack: ["Stack", "Stacks"], kit: ["Kit", "Kits"],
  project: ["Project", "Projects"], settings: ["Settings", "Settings"], fixture: ["Fixture", "Fixtures"],
  workflow: ["Workflow", "Workflows"], skill: ["Skill", "Skills"], template: ["Template", "Templates"],
  command: ["Command", "Commands"],
} satisfies Record<Kind, [string, string]>;

export const kindOptions = (Object.keys(kindNames) as Kind[]).map((value) => ({ value, label: kindNames[value] }));
// Workflows are authored in the workflow editor, not as a new draft here.
export const newDraftKindOptions = kindOptions.filter(({ value }) => value !== "workflow");

export interface ItemSummary {
  key: string;
  kind: Kind;
  id: string;
  draftVersion: number | null;
  approvedVersion: number | null;
  etag: string | null;
  /** Author of the current draft version, or null when there is no draft. */
  draftAuthor: string | null;
  /** An open Change whose selection still matches includes the current draft version. */
  inReview: boolean;
  /** Latest draft's Rule Summary, or null if unavailable or not a Rule. */
  summary: string | null;
  classification?: Classification;
}

export type ApprovedPage = {
  items: { key: string; version: number; digest: string; item: AuthoredItem }[];
  next: string | null;
  catalog: string;
};

export type ItemPage = { items: ItemSummary[]; next: string | null };

export type VersionInfo = { version: number; digest: string; author: string; createdAt: string };
export type ItemVersion = VersionInfo & { item: AuthoredItem };
export type Draft = ItemVersion & { etag: string };
export type SavedDraft = { key: string; draft: Draft; warnings: LintDiagnostic[] };
export type ItemDetail = {
  key: string;
  kind: Kind;
  id: string;
  draft: Draft | null;
  approved: ItemVersion | null;
  /** An open Change for this draft whose entire selection still has the same approved basis. */
  review: { changeId: string; version: number } | null;
  versions: VersionInfo[];
};

export const itemPath = (key: string) => {
  return `/items/${encodeURIComponent(key)}`;
};

/** The Skills, Commands and Agent Profiles whose approved version or pending draft links an item. */
export type { UsedByEntry };
export type UsedByList = { key: string; usedBy: UsedByEntry[] };
export const usedByPath = (key: string) => `${itemPath(key)}/used-by`;

export type ChangeStatus = "open" | "approved" | "rejected";
export type ChangeSummary = {
  id: string;
  title: string;
  status: ChangeStatus;
  author: string;
  reviewer: string | null;
  note: string | null;
  createdAt: string;
  /** When the Change was approved or rejected; null while it is open. */
  reviewedAt: string | null;
};
export type ChangeCounts = { all: number; open: number; approved: number; rejected: number };
/** One page of `GET /changes?limit&offset&status`: `total` is for the chosen status, `counts` for every status. */
export type ChangePage = { changes: ChangeSummary[]; total: number; counts: ChangeCounts };
export type ChangeItem = { key: string; version: number; beforeVersion?: number | null; before: AuthoredItem | null; after: AuthoredItem };
export type ChangeDetail = ChangeSummary & { items: ChangeItem[] };

export const changePath = (id: string) => {
  return `/changes/${encodeURIComponent(id)}`;
};

type Problem = {
  error?: string;
  detail?: string;
  devSignIn?: boolean;
  diagnostics?: unknown;
};

export class ApiError extends Error {
  constructor(readonly status: number, readonly problem: Problem) {
    super(problem.detail || problem.error || `HTTP ${status}`);
  }
}

export const request = async <T>(path: string, {
  method = "GET", signal, body, ifMatch,
}: {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  signal?: AbortSignal;
  body?: unknown;
  ifMatch?: string;
} = {}): Promise<T> => {
  const headers = new Headers({ Accept: "application/json" });
  if (method !== "GET") headers.set("Content-Type", "application/json");
  if (ifMatch !== undefined) headers.set("If-Match", ifMatch);
  const response = await fetch(`/api${path}`, {
    method, headers, signal, mode: "same-origin", credentials: "same-origin", cache: "no-store",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return undefined as T;
  const json: unknown = await response.json().catch(() => undefined);
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    throw new ApiError(response.status, {
      detail: response.ok ? "The authoring API did not return JSON. Open the console from the server that hosts /api."
        : "The server did not return error details.",
    });
  }
  if (!response.ok) throw new ApiError(response.status, json as Problem);
  return json as T;
};
