import type { LintDiagnostic } from "./lint.ts";
import { checkAgentChoice } from "./providers.ts";
import type { ArtifactKind, WorkflowItem } from "./schema.ts";

export type WorkflowEdge = WorkflowItem["edges"][number];
type Edge = WorkflowEdge;
type Step = WorkflowItem["steps"][number];
type Shape = Pick<WorkflowItem, "steps" | "edges">;

interface Graph {
  ids: string[];
  /** Edges between known steps, with their index in `item.edges`. */
  edges: { edge: Edge; index: number; back: boolean }[];
  roots: string[];
}

const label = (edge: Edge) => `${edge.from} → ${edge.to}`;

const bounded = (edge: Edge) => edge.when !== undefined && edge.max_rounds !== undefined;

// Roots are steps nothing points at. A workflow that is one big cycle has none, so fall back to the first step.
// Back edges are chosen so a bounded edge (one with "when" and "max_rounds") closes the loop whenever one can,
// which keeps the result independent of the order edges are authored in.
function buildGraph(item: Shape): Graph {
  const ids = [...new Set(item.steps.map((step) => step.id))];
  const known = new Set(ids);
  const edges = item.edges
    .map((edge, index) => ({ edge, index, back: false }))
    .filter(({ edge }) => known.has(edge.from) && known.has(edge.to));
  const targeted = new Set(edges.map(({ edge }) => edge.to));
  const roots = ids.filter((id) => !targeted.has(id));
  const starts = roots.length ? roots : ids.slice(0, 1);

  // 1. A cycle made only of unbounded edges can never be bounded: a DFS over those edges marks its back edges.
  const out = new Map<string, typeof edges>(ids.map((id) => [id, []]));
  for (const entry of edges) if (!bounded(entry.edge)) out.get(entry.edge.from)!.push(entry);
  const state = new Map<string, "open" | "done">();
  const visit = (id: string) => {
    state.set(id, "open");
    for (const entry of out.get(id)!) {
      const next = state.get(entry.edge.to);
      if (next === "open") entry.back = true;
      else if (next === undefined) visit(entry.edge.to);
    }
    state.set(id, "done");
  };
  for (const id of [...starts, ...ids]) if (!state.has(id)) visit(id);

  // 2. A bounded edge is a back edge when its target already reaches its source through forward edges. Bounded edges
  // join the forward graph one at a time, those pointing at a later-authored step first, so a cycle made only of
  // bounded edges closes on the edge that points back up the step list.
  const forward = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const { edge, back } of edges) if (!back && !bounded(edge)) forward.get(edge.from)!.push(edge.to);
  const position = new Map(ids.map((id, i) => [id, i]));
  const upward = (edge: Edge) => position.get(edge.to)! <= position.get(edge.from)! ? 1 : 0;
  const loose = edges.filter(({ edge }) => bounded(edge)).sort((a, b) => upward(a.edge) - upward(b.edge));
  for (const entry of loose) {
    entry.back = reach([entry.edge.to], (id) => forward.get(id)!).has(entry.edge.from);
    if (!entry.back) forward.get(entry.edge.from)!.push(entry.edge.to);
  }
  return { ids, edges, roots: starts };
}

function reach(start: Iterable<string>, next: (id: string) => string[]): Set<string> {
  const seen = new Set<string>();
  const stack = [...start];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...next(id));
  }
  return seen;
}

/**
 * Splits the edges between known steps into forward and back edges, in authored order. Back edges close loops; which edge
 * is the back edge doesn't depend on the order edges are authored in. Edges to unknown steps are in neither list.
 */
export function workflowEdges(item: Shape): { forward: WorkflowEdge[]; back: WorkflowEdge[] } {
  const { edges } = buildGraph(item);
  return { forward: edges.filter(({ back }) => !back).map(({ edge }) => edge), back: edges.filter(({ back }) => back).map(({ edge }) => edge) };
}

/** What a step hands on: an agent step's declared kind (`notes` when unset); gates and checks produce nothing. */
export const producedKind = (step: Pick<Step, "type" | "agent">): ArtifactKind | null =>
  step.type === "agent" ? step.agent?.produces ?? "notes" : null;

type Source = { step: string; kind: ArtifactKind | null };

/** Resolves step inputs against one graph, so lint builds the graph once. */
function inputResolver(item: Shape, graph: Graph) {
  const forward = graph.edges.filter(({ back }) => !back).map(({ edge }) => edge);
  const predecessors = (id: string) => forward.filter((edge) => edge.to === id).map((edge) => edge.from);
  const order = new Map(workflowOrder(item).map((id, i) => [id, i]));
  const steps = new Map(item.steps.map((step) => [step.id, step]));
  return (stepId: string, name: string): Source | null => {
    // Closest upstream producer first, so a name reused up the graph means the latest one.
    const upstream = [...reach(predecessors(stepId), predecessors)].sort((a, b) => order.get(b)! - order.get(a)!);
    const id = upstream.find((candidate) => steps.get(candidate)?.agent?.output === name) ?? upstream.find((candidate) => candidate === name);
    return id === undefined ? null : { step: id, kind: producedKind(steps.get(id)!) };
  };
}

