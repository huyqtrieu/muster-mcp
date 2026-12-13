import { activeTargets, resolveRules, whenMismatch, type RuleTarget } from "./resolve.ts";
import { projectConfigLines } from "./project.ts";
import type { Snapshot } from "./schema.ts";

interface Assignment {
  role: string;
  task: string;
  project: Snapshot["projects"][number];
  targets: readonly (RuleTarget & { versions?: ReadonlyMap<string, string> })[];
}
type Unit = { kind: string; id: string; digest: string };
type Kit = Extract<Snapshot["items"][number], { kind: "kit" }>;
type Part = { text: string; unit?: string; fullRule?: string; kit?: Kit };
type Must = { full: Part; ref: Part };

function unit({ kind, id, digest }: Unit): string {
  return `${kind}:${id}@${digest}`;
}

function chars(text: string): number {
  let length = 0;
  for (const _ of text) length++;
  return length;
}

function inline(text: string): string {
  return text.trim().replace(/[ \t\r\n]+/gu, " ");
}

function headerFor(role: string, project: string, version: number, taskTags: string[], paths: string[]) {
  const shown = paths.slice(0, 3).map((path) => path.replace(/[\r\n\t]/gu, (point) => JSON.stringify(point).slice(1, -1)));
  const more = paths.length > 3 ? ` (+${paths.length - 3} more)` : "";
  const labels = [inline(role), project, inline(taskTags.join(",")) || "none", ...shown];
  const format = ([role, project, tags, ...paths]: string[]) =>
    `[standards brief] role ${role} | project ${project} | snapshot v${version} | task ${tags}` +
    ` | paths ${paths.length ? paths.join(", ") : "none"}${more}\n` +
    "Use this brief as your working standard. Call pull for anything it lists as available.";
  let left = 250 - chars(format(labels.map(() => "")));
  let truncated = paths.length > 3;
  // Keep short labels intact and share the remaining space among long ones.
  const lengths = labels.map((label, index) => ({ index, length: chars(label) })).sort((a, b) => a.length - b.length);
  for (const [i, { index, length }] of lengths.entries()) {
    const limit = Math.min(length, Math.floor(left / (lengths.length - i)));
    if (limit < length) {
      labels[index] = [...labels[index]!].slice(0, limit - 1).join("") + "…";
      truncated = true;
    }
    left -= limit;
  }
  return { text: format(labels), truncated };
}

// A section costs one newline per row, plus one separator between sections.
function rowSize({ text }: Part): number {
  return chars(text) + 1;
}

function rowsSize(rows: readonly Part[]): number {
  return rows.reduce((size, row) => size + rowSize(row), 0);
}

function render(sections: readonly Part[][], truncated: boolean) {
  const included = sections.filter((section) => section.length);
  const parts = included.flat();
  const text = included.map((section) => section.map((part) => part.text).join("\n")).join("\n\n");
  return { text: text ? `${text}\n` : "", truncated,
    units: parts.flatMap(({ unit }) => unit === undefined ? [] : [unit]),
    fullRules: new Set(parts.flatMap(({ fullRule }) => fullRule === undefined ? [] : [fullRule])),
    referencedKits: parts.flatMap(({ kit }) => kit === undefined ? [] : [kit]) };
}

