import picomatch from "picomatch/posix.js";
import { matchesBranchPattern } from "./branch.ts";
import { normalizeKeyword, normalizeText } from "./normalize.ts";
import { isRelativePath } from "./path.ts";
import type { AuthoredItem } from "./schema.ts";
import { lintWorkflow } from "./workflow-graph.ts";

export interface LintDiagnostic {
  severity: "error" | "warning";
  code: string;
  kind: AuthoredItem["kind"];
  id: string;
  field: string;
  message: string;
}

type Report = (severity: LintDiagnostic["severity"], code: string, field: string, message: string) => void;

function visitText(value: unknown, visit: (text: string, field: string) => void, path: string[] = []): void {
  if (typeof value === "string") {
    visit(value, path.join("."));
  } else if (Array.isArray(value)) {
    value.forEach((entry, i) => visitText(entry, visit, [...path, String(i)]));
  } else if (value !== null && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      visit(key, [...path, "(key)"].join("."));
      visitText(entry, visit, [...path, key]);
    }
  }
}

function lintText(text: string, field: string, report: Report): void {
  const seen = new Set<string>();
  for (const [character] of text.matchAll(/[\p{Cf}\p{Variation_Selector}]/gu)) {
    const point = character.codePointAt(0)!;
    const code = /\p{Bidi_Control}/u.test(character) ? "unicode_bidi"
      : /\p{Cf}/u.test(character) ? "unicode_format"
      : point > 0xffff ? "variation_selector_supplementary" : "variation_selector";
    if (seen.has(code)) continue;
    seen.add(code);
    report("error", code, field, `Remove forbidden character U+${point.toString(16).toUpperCase().padStart(4, "0")}.`);
  }
  if (/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/u.test(text)) {
    report("error", "secret_aws_key", field, "Remove the AWS access-key-shaped text.");
  }
  if (/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/u.test(text)) {
    report("error", "secret_private_key", field, "Remove the private-key-shaped text.");
  }
  if (/\bhttps?:\/\/\S/iu.test(text)) {
    report("warning", "url", field, "Check that the external URL is necessary and trusted.");
  }
  if (/\b(?:curl|wget)\b[^|\r\n]*\|[ \t]*(?:\/(?:usr\/)?bin\/)?(?:sh|bash|zsh|dash|ksh)\b/iu.test(text)) {
    report("warning", "shell_pipe", field, "Review text that pipes a download directly into a shell.");
  }
}

function chars(value: string): number {
  let length = 0;
  for (const _ of value) length++;
  return length;
}

type ProjectConfig = NonNullable<Extract<AuthoredItem, { kind: "project" }>["config"]>;

// Count the section labels, list punctuation and line breaks from §3/§8.4 without building a Brief.
function projectSectionSize(id: string, config: ProjectConfig): number {
  let size = 0;
  for (const key of ["test", "lint", "run"] as const) {
    const text = config[key];
    const length = text === undefined ? 0 : chars(text);
    if (length) size += `\n- ${key}: `.length + length;
  }
  const folders = Object.entries(config.folders ?? {});
  if (folders.length) {
    size += "\n- folders: ".length + (folders.length - 1) * "; ".length;
    for (const [path, purpose] of folders) size += chars(path) + " = ".length + chars(purpose);
  }
  const globs = config.do_not_touch ?? [];
  if (globs.length) {
    size += "\n- do not touch: ".length + (globs.length - 1) * ", ".length;
    for (const glob of globs) size += chars(glob);
  }
  return size ? "PROJECT ".length + chars(id) + size : 0;
}

