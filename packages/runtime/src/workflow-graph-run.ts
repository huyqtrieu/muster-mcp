import { workflowEdges, workflowOrder, type WorkflowEdge, type WorkflowItem } from "../../core/src/index.ts";
import type { Artifact } from "./workflow-files.ts";

/**
 * The format 2 run as a pure state machine: which steps are ready, where an outcome goes, what accepting a step does,
 * and when the run is complete. It holds no pause; the caller keeps the pause it is handed and checks it before asking
 * for the next steps.
 */

export type Outcome = "done" | "approved" | "changes-requested" | "passed" | "failed";
export type Accepted = { record: Artifact; outcome: Outcome; artifact?: Artifact; round: number; sessions: string[] };
export type RunState = {
  round: number;
  accepted: Record<string, Accepted>;
  /** Traversals per back edge, keyed by edge ID. */
  rounds: Record<string, number>;
  /** Acceptances a back edge or a replacement reopened, oldest first. */
  history: HistoryEntry[];
};
/** A reopened acceptance; reopenedBy names the back edge that reopened it, and is absent for a replacement. */
export type HistoryEntry = { step: string; round: number; record: Artifact; artifact?: Artifact; sessions: string[]; reopenedBy?: string };
export type WorkflowGraph = Pick<WorkflowItem, "steps" | "edges">;

const edgeId = (edge: WorkflowEdge) => `${edge.from}->${edge.to}:${edge.when ?? "always"}`;

const conditions: Record<NonNullable<WorkflowEdge["when"]>, Outcome> = {
  approved: "approved",
  changes_requested: "changes-requested",
  passed: "passed",
  failed: "failed",
};
const matches = (edge: WorkflowEdge, outcome: Outcome) => edge.when === undefined || conditions[edge.when] === outcome;

/** Outcomes that send work back. They never end a run: an edge must take them, or the run stops. */
export const isNegative = (outcome: Outcome) => outcome === "changes-requested" || outcome === "failed";

/**
 * Where an outcome takes the run from a step:
 * - loop: around the back edge that takes it;
 * - next: along the forward edges that take it;
 * - end: nowhere, at a step with no forward edge out, which can complete the run (done, approved and passed only);
 * - stop: nowhere else, which pauses the run at the step, leaving it unaccepted.
 */
export type Continuation = { to: "loop"; edge: WorkflowEdge } | { to: "next" } | { to: "end" } | { to: "stop"; reason: string };

export function continuation(graph: WorkflowGraph, step: string, outcome: Outcome): Continuation {
  const { forward, back } = workflowEdges(graph);
  const loop = back.find((edge) => edge.from === step && matches(edge, outcome));
  if (loop !== undefined) return { to: "loop", edge: loop };
  const out = forward.filter((edge) => edge.from === step);
  if (out.some((edge) => matches(edge, outcome))) return { to: "next" };
  if (!out.length && !isNegative(outcome)) return { to: "end" };
  return { to: "stop", reason: `${step} ended ${outcome}, and no edge continues from it` };
}

export const initialRun = (): RunState => ({ round: 1, accepted: {}, rounds: {}, history: [] });

function reach(start: string, next: (id: string) => string[]): Set<string> {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...next(id));
  }
  return seen;
}

/** The sources of a step's incoming forward edges that are unaccepted or ended with an outcome the edge doesn't take. */
export function waitingFor(graph: WorkflowGraph, state: RunState, step: string): string[] {
  const { forward } = workflowEdges(graph);
  const blocked = new Set(forward
    .filter((edge) => edge.to === step)
    .filter((edge) => {
      const source = state.accepted[edge.from];
      return source === undefined || !matches(edge, source.outcome);
    })
    .map((edge) => edge.from));
  return workflowOrder(graph).filter((id) => blocked.has(id));
}

/** Unaccepted steps whose incoming forward edges are all taken, in workflow order. The start step has none. */
export function readySteps(graph: WorkflowGraph, state: RunState): string[] {
  return workflowOrder(graph).filter((step) => state.accepted[step] === undefined && !waitingFor(graph, state, step).length);
}

/** A step and every step forward-reachable from it. */
export function downstream(graph: WorkflowGraph, step: string): Set<string> {
  const { forward } = workflowEdges(graph);
  return reach(step, (id) => forward.filter((edge) => edge.from === id).map((edge) => edge.to));
}

/**
 * Starts a new round that reopens a step and every step downstream of it, side branches included: everything there came
 * after the output being redone. Their acceptances move to history, oldest first, marked with the back edge that
 * reopened them, if one did.
 */
export function reopen(graph: WorkflowGraph, state: RunState, step: string, reopenedBy?: string): RunState {
  const after = downstream(graph, step);
  const reopened = workflowOrder(graph).filter((id) => after.has(id) && state.accepted[id] !== undefined);
  return {
    round: state.round + 1,
    accepted: Object.fromEntries(Object.entries(state.accepted).filter(([id]) => !reopened.includes(id))),
    rounds: state.rounds,
    history: [
      ...state.history,
      ...reopened.map((id) => {
        const { round, record, artifact, sessions } = state.accepted[id]!;
        return { step: id, round, record, ...(artifact ? { artifact } : {}), sessions, ...(reopenedBy ? { reopenedBy } : {}) };
      }),
    ],
  };
}

/**
 * Accepts a step's submission and follows its outcome (see continuation). A back edge reopens its target (see reopen),
 * unless the edge has used up max_rounds. An outcome no edge takes pauses, unless it ends the run. The entry is stamped
 * with the current round.
 * A pause returns the state it was given: the step stays unaccepted, so a corrected submission for it can be accepted.
 */
export function acceptStep(graph: WorkflowGraph, state: RunState, step: string, entry: Accepted): { state: RunState; pause?: string } {
  if (!graph.steps.some(({ id }) => id === step)) throw new Error(`${step} is not a step of this workflow`);
  if (state.accepted[step] !== undefined) throw new Error(`${step} is not ready; it is already accepted`);
  const waiting = waitingFor(graph, state, step);
  if (waiting.length) throw new Error(`${step} is not ready; waiting for: ${waiting.join(", ")}`);

  const accepted = { ...state.accepted, [step]: { ...entry, round: state.round } };
  const paused = (pause: string) => ({ state, pause });
  const next = continuation(graph, step, entry.outcome);
  if (next.to === "stop") return paused(next.reason);
  if (next.to !== "loop") return { state: { ...state, accepted } };

  const key = edgeId(next.edge);
  const traversals = (state.rounds[key] ?? 0) + 1;
  // Lint requires max_rounds on every back edge; a missing one allows no traversal rather than an endless loop.
  if (traversals > (next.edge.max_rounds ?? 0)) return paused("round limit reached; hand to a human");

  return { state: { ...reopen(graph, { ...state, accepted }, next.edge.to, key), rounds: { ...state.rounds, [key]: traversals } } };
}

/**
 * No step is ready and a step is accepted with an outcome that ends the run (see continuation), so changes requested
 * or failed never complete it, even in a state acceptStep did not produce. The caller checks its pause first.
 */
export function isComplete(graph: WorkflowGraph, state: RunState): boolean {
  return !readySteps(graph, state).length &&
    Object.entries(state.accepted).some(([id, { outcome }]) => continuation(graph, id, outcome).to === "end");
}