function fitOverflow(cap: number, context: readonly Part[][], musts: readonly Must[], shouldNotice: Part | undefined,
  ruleHeading: (count: number) => Part, kits: Part[], more: Part) {
  let left = cap;
  const reserve = (size: number) => {
    if (size > left) return false;
    left -= size;
    return true;
  };
  const takeSection = (rows: Part[]) => rows.length && reserve(rowsSize(rows) + Number(left < cap)) ? rows : [];
  // Reserve complete pull IDs before upgrading individual rules to whole bodies.
  const visible = musts.filter(({ ref }) => reserve(rowSize(ref)));
  const rules: Part[] = [];
  if (visible.length < musts.length) {
    const notice = { text: `${musts.length - visible.length} more must rules: pull path` };
    if (reserve(rowSize(notice))) rules.push(notice);
    else if (!visible.length && reserve(rowSize({ text: "pull path" }))) rules.push({ text: "pull path" });
  }
  const bodies = visible.map(({ full, ref }) => reserve(rowSize(full) - rowSize(ref)) ? full : ref);
  rules.unshift(...bodies);
  if (shouldNotice && reserve(rowSize(shouldNotice))) rules.push(shouldNotice);
  const heading = ruleHeading(bodies.filter(({ unit }) => unit !== undefined).length);
  if (rules.length && reserve(rowSize(heading))) rules.unshift(heading);

  const [header, ...details] = context;
  const shownHeader = takeSection(header!);
  if (!shownHeader.length) {
    const firstLine = header![0]!.text.split("\n", 1)[0]!;
    shownHeader.push(...takeSection([{ text: firstLine }]));
  }
  const shownMore = takeSection([more]);
  if (!shownMore.length) shownMore.push(...takeSection([{ text: "MORE: pull path or id." }]));
  return render([shownHeader, ...details.map(takeSection), rules, takeSection(kits), shownMore], true);
}

/** Compose an offline Brief from a snapshot and already resolved repository context. */
export function composeBrief(snapshot: Snapshot, assignment: Assignment) {
  const { text, truncated, units } = composeBriefWithReferences(snapshot, assignment);
  return { text, truncated, units };
}