function lintCaps(item: AuthoredItem, report: Report): void {
  const cap = (code: string, field: string, actual: number, limit: number, unit = "characters") => {
    if (actual > limit) report("error", code, field, `Limit to ${limit} ${unit} (found ${actual}).`);
  };
  switch (item.kind) {
    case "rule":
      if (item.level === "must" && item.body.trim() === "") {
        report("error", "empty_must", "body", "A must cannot be empty; only a should can switch off a slot.");
      }
      cap("rule_body_limit", "body", chars(item.body), 1200);
      cap("rule_summary_limit", "summary", chars(item.summary), 200);
      cap("keyword_count_limit", "keywords", item.keywords?.length ?? 0, 12, "keywords");
      item.keywords?.forEach((keyword, i) =>
        cap("keyword_length_limit", `keywords.${i}`, chars(normalizeKeyword(keyword)), 40));
      break;
    case "agent": {
      const instructions = chars(item.instructions);
      cap("profile_instructions_limit", "instructions", instructions, 1000);
      cap("profile_done_count_limit", "done", item.done.length, 6, "checklist entries");
      let size = "ROLE ".length + chars(item.id) + "\n".length + instructions;
      if (item.done.length) size += "\nDone when:".length;
      item.done.forEach((text, i) => {
        const length = chars(text);
        cap("profile_done_item_limit", `done.${i}`, length, 120);
        size += "\n- ".length + length;
      });
      cap("profile_role_section_limit", "instructions", size, 1200, "characters in the ROLE section");
      cap("profile_brief_cap", "brief_cap", item.brief_cap, 6000);
      if (item.native) cap("native_description_limit", "native.description", chars(item.native.description), 200);
      break;
    }
    case "stack": {
      const facts = item.facts === undefined ? 0 : chars(item.facts);
      cap("stack_facts_limit", "facts", facts, 260);
      // A detected version can only add to the documented "STACK id: facts" line.
      const label = "STACK ".length + chars(item.id);
      const minimum = label + (facts ? ": ".length + facts : 0);
      if (minimum > 300) {
        report("error", "stack_line_limit", label > 300 ? "id" : "facts",
          `Shorten the Stack ID or facts: the STACK line is at least ${minimum} characters before any version (limit 300).`);
      }
      break;
    }
    case "kit": {
      const summary = chars(item.summary);
      cap("kit_summary_limit", "summary", summary, 80);
      cap("kit_index_limit", "summary", chars(item.id) + summary, 92, "characters across the Kit ID and summary");
      let total = 0;
      item.files.forEach(({ body }, i) => {
        const length = chars(body);
        cap("kit_file_limit", `files.${i}.body`, length, 40000);
        total += length;
      });
      cap("kit_total_limit", "files", total, 120000);
      break;
    }
    case "project":
      if (item.config) cap("project_config_limit", "config", projectSectionSize(item.id, item.config), 600);
      break;
    case "skill":
    case "template":
      // The console lists the item by name, so a name of spaces is no name.
      if (item.name.trim() === "") {
        report("error", `${item.kind}_name`, "name", item.kind === "skill" ? "Name the Skill." : "Name the Template.");
      }
      // A staged SKILL.md's front matter needs a real description, so blank is not enough.
      if (item.description.trim() === "") {
        report("error", `${item.kind}_description`, "description",
          item.kind === "skill" ? "Describe when to use the Skill." : "Describe what the Template's output is for.");
      }
      if (item.body.trim() === "") {
        report("error", `${item.kind}_body`, "body",
          item.kind === "skill" ? "Write the Skill's instructions." : "Write the format of the Template's output.");
      }
      cap(`${item.kind}_body_limit`, "body", chars(item.body), 20000);
      break;
  }
}

function lintGlob(glob: string, field: string, report: Report): void {
  try {
    picomatch.makeRe(normalizeText(glob), { strictBrackets: true, fastpaths: false, debug: true });
  } catch {
    report("error", "invalid_glob", field, "Use a valid glob; check for empty patterns and unbalanced groups.");
  }
}

function lintKeyword(keyword: string, field: string, report: Report): void {
  const literal = /^[\p{L}\p{N}_][\p{L}\p{N}\p{M}_]*(?:[ \t-]+[\p{L}\p{N}_][\p{L}\p{N}\p{M}_]*)*$/u;
  if (!literal.test(normalizeKeyword(keyword))) {
    report("error", "keyword_format", field, "Use a literal word or short phrase, not punctuation or a pattern.");
  }
}

function lintSelectors(item: AuthoredItem, report: Report): void {
  const globs = (patterns: string[] | undefined, field: string) =>
    patterns?.forEach((glob, i) => lintGlob(glob, `${field}.${i}`, report));
  switch (item.kind) {
    case "rule":
      globs(item.when.paths, "when.paths");
      item.keywords?.forEach((keyword, i) => lintKeyword(keyword, `keywords.${i}`, report));
      break;
    case "agent":
      globs(item.rules, "rules");
      break;
    case "kit":
      globs(item.when.paths, "when.paths");
      item.files.forEach(({ path }, i) => {
        const field = `files.${i}.path`;
        if (/^(?:[/\\]|[a-z]:)/iu.test(path)) {
          report("error", "kit_path_absolute", field, "Use a relative Kit path, without a leading slash or drive.");
        } else if (path.split(/[\\/]/u).includes("..")) {
          report("error", "kit_path_parent", field, "Remove parent (..) segments from the Kit path.");
        } else if (!isRelativePath(path)) {
          report("error", "kit_path_invalid", field, "Use a safe relative Kit path with / separators.");
        }
      });
      break;
    case "project":
      globs(item.match.roots, "match.roots");
      globs(item.ungated, "ungated");
      globs(item.config?.do_not_touch, "config.do_not_touch");
      break;
    case "settings":
      for (const [tag, keywords] of Object.entries(item.tasks)) {
        keywords.forEach((keyword, i) => lintKeyword(keyword, `tasks.${tag}.${i}`, report));
      }
      break;
    case "fixture": {
      const expected = new Set(item.expect.map(normalizeText));
      item.absent?.forEach((id, i) => {
        if (expected.has(normalizeText(id))) {
          report("error", "fixture_expect_absent", `absent.${i}`, "A rule cannot appear in both expect and absent.");
        }
      });
      break;
    }
  }
}

