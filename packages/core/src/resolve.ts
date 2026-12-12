import { matchesAny } from "./glob.ts";
import type { Snapshot } from "./schema.ts";
import { matchTask } from "./task.ts";

type Rule = Extract<Snapshot["items"][number], { kind: "rule" }>;
type Project = Snapshot["projects"][number];

export interface RuleTarget {
  path?: string;
  stacks: readonly string[];
}

type Scope = {
  project: Project;
  role: string;
  task?: string;
} & (RuleTarget | { targets: readonly RuleTarget[] });

interface Decision {
  rule: Rule;
  status: "selected" | "dropped" | "disabled" | "indexed";
  reason: string;
  outOfScope?: true;
}

interface Problem {
  code: "weakens_must" | "slot_conflict";
  slot: string;
  message: string;
}

interface Tombstone {
  slot: string;
  previous: string;
  replacement: string;
  disabled: boolean;
}

type Rank = readonly [project: number, stacks: number, path: number, role: number];
type Candidate = { rule: Rule; rank: Rank };

function compareRank(a: Rank, b: Rank): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3];
}

function compareId(a: Rule, b: Rule): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function comparePriority(a: Candidate, b: Candidate): number {
  return Number(a.rule.level === "must") - Number(b.rule.level === "must") || compareRank(a.rank, b.rank);
}

function decideSlot(candidates: Candidate[]) {
  let winner: Candidate | undefined;
  for (const candidate of candidates) {
    const priority = winner ? comparePriority(candidate, winner) : 1;
    if (!winner || priority > 0 || (priority === 0 && compareId(candidate.rule, winner.rule) < 0)) winner = candidate;
  }
  if (!winner) return undefined;
  const tied = candidates.filter(({ rank }) => compareRank(rank, winner.rank) === 0)
    .sort((a, b) => compareId(a.rule, b.rule));
  const weakening = winner.rule.level === "must"
    ? candidates.filter(({ rule, rank }) => rule.level === "should" && compareRank(rank, winner.rank) > 0)
    : [];
  return { winner, tied, weakening, selected: tied.filter(({ rule }) => !switchesOff(rule)) };
}

export function whenMismatch(when: Rule["when"], project: Project, targets: readonly RuleTarget[]): string | undefined {
  if (when.projects && !when.projects.includes(project.id)) {
    return `requires project ${when.projects.join(", ")}`;
  }
  let reason: string | undefined;
  // Every selector must match the same target, not a union of unrelated paths and stacks.
  for (const { path, stacks } of targets) {
    const missing = when.stacks?.filter((stack) => !stacks.includes(stack));
    if (missing?.length) reason ??= `missing stack ${missing.join(", ")}`;
    else if (when.paths && (!path || !matchesAny(path.normalize("NFC"), when.paths))) {
      reason ??= `path does not match ${when.paths.join(", ")}`;
    } else return undefined;
  }
  return reason;
}

function switchesOff(rule: Rule): boolean {
  return rule.level === "should" && rule.body.trim() === "";
}

export function ungatedReason(project: Project, path: string): string | undefined {
  const glob = project.ungated.find((pattern) => matchesAny(path.normalize("NFC"), [pattern]));
  if (glob !== undefined) return `ungated by ${glob}`;
}

export function activeTargets<T extends RuleTarget>(project: Project, targets: readonly T[]): T[] {
  return targets.filter(({ path }) => !path || !ungatedReason(project, path));
}

