import { canonicalize } from "./canonical.ts";
import { digest } from "./digest.ts";
import { matchesAny } from "./glob.ts";
import { lintStandards, type LintDiagnostic } from "./lint.ts";
import { resolveRules } from "./resolve.ts";
import {
  isCommand, isSkillOrTemplate, snapshotCompatibility, usesGitWorkflow, usesLinks, usesNativeEffort, type AuthoredItem, type Snapshot,
} from "./schema.ts";

type Compiled<T> = T extends AuthoredItem ? T & { digest: string } : never;
type CompileDiagnostic = Omit<LintDiagnostic, "kind"> & { kind: LintDiagnostic["kind"] | "snapshot" };
type CompileResult = { snapshot?: Snapshot; diagnostics: CompileDiagnostic[] };
const snapshotByteLimit = 1_000_000;

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

async function compileItem(item: AuthoredItem): Promise<Compiled<AuthoredItem>> {
  const authored = JSON.parse(canonicalize(item)) as AuthoredItem;
  const hash = await digest(item);
  // Keep metadata and the verbatim Kit payloads that canonicalize omits from digests.
  if (item.kind === "rule" && authored.kind === "rule") {
    return { ...authored, owner: item.owner, review_by: item.review_by, digest: hash };
  }
  if (item.kind === "kit" && authored.kind === "kit") return { ...authored, files: item.files, digest: hash };
  // Keep the original prompt: normalization can move words across the task cutoff.
  if (item.kind === "fixture" && authored.kind === "fixture" && item.task !== undefined) {
    return { ...authored, task: item.task, digest: hash };
  }
  return { ...authored, digest: hash };
}

function validateFixtures(snapshot: Snapshot, diagnostics: CompileDiagnostic[]): void {
  const taskCovered = new Set<string>();
  for (const fixture of snapshot.fixtures) {
    const report = (code: string, field: string, message: string) =>
      diagnostics.push({ severity: "error", code, kind: "fixture", id: fixture.id, field, message });
    const project = snapshot.projects.find(({ id }) => id === fixture.project);
    if (!project) {
      report("fixture_project", "project", `Unknown project ${JSON.stringify(fixture.project)}.`);
      continue;
    }
    const task = fixture.task ?? "";
    const result = resolveRules(snapshot, { ...fixture, project, task });
    const musts = result.selected.filter(({ level }) => level === "must");
    if (task.trim()) {
      for (const { id, keywords } of musts) if (keywords !== undefined) taskCovered.add(id);
    }
    const entries = new Map(result.entries.map((entry) => [entry.rule.id, entry]));
    for (const { code, message } of result.problems) {
      report(code, "path", `${message} at ${fixture.path}.`);
    }
    const mustChars = musts.reduce((total, { body }) => total + [...body].length, 0);
    if (mustChars > 2800) {
      report("fixture_must_budget", "path", `${fixture.path} selects ${mustChars} must characters (limit 2800): ${
        musts.map(({ id }) => id).join(", ")}.`);
    }
    for (const field of ["expect", "absent"] as const) {
      for (const id of fixture[field] ?? []) {
        const entry = entries.get(id);
        if (field === "expect" && entry?.status !== "selected") {
          const reason = entry?.reason ?? result.emptyReason ?? "no such Rule";
          report("fixture_expect", field, `Expected ${id} to be selected at ${fixture.path}; ${reason}.`);
        } else if (field === "absent" && entry?.status === "selected") {
          report("fixture_absent", field, `Expected ${id} to be absent at ${fixture.path}; it was selected (${entry.reason}).`);
        }
      }
    }
  }
  for (const rule of snapshot.items) {
    if (rule.kind === "rule" && rule.level === "must" && rule.keywords !== undefined && !taskCovered.has(rule.id)) {
      diagnostics.push({ severity: "error", code: "must_keyword_fixture", kind: "rule", id: rule.id, field: "keywords",
        message: "Add a task-bearing Fixture in scope that selects this keyword-gated must." });
    }
  }
}

/** Compile schema-validated authored items. A fixed version yields a deterministic snapshot. */
export async function compileStandards(items: readonly AuthoredItem[], {
  version, today, org = "local",
}: { version: number; today?: string; org?: string }): Promise<CompileResult> {
  const ordered = [...items].sort((a, b) => compareText(a.id, b.id) || compareText(a.kind, b.kind));
  const diagnostics: CompileDiagnostic[] = lintStandards(ordered, { today, catalog: true }).map((entry) =>
    entry.code === "unknown_task" ? { ...entry, severity: "error" as const } : entry);
  if (diagnostics.some(({ severity }) => severity === "error")) return { diagnostics };
  const compiled = await Promise.all(ordered.map(compileItem));
  const settings = compiled.find((item) => item.kind === "settings");
  if (!settings) return { diagnostics: [{
    severity: "error", code: "missing_settings", kind: "settings", id: "settings", field: "",
    message: "Add the required Settings item.",
  }] };

  const profiles = compiled.filter((item) => item.kind === "agent");
  // Each format is chosen only when needed, so other catalogs keep their bytes.
  const compatibility = compiled.some(usesLinks) ? snapshotCompatibility.links
    : compiled.some(isCommand) ? snapshotCompatibility.commands
    : compiled.some(usesGitWorkflow) ? snapshotCompatibility.gitWorkflow
    : compiled.some(isSkillOrTemplate) ? snapshotCompatibility.skills
    : profiles.some(usesNativeEffort) ? snapshotCompatibility.nativeEffort : snapshotCompatibility.legacy;
  const roles = Object.fromEntries(compiled.filter((item) => item.kind === "rule").flatMap((rule) => {
    const bindings = profiles.filter((profile) => matchesAny(rule.id, profile.rules)).map(({ id }) => id);
    return bindings.length ? [[rule.id, bindings]] : [];
  }));
  const snapshot: Snapshot = {
    ...compatibility, lint: 1, org, version, changes: [], settings, roles,
    stacks: compiled.filter((item) => item.kind === "stack"),
    projects: compiled.filter((item) => item.kind === "project"),
    items: compiled.filter((item) => item.kind === "rule" || item.kind === "kit" || item.kind === "agent"
      || item.kind === "skill" || item.kind === "template" || item.kind === "command"),
    fixtures: compiled.filter((item) => item.kind === "fixture"),
  };
  validateFixtures(snapshot, diagnostics);
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot)).length;
  if (bytes > snapshotByteLimit) {
    diagnostics.push({ severity: "error", code: "snapshot_size", kind: "snapshot", id: String(version), field: "",
      message: `Compiled snapshot has ${bytes} UTF-8 bytes (limit ${snapshotByteLimit}). Reduce the standards content.` });
  }
  return diagnostics.some(({ severity }) => severity === "error") ? { diagnostics } : { snapshot, diagnostics };
}