const stopWords = new Set(["a", "an", "the", "and", "or", "to", "of", "in", "add", "new"]);
const nativeRoleTarget = 8; // OD6: use task tags or stacks for variants of the same Role.

function lintAdvisories(item: AuthoredItem, tasks: ReadonlySet<string> | undefined, today: string, report: Report): void {
  const checkTag = (tag: string, field: string) => {
    if (tasks && !tasks.has(normalizeText(tag))) {
      report("warning", "unknown_task", field,
        `Unknown task tag ${JSON.stringify(tag)}. Use a tag defined in settings.tasks or add it to the vocabulary.`);
    }
  };
  if (item.kind === "rule") {
    item.tasks?.forEach((tag, i) => checkTag(tag, `tasks.${i}`));
    if (item.review_by < today) {
      report("warning", "review_overdue", "review_by", "Review the rule and update its review date.");
    }
    item.keywords?.forEach((keyword, i) => {
      if (stopWords.has(normalizeKeyword(keyword))) {
        report("warning", "keyword_stop_word", `keywords.${i}`, "Use a more specific word or phrase.");
      }
    });
    if (item.level === "must" && item.keywords?.length) {
      report("warning", "must_keyword_gate", "keywords", "Use a Fixture with a matching task for this keyword-gated must.");
    }
  } else if (item.kind === "agent" && item.default_task !== undefined) {
    checkTag(item.default_task, "default_task");
  } else if (item.kind === "project" && item.git) {
    const { base_branch: base, protected_branches: patterns } = item.git;
    if (!patterns.some((pattern) => matchesBranchPattern(base, pattern))) {
      report("warning", "project_base_unprotected", "git.protected_branches",
        `Add the base branch ${JSON.stringify(base)} to the protected branches so agents can't push to it.`);
    }
  }
}

/**
 * Lint schema-validated items; `today` is an ISO date and defaults to the current UTC date. `catalog` says the items are
 * the whole catalog (a build or a pull), so a workflow step naming a Skill or Template it lacks is an error even when it has
 * none of that kind; a lone draft can't tell, so it skips that check.
 */
export function lintStandards(items: readonly AuthoredItem[], { today = new Date().toISOString().slice(0, 10), catalog = false }: {
  today?: string;
  catalog?: boolean;
} = {}): LintDiagnostic[] {
  const settings = items.find((item) => item.kind === "settings");
  const tasks = settings && new Set(Object.keys(settings.tasks).map(normalizeText));
  const nativeRoles = new Set<string>();
  // A lone workflow (a draft lint on save) cannot tell which profiles exist, so it skips the missing-profile check.
  const agents = items.filter((item) => item.kind === "agent");
  const agentProfiles = agents.length ? new Set(agents.map(({ id }) => id)) : null;
  const ids = (kind: "skill" | "template") => catalog ? new Set(items.flatMap((item) => item.kind === kind ? [item.id] : [])) : null;
  const references = { agentProfiles, skills: ids("skill"), templates: ids("template") };
  const diagnostics: LintDiagnostic[] = [];
  for (const item of items) {
    const report: Report = (severity, code, field, message) => {
      diagnostics.push({ severity, code, kind: item.kind, id: item.id, field, message });
    };
    visitText(item, (text, field) => lintText(text, field, report));
    lintCaps(item, report);
    lintSelectors(item, report);
    lintAdvisories(item, tasks, today, report);
    if (item.kind === "workflow") diagnostics.push(...lintWorkflow(item, references));
    if (item.kind === "agent" && item.native) nativeRoles.add(item.id);
  }
  const firstExcess = [...nativeRoles].sort()[nativeRoleTarget];
  if (firstExcess !== undefined) {
    diagnostics.push({
      severity: "warning", code: "native_role_count", kind: "agent", id: firstExcess, field: "native.description",
      message: `Found ${nativeRoles.size} native Agent Profiles (target: ${nativeRoleTarget} or fewer). Use task tags or stacks for Role variants.`,
    });
  }
  return diagnostics;
}