/**
 * Resolves one of a step's inputs to the upstream step that produces it. An input names an upstream agent's output or,
 * failing that, an upstream step's ID. Upstream means reachable through forward edges, so a loop back never counts.
 */
export function resolveInput(item: Shape, stepId: string, name: string): Source | null {
  return inputResolver(item, buildGraph(item))(stepId, name);
}

/** A topological order of the step IDs that ignores back edges; ties keep the authored order. */
export function workflowOrder(item: Shape): string[] {
  const { ids, edges } = buildGraph(item);
  const forward = edges.filter(({ back }) => !back).map(({ edge }) => edge);
  const incoming = new Map(ids.map((id) => [id, forward.filter((edge) => edge.to === id).length]));
  const order: string[] = [];
  const done = new Set<string>();
  while (order.length < ids.length) {
    const id = ids.find((candidate) => !done.has(candidate) && incoming.get(candidate) === 0);
    if (id === undefined) break;
    done.add(id);
    order.push(id);
    for (const edge of forward) if (edge.from === id) incoming.set(edge.to, incoming.get(edge.to)! - 1);
  }
  return order;
}

/**
 * The catalog a workflow is linted against. A set, even an empty one, means "check references against it"; `null` or an
 * absent set skips the check, as for a lone draft in the console.
 */
export interface WorkflowLintContext {
  agentProfiles: ReadonlySet<string> | null;
  skills?: ReadonlySet<string> | null;
  templates?: ReadonlySet<string> | null;
}

