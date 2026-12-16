import { isMap, parseDocument, stringify, YAMLSeq } from "yaml";
import { renderAgentSkill } from "./export-standards.ts";
import type { StandardsFile } from "./layout.ts";
import { ownLinks, renderDelivered, renderLinkSections } from "./linked.ts";
import { normalizeText } from "./normalize.ts";
import { projectConfigLines } from "./project.ts";
import type { Snapshot } from "./schema.ts";

type Rule = Extract<Snapshot["items"][number], { kind: "rule" }>;

function markdown(path: string, meta: Record<string, unknown>, body: string): StandardsFile {
  const header = stringify(meta, { lineWidth: 0, aliasDuplicateObjects: false, flowCollectionPadding: false });
  return { path, text: `---\n${header}---\n\n${body}${body.endsWith("\n") ? "" : "\n"}` };
}

/** Render Rules in the supplied order. Only native path selectors go in front matter. */
export function renderNativeRules(rules: readonly Rule[]): StandardsFile[] {
  return rules.map(({ id, when, body }) => markdown(`.claude/rules/${id}.md`,
    when.paths === undefined ? {} : { paths: when.paths }, body));
}

function contextSections(snapshot: Snapshot): string[] {
  const stacks = snapshot.stacks.flatMap(({ id, facts }) => facts?.trim() ? [`## Stack: ${id}\n\n${facts}`] : []);
  const projects = snapshot.projects.flatMap(({ id, config }) => {
    const lines = projectConfigLines(config);
    return lines.length ? [`## Project: ${id}\n\n${lines.join("\n")}`] : [];
  });
  return [...stacks, ...projects];
}

function ruleSections(rules: readonly Rule[]): string[] {
  return rules.map(({ level, id, body }) => `## ${level} ${id}\n\n${body}`);
}

/**
 * Stage all Rules once, in native path files or in the shared skill, each Skill and Command as a native skill or command
 * file with the Rules and Templates it links, and each Agent Profile preloading the shared skill and its linked Skills.
 */
export function renderNativeLean(snapshot: Snapshot): StandardsFile[] {
  const pathRules: Rule[] = [];
  const sharedRules: Rule[] = [];
  for (const item of snapshot.items) {
    if (item.kind === "rule") (item.when.paths?.length ? pathRules : sharedRules).push(item);
  }
  const name = "team-standards";
  const skill = markdown(`.claude/skills/${name}/SKILL.md`, {
    name, description: "Team rules, stack facts, and project guidance.",
  }, [
    "# Team standards",
    "Static guidance: use the sections relevant to your project and assignment.",
    ...contextSections(snapshot),
    ...ruleSections(sharedRules),
  ].join("\n\n"));

  const { items } = snapshot;
  // A Skill with the reserved ID (lint warns about it) is left out, so the generated team standards keep their path.
  const workspaceSkills = items.flatMap((item) => item.kind === "skill" && item.id !== name
    ? [{ path: `.claude/skills/${item.id}/SKILL.md`, text: renderAgentSkill({ ...item, body: renderDelivered(item, items) }) }] : []);
  const roles = items.flatMap((item) => {
    if (item.kind !== "agent" || item.skip) return [];
    const { id, native } = item;
    // Linked Skills are preloaded and bring their own links; the profile itself adds its output format.
    const linked = ownLinks(item, items);
    const skills = new YAMLSeq<string>();
    skills.items = [name, ...linked.skills.flatMap(({ id }) => id === name ? [] : [id])];
    skills.flow = true;
    const body = ["Carry out the assigned task using the preloaded team standards.", ...renderLinkSections(linked)].join("\n\n");
    return [markdown(`.claude/agents/${id}.md`, {
      name: id,
      description: native?.description || "Performs this team Role using the generated standards.",
      model: native?.model,
      effort: native?.effort,
      tools: native?.tools,
      disallowedTools: native?.disallowedTools,
      omitClaudeMd: true,
      skills,
    }, body)];
  });
  const commands = items.flatMap((item) => item.kind === "command" ? [renderNativeCommand(item, items)] : []);
  return [...renderNativeRules(pathRules), skill, ...workspaceSkills, ...roles, ...commands];
}

/** A Command as Claude Code reads it from .claude/commands; Claude spells the hint key argument-hint. */
function renderNativeCommand(command: Extract<Snapshot["items"][number], { kind: "command" }>, items: Snapshot["items"]) {
  const { id, description, argument_hint } = command;
  return markdown(`.claude/commands/${id}.md`,
    argument_hint === undefined ? { description } : { description, "argument-hint": argument_hint }, renderDelivered(command, items));
}

/** Self-contained fallback; include full bodies even for task- or keyword-gated Rules. */
export function renderClaudeMd(snapshot: Snapshot): string {
  const rules = snapshot.items.filter((item) => item.kind === "rule");
  return [
    "# Team standards",
    "Static guidance: use the sections relevant to your project and assignment.",
    ...contextSections(snapshot),
    ...ruleSections(rules.filter(({ level }) => level === "must")),
    ...ruleSections(rules.filter(({ level }) => level === "should")),
  ].join("\n\n") + "\n";
}

function trimBlankLines(text: string): string {
  return text.replace(/^\n+|\n+$/gu, "");
}

function nativeBody(text: string): string {
  const markdown = normalizeText(text.replace(/^\uFEFF/u, ""));
  if (markdown.startsWith("---\n")) {
    const rest = markdown.slice(3);
    const end = /\n---(?:\n|$)/u.exec(rest);
    if (end) {
      const meta = parseDocument(rest.slice(1, end.index));
      if (!meta.errors.length && (meta.contents === null || isMap(meta.contents))) {
        return trimBlankLines(rest.slice(end.index + end[0].length));
      }
    }
  }
  return trimBlankLines(markdown);
}

/** Match body text, ignoring native front matter and normalizing as in the snapshot. */
export function findNativeRuleDuplicates(snapshot: Snapshot, files: readonly StandardsFile[]) {
  const rulesByBody = new Map<string, string[]>();
  for (const item of snapshot.items) {
    if (item.kind !== "rule") continue;
    const body = trimBlankLines(normalizeText(item.body));
    if (!body) continue;
    const ids = rulesByBody.get(body) ?? [];
    ids.push(item.id);
    rulesByBody.set(body, ids);
  }
  return files.flatMap(({ path, text }) => {
    const ids = rulesByBody.get(nativeBody(text));
    return ids ? [{ path, ids }] : [];
  });
}