/** Select rules for an assignment, optionally explaining replacements of held IDs. */
export function resolveRules(snapshot: Snapshot, scope: Scope, held?: ReadonlyMap<string, string>) {
  const entries: Decision[] = [];
  const problems: Problem[] = [];
  const tombstones: Tombstone[] = [];
  const bySlot = new Map<string, Candidate[]>();
  const suppliedTargets = "targets" in scope ? scope.targets : [scope];
  const targets = activeTargets(scope.project, suppliedTargets.length ? suppliedTargets : [{ stacks: [] }]);
  const firstPath = suppliedTargets[0]?.path;
  const emptyReason = !targets.length && firstPath ? ungatedReason(scope.project, firstPath) : undefined;
  const profile = snapshot.items.find(({ kind, id }) => kind === "agent" && id === scope.role);
  const task = scope.task === undefined ? undefined : matchTask(
    scope.task, snapshot.settings.tasks, profile?.kind === "agent" ? profile.default_task : undefined,
  );
  for (const rule of targets.length ? snapshot.items : []) {
    if (rule.kind !== "rule") continue;
    const roles = Object.hasOwn(snapshot.roles, rule.id) ? snapshot.roles[rule.id] : undefined;
    const mismatch = whenMismatch(rule.when, scope.project, targets) ??
      (roles && !roles.includes(scope.role) ? `requires Role ${roles.join(", ")}` : undefined);
    if (mismatch) {
      entries.push({ rule, status: "dropped", reason: mismatch, outOfScope: true });
      continue;
    }
    if (rule.tasks !== undefined || rule.keywords !== undefined) {
      if (!task) {
        entries.push({ rule, status: "indexed", reason: "no task supplied for task/keyword selection" });
        continue;
      }
      if (rule.tasks && !rule.tasks.some((tag) => task.tags.includes(tag))) {
        entries.push({ rule, status: "dropped", reason: `requires task tag ${rule.tasks.join(", ")}` });
        continue;
      }
      if (rule.keywords && !rule.keywords.some(task.matches)) {
        entries.push({ rule, status: "dropped", reason: `no matching keyword (${rule.keywords.join(", ")})` });
        continue;
      }
    }
    const { when } = rule;
    const rank: Rank = [Number(!!when.projects), when.stacks?.length ?? 0, Number(!!when.paths), Number(!!roles)];
    const slot = rule.slot ?? rule.id;
    const candidates = bySlot.get(slot) ?? [];
    candidates.push({ rule, rank });
    bySlot.set(slot, candidates);
  }
  const winners: Candidate[] = [];
  for (const [slot, candidates] of bySlot) {
    const outcome = decideSlot(candidates);
    if (!outcome) continue;
    const { winner, tied, weakening, selected } = outcome;
    winners.push(...selected);
    const disabled = tied.length === 1 && switchesOff(winner.rule);
    if (tied.length > 1) {
      problems.push({ code: "slot_conflict", slot,
        message: `CONFLICT in slot ${JSON.stringify(slot)}: ${tied.map(({ rule }) => rule.id).join(", ")}` });
    } else {
      const previous = held?.get(slot);
      if (previous !== undefined && previous !== winner.rule.id) {
        tombstones.push({ slot, previous, replacement: winner.rule.id, disabled });
      }
    }
    for (const candidate of candidates) {
      const { rule, rank } = candidate;
      if (tied.includes(candidate)) {
        const off = switchesOff(rule);
        const decision = tied.length > 1 ? "tied for slot" : off ? "switches off slot" : "wins slot";
        entries.push({ rule, status: off ? "disabled" : "selected",
          reason: `${decision} ${JSON.stringify(slot)} (rank ${rank.join("/")})` });
      } else if (winner.rule.level === "must" && rule.level === "should") {
        const reason = `cannot replace must ${winner.rule.id} in slot ${JSON.stringify(slot)}`;
        if (weakening.includes(candidate)) {
          problems.push({ code: "weakens_must", slot,
            message: `overlay weakens must in slot ${JSON.stringify(slot)}: ${rule.id} cannot replace ${winner.rule.id}` });
        }
        entries.push({ rule, status: "dropped", reason });
      } else {
        entries.push({ rule, status: "dropped", reason: disabled
          ? `slot ${JSON.stringify(slot)} switched off by ${winner.rule.id}`
          : `lower rank than ${winner.rule.id} in slot ${JSON.stringify(slot)}` });
      }
    }
  }
  winners.sort((a, b) => (a.rule.level === "should" ? 1 : 0) - (b.rule.level === "should" ? 1 : 0)
    || compareRank(a.rank, b.rank) || compareId(a.rule, b.rule));
  entries.sort((a, b) => compareId(a.rule, b.rule));
  return { selected: winners.map(({ rule }) => rule), entries, problems, tombstones, emptyReason,
    taskTags: task?.tags ?? [] };
}