export function lintWorkflow(item: WorkflowItem, context: WorkflowLintContext): LintDiagnostic[] {
  const diagnostics: LintDiagnostic[] = [];
  const report = (severity: LintDiagnostic["severity"], code: string, field: string, message: string) => {
    diagnostics.push({ severity, code, kind: "workflow", id: item.id, field, message });
  };
  const known = new Set<string>();
  item.steps.forEach((step, i) => {
    if (known.has(step.id)) report("error", "workflow_duplicate_step", `steps.${i}.id`, `Step "${step.id}" is defined more than once. Give each step its own ID.`);
    known.add(step.id);
  });
  const edgeKeys = new Set<string>();
  item.edges.forEach((edge, i) => {
    const key = JSON.stringify([edge.from, edge.to, edge.when ?? null]);
    if (edgeKeys.has(key)) {
      report("error", "workflow_duplicate_edge", `edges.${i}`,
        `Edge ${label(edge)}${edge.when ? ` (when ${edge.when})` : ""} is defined more than once. Remove the copy.`);
    }
    edgeKeys.add(key);
    for (const end of ["from", "to"] as const) {
      if (!known.has(edge[end])) {
        report("error", "workflow_unknown_step", `edges.${i}.${end}`, `Edge ${label(edge)} points at "${edge[end]}", which is not a step.`);
      }
    }
  });

  const graph = buildGraph(item);
  const forward = graph.edges.filter(({ back }) => !back);
  const successors = (id: string) => forward.filter(({ edge }) => edge.from === id).map(({ edge }) => edge.to);
  const predecessors = (id: string) => forward.filter(({ edge }) => edge.to === id).map(({ edge }) => edge.from);

  // Several roots (or none) make the first step the start, so the others show up as unreachable below.
  const roots = graph.ids.filter((id) => !forward.some(({ edge }) => edge.to === id));
  const start = graph.ids[0];
  if (roots.length !== 1) {
    report("error", "workflow_start", "steps", roots.length
      ? `Found ${roots.length} start steps (${roots.join(", ")}). A workflow needs exactly one step with no incoming edge; treating "${start}" as the start.`
      : `Found no step without an incoming edge. A workflow needs exactly one start step; treating "${start}" as the start.`);
  }
  if (start !== undefined) {
    const reachable = reach([start], (id) => graph.edges.filter(({ edge }) => edge.from === id).map(({ edge }) => edge.to));
    for (const id of graph.ids) {
      if (!reachable.has(id)) {
        report("error", "workflow_unreachable", `steps.${item.steps.findIndex((step) => step.id === id)}`,
          `Step "${id}" cannot be reached from the start step "${start}".`);
      }
    }
  }
  // No workflow_dead_end: the forward graph is acyclic, so every step reaches an end, and loops are bounded by the back-edge rules.

  for (const { edge, index, back } of graph.edges) {
    if (back && !bounded(edge)) {
      report("error", "workflow_unbounded_loop", `edges.${index}`,
        `Back edge ${label(edge)} needs both "when" and "max_rounds" so the loop ends.`);
    } else if (!back && edge.max_rounds !== undefined) {
      report("warning", "workflow_rounds_on_forward_edge", `edges.${index}.max_rounds`,
        `Edge ${label(edge)} does not loop back, so its max_rounds has no effect. Remove it or point the edge at an earlier step.`);
    }
  }
  item.edges.forEach((edge, i) => {
    if (edge.max_rounds !== undefined && !(Number.isInteger(edge.max_rounds) && edge.max_rounds >= 1 && edge.max_rounds <= 10)) {
      report("error", "workflow_round_limit", `edges.${i}.max_rounds`, `Edge ${label(edge)} has max_rounds ${edge.max_rounds}. Use a whole number from 1 to 10.`);
    }
  });

  const step = new Map(item.steps.map((entry) => [entry.id, entry]));
  const isAgent = (id: string) => step.get(id)?.type === "agent";
  item.edges.forEach((edge, i) => {
    const source = step.get(edge.from);
    if (!source || edge.when === undefined) return;
    const review = edge.when === "approved" || edge.when === "changes_requested";
    const allowed = review ? source.type === "gate" || producedKind(source) === "review" : source.type === "check";
    if (!allowed) {
      report("error", "workflow_condition_source", `edges.${i}`, review
        ? `Edge ${label(edge)} runs when ${edge.when}, but "${edge.from}" is not a gate or a review step. Start it from a gate or a step that produces a review.`
        : `Edge ${label(edge)} runs when ${edge.when}, but "${edge.from}" is not a check step. Start it from a check step.`);
    }
  });
  // A gate, a check or a review decides whether the run goes on; an edge without a condition would carry a rejection on.
  item.edges.forEach((edge, i) => {
    const source = step.get(edge.from);
    if (!source || edge.when !== undefined) return;
    const check = source.type === "check";
    if (!check && source.type !== "gate" && producedKind(source) !== "review") return;
    report("error", "workflow_unconditional_decision", `edges.${i}`, check
      ? `Edge ${label(edge)} has no condition, so it runs even when "${edge.from}" fails. Set when to passed or failed.`
      : `Edge ${label(edge)} has no condition, so it runs even when "${edge.from}" requests changes. Set when to approved or changes_requested.`);
  });

  const resolve = inputResolver(item, graph);
  const consumed = (id: string) => new Set((step.get(id)?.inputs ?? []).flatMap((name) => resolve(id, name)?.step ?? []));
  // Branches run side by side when one outcome starts several agent steps: every edge on the same condition, plus
  // every unconditional edge. A join is where the branches first meet; it must take an output from each branch.
  const unjoined = new Map<string, Set<string>>();
  for (const id of graph.ids) {
    const out = forward.filter(({ edge }) => edge.from === id).map(({ edge }) => edge);
    const groups = new Map<string, string[]>();
    for (const when of new Set(out.map((edge) => edge.when))) {
      const branches = [...new Set(out.filter((edge) => edge.when === undefined || edge.when === when).map((edge) => edge.to).filter(isAgent))];
      if (branches.length >= 2) groups.set(JSON.stringify([...branches].sort()), branches);
    }
    for (const branches of groups.values()) {
      const reaches = branches.map((branch) => reach([branch], successors));
      const common = graph.ids.filter((candidate) => reaches.every((set) => set.has(candidate)));
      if (!common.length) {
        report("error", "workflow_unjoined_branch", "edges",
          `Parallel branches from "${id}" (${branches.join(", ")}) never meet at one step. Add a join step that takes each branch's output.`);
        continue;
      }
      for (const join of common.filter((candidate) => !predecessors(candidate).some((other) => common.includes(other)))) {
        const before = reach(predecessors(join), predecessors);
        const taken = consumed(join);
        branches.forEach((branch, k) => {
          // A branch's own steps are the ones before the join that no other branch reaches.
          const own = [...reaches[k]!].filter((candidate) => before.has(candidate) && reaches.every((set, j) => j === k || !set.has(candidate)));
          if (own.length && !own.some((candidate) => taken.has(candidate))) unjoined.set(join, (unjoined.get(join) ?? new Set()).add(branch));
        });
      }
    }
  }
  for (const [join, branches] of unjoined) {
    report("error", "workflow_join_inputs", `steps.${item.steps.findIndex((entry) => entry.id === join)}`,
      `Step "${join}" joins parallel branches but takes no output from ${[...branches].map((branch) => `"${branch}"`).join(" or ")}. Add each branch's output to its inputs.`);
  }

  item.steps.forEach((entry, i) => {
    const upstream = reach(predecessors(entry.id), predecessors);
    const sources: Source[] = [];
    for (const name of entry.inputs ?? []) {
      const source = resolve(entry.id, name);
      if (source) sources.push(source);
      else report("error", "workflow_input", `steps.${i}.inputs`, `Step "${entry.id}" takes input "${name}", which no upstream step produces.`);
    }
    const kind = producedKind(entry);
    const plans = sources.filter((source) => source.kind === "plan");
    if (kind === "patch" && !plans.length) {
      report("error", "workflow_patch_needs_plan", `steps.${i}`, `Step "${entry.id}" produces a patch, so it needs a plan in its inputs.`);
    }
    if ((kind === "review" || entry.type === "check") && !sources.some((source) => source.kind === "patch")) {
      report("error", "workflow_needs_patch", `steps.${i}`,
        `Step "${entry.id}" ${kind === "review" ? "reviews" : "checks"} a patch, so it needs a patch in its inputs.`);
    }
    if (kind === "pull-request" && !sources.some((source) => source.kind === "patch")) {
      report("error", "workflow_pull_request_needs_patch", `steps.${i}`,
        `Step "${entry.id}" opens a pull request, so it needs the accepted patch in its inputs.`);
    }
    // Checks, reviews and pull requests are bound to one patch digest, so a second patch input would go unchecked,
    // unreviewed or unpushed.
    const patches = [...new Set(sources.filter((source) => source.kind === "patch").map((source) => source.step))];
    if ((kind === "review" || kind === "pull-request" || entry.type === "check") && patches.length > 1) {
      const verb = kind === "review" ? "reviews" : kind === "pull-request" ? "opens a pull request for" : "checks";
      report("error", "workflow_multiple_patches", `steps.${i}`,
        `Step "${entry.id}" ${verb} one patch but takes ${patches.length} (${patches.map((id) => `"${id}"`).join(", ")}). ` +
        "Keep one patch input; to choose between patches, add a step that hands on the chosen one.");
    }
    // Every way from the patch to the pull request must pass an approval: an approved edge leaves only a review or a gate.
    if (kind === "pull-request" && reach(patches, (id) => forward
      .filter(({ edge }) => edge.from === id && edge.when !== "approved").map(({ edge }) => edge.to)).has(entry.id)) {
      report("warning", "workflow_unreviewed_pull_request", `steps.${i}`,
        `Step "${entry.id}" opens a pull request, but the patch can reach it without an approved review or gate. ` +
        "Put an approved review or a gate between the patch and this step.");
    }
    if (kind === "patch") {
      const unapproved = plans.find((plan) => ![...upstream].some((id) => step.get(id)?.type === "gate" && consumed(id).has(plan.step)));
      if (unapproved) {
        report("warning", "workflow_unapproved_plan", `steps.${i}`,
          `Step "${entry.id}" builds on the plan from "${unapproved.step}", but no gate before it lists that plan. Add a gate that takes the plan.`);
      }
    }
    if (entry.independent_of !== undefined && !(upstream.has(entry.independent_of) && isAgent(entry.independent_of))) {
      report("error", "workflow_independence", `steps.${i}.independent_of`,
        `Step "${entry.id}" is independent of "${entry.independent_of}", which is not an upstream agent step.`);
    }
    if (entry.agent) {
      for (const issue of checkAgentChoice(entry.agent)) {
        report(issue.severity, "workflow_agent_choice", `steps.${i}.agent.${issue.field}`, `Step "${entry.id}": ${issue.message}`);
      }
      if (entry.agent.profile !== undefined && context.agentProfiles && !context.agentProfiles.has(entry.agent.profile)) {
        report("warning", "workflow_profile_missing", `steps.${i}.agent.profile`,
          `Step "${entry.id}" uses Agent Profile "${entry.agent.profile}", which does not exist.`);
      }
      for (const [field, known, noun] of [["skills", context.skills, "Skill"], ["templates", context.templates, "Template"]] as const) {
        entry.agent[field]?.forEach((id, j) => {
          if (known && !known.has(id)) {
            report("error", `workflow_unknown_${field.slice(0, -1)}`, `steps.${i}.agent.${field}.${j}`,
              `Step "${entry.id}" uses ${noun} "${id}", which is not an approved ${noun} in the catalog.`);
          }
        });
      }
    }
  });

  const pullRequests = item.steps.filter((entry) => producedKind(entry) === "pull-request");
  item.steps.forEach((entry, i) => {
    if (producedKind(entry) === "pull-request" && entry !== pullRequests[0]) {
      report("error", "workflow_multiple_pull_requests", `steps.${i}`,
        `Step "${entry.id}" opens a second pull request. A workflow opens at most one, and "${pullRequests[0]!.id}" already does.`);
    }
  });

  for (const key of Object.keys(item.layout ?? {})) {
    if (!known.has(key)) {
      report("warning", "workflow_layout_unknown_step", `layout.${key}`, `Layout entry "${key}" does not match any step. Remove it.`);
    }
  }
  return diagnostics;
}