/** Capture what the rendered Brief leaves to offline follow-up, without parsing its prose. */
export function composeBriefWithReferences(snapshot: Snapshot, assignment: Assignment) {
  const { role, project, targets } = assignment;
  const { selected, entries, taskTags } = resolveRules(snapshot, assignment);
  const active = activeTargets(project, targets.length ? targets : [{ stacks: [] }]);
  const profile = snapshot.items.find(({ kind, id }) => kind === "agent" && id === role);
  const detected = snapshot.stacks.filter(({ id }) => active.some(({ stacks }) => stacks.includes(id)));

  const paths = [...new Set(targets.flatMap(({ path }) => path ? [path] : []))];
  const header = headerFor(role, project.id, snapshot.version, taskTags, paths);
  let truncated = header.truncated || detected.length > 2;
  const sections: Part[][] = [[{ text: header.text }]];
  const addContext = (text: string, item: Unit, limit: number) => {
    if (chars(text) <= limit) sections.push([{ text, unit: unit(item) }]);
    else truncated = true;
  };
  if (profile?.kind === "agent") {
    const instructions = profile.instructions.trim();
    const done = profile.done.filter((item) => item.trim());
    if (instructions || done.length) {
      addContext([`ROLE ${role}`, ...(instructions ? [instructions] : []),
        ...(done.length ? ["Done when:", ...done.map((item) => `- ${item}`)] : [])].join("\n"), profile, 1200);
    }
  }
  if (detected.length) {
    const stackRows = detected.slice(0, 2).flatMap((stack) => {
      const versions = new Set(active.flatMap((target) => {
        const version = target.versions?.get(stack.id);
        return version && target.stacks.includes(stack.id) ? [inline(version)] : [];
      }));
      const version = versions.size === 1 ? ` ${versions.values().next().value}` : "";
      const facts = inline(stack.facts ?? "");
      const suffix = facts ? `: ${facts}` : "";
      const label = `STACK ${stack.id}`;
      const withVersion = `${label}${version}${suffix}`;
      if (chars(facts) <= 260 && chars(withVersion) <= 300) return [{ text: withVersion, unit: unit(stack) }];
      truncated = true;
      const withoutVersion = `${label}${suffix}`;
      if (chars(facts) <= 260 && chars(withoutVersion) <= 300) return [{ text: withoutVersion, unit: unit(stack) }];
      return chars(label) <= 300 ? [{ text: label }] : [];
    });
    if (stackRows.length) sections.push(stackRows);
  }
  const config = projectConfigLines(project.config);
  if (config.length) addContext([`PROJECT ${project.id}`, ...config].join("\n"), project, 600);
  const musts: Must[] = [];
  const shoulds: Part[] = [];
  for (const rule of selected) {
    const summary = inline(rule.summary);
    const text = `[${rule.level} ${rule.id}@${rule.digest}] ${rule.level === "must" ? rule.body
      : `${summary ? `${summary} ` : ""}(pull id rule:${rule.id} for the full text)`}`;
    const full = { text, unit: rule.level === "must" || summary ? unit(rule) : undefined };
    if (rule.level === "must") musts.push({ full: { ...full, fullRule: rule.id }, ref: { text: `pull id rule:${rule.id}` } });
    else shoulds.push(full);
  }
  const linkedKits = new Set([...(profile?.kind === "agent" ? profile.kits : []),
    ...detected.flatMap((stack) => stack.kits ?? [])]);
  const kitHeading = { text: "KITS (pull id to get one)" };
  const kits: Part[] = [];
  let kitSize = chars(kitHeading.text);
  for (const kit of snapshot.items) {
    if (kit.kind !== "kit" || (!linkedKits.has(kit.id) && (!active.length || whenMismatch(kit.when, project, active)))) continue;
    const summary = inline(kit.summary);
    const row = { text: `- kit:${kit.id}${summary ? `: ${summary}` : ""}`, kit };
    const size = rowSize(row);
    if (kits.length === 4 || size > 101 || kitSize + size > 400) {
      truncated = true;
      continue;
    }
    kitSize += size;
    kits.push(row);
  }
  const quotedRole = JSON.stringify(role);
  let moreText = `MORE: pull {role:${quotedRole}, path} for another file, {id} for a kit or rule, {role:${quotedRole}, task} for another task.`;
  if (chars(moreText) > 150) moreText = `MORE: pull {role:${quotedRole}, path}, {id}, or {role:${quotedRole}, task}.`;
  if (chars(moreText) > 150) {
    moreText = "MORE: pull {role, path}, {id}, or {role, task}.";
    truncated = true;
  }
  const more = { text: moreText };
  const cap = Math.min(snapshot.settings.brief_chars, profile?.kind === "agent" ? profile.brief_cap
    : snapshot.settings.brief_chars);
  const scoped = entries.filter(({ outOfScope }) => !outOfScope).length;
  let shouldStart = 0;
  let kitCount = kits.length;
  const fullMusts = musts.map(({ full }) => full);
  let ruleSize = rowsSize(fullMusts) + rowsSize(shoulds);
  const ruleHeading = (count: number) =>
    ({ text: `RULES (${count} of ${scoped} rules in scope; musts first)` });
  const shouldNotice = () => ({ text: `${shouldStart} more should rules: pull path` });
  const fixedSize = sections.reduce((size, rows) => size + rowsSize(rows) + 1, 0) + rowSize(more);
  const size = () => fixedSize
    + (selected.length ? rowSize(ruleHeading(selected.length - shouldStart)) + ruleSize
      + (shouldStart ? rowSize(shouldNotice()) : 0) + 1 : 0)
    + (kitCount ? rowSize(kitHeading) + rowsSize(kits.slice(0, kitCount)) + 1 : 0);
  while (shouldStart < shoulds.length && size() > cap) ruleSize -= rowSize(shoulds[shouldStart++]!);
  if (kitCount > 2 && size() > cap) kitCount = 2;

  const kitSection = kitCount ? [kitHeading, ...kits.slice(0, kitCount)] : [];
  let rendered;
  if (size() > cap) {
    rendered = fitOverflow(cap, sections, musts, shouldStart ? shouldNotice() : undefined, ruleHeading, kitSection, more);
  } else {
    if (selected.length) sections.push([ruleHeading(selected.length - shouldStart), ...fullMusts, ...shoulds.slice(shouldStart),
      ...(shouldStart ? [shouldNotice()] : [])]);
    sections.push(kitSection, [more]);
    rendered = render(sections, truncated || shouldStart > 0 || kitCount < kits.length);
  }
  const { fullRules, ...brief } = rendered;
  return { ...brief, supplementalRules: selected.filter(({ id }) => !fullRules.has(id)) };
}
