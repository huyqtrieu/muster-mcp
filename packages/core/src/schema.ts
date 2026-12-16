import { z } from "zod";
import { branchName, branchPattern } from "./branch.ts";
import { classificationSchema } from "./classification-schema.ts";
import { normalizeText } from "./normalize.ts";
import { isRelativePath } from "./path.ts";
import { providers } from "./providers.ts";

const text = z.string();
const strings = z.array(text);
const path = text.refine(isRelativePath, "expected a safe relative path");
const id = path.refine((value) => !value.includes("/"), "expected a single ID segment");
const when = z.strictObject({
  paths: strings.optional(),
  stacks: strings.optional(),
  projects: strings.optional(),
});

function keyed<T extends z.ZodType>(value: T) {
  return z.preprocess((input, ctx) => {
    if (typeof input === "object" && input !== null && !Array.isArray(input)) {
      const keys = new Set<string>();
      for (const key of Object.keys(input)) {
        const normalized = normalizeText(key);
        // Zod's record parser otherwise silently drops this key.
        if (normalized === "__proto__") ctx.addIssue({ code: "custom", message: "reserved key", path: [key] });
        else if (keys.has(normalized)) ctx.addIssue({ code: "custom", message: "duplicate key after normalization", path: [key] });
        keys.add(normalized);
      }
    }
    return input;
  }, z.record(text, value));
}

const rule = z.strictObject({
  kind: z.literal("rule"),
  id: path,
  when,
  slot: text.optional(),
  level: z.enum(["must", "should"]),
  tasks: strings.optional(),
  keywords: strings.optional(),
  summary: text,
  body: text,
  owner: text,
  review_by: z.iso.date(),
});

const detect = z.union([
  z.strictObject({ file: path, contains: strings.optional() }),
  z.strictObject({ file: z.literal("package.json"), dep: text, major: z.int().nonnegative().optional() }),
]);

const stack = z.strictObject({
  kind: z.literal("stack"),
  id,
  detect: z.array(detect),
  facts: text.optional(),
  kits: strings.optional(),
});

const kitFile = z.strictObject({
  path: text,
  bytes: z.int().nonnegative(),
  sha256: text.regex(/^[0-9a-f]{64}$/u),
  body: text,
});

const kit = z.strictObject({
  kind: z.literal("kit"),
  id,
  name: text,
  description: text,
  summary: text,
  when,
  files: z.array(kitFile),
});

// In a standards directory only paths are authored in kit.yaml; metadata comes from files/.
export const kitDescriptorSchema = kit.extend({
  files: z.array(z.strictObject({ path: text })),
});

export const claudeEffortLevels = providers["claude-code"].models.find((model) => model.id === "claude-opus-5-5")!.efforts as
  readonly ["low", "medium", "high", "xhigh", "max"];

/** Skill, Template and Command IDs are one lowercase-hyphen segment, the name agent clients expect for a skill or command. */
export const workspaceId = z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, "expected lowercase words joined by single hyphens");

const agent = z.strictObject({
  kind: z.literal("agent"),
  id,
  instructions: text,
  done: strings,
  default_task: text.optional(),
  rules: strings,
  kits: strings,
  /** Linked Skills and output Templates, delivered with the profile; lint owns limits, duplicates and unknown IDs. */
  skills: z.array(workspaceId).optional(),
  templates: z.array(workspaceId).optional(),
  brief_cap: z.int().positive(),
  skip: z.boolean(),
  native: z.strictObject({
    description: text,
    model: text.optional(),
    effort: z.enum(claudeEffortLevels).optional(),
    tools: strings.optional(),
    disallowedTools: strings.optional(),
    omit_claude_md: z.boolean().optional(),
  }).optional(),
});

/** Where pull requests go and which branches an agent must never push to; branches are compared without case. */
const projectGit = z.strictObject({
  base_branch: branchName,
  protected_branches: z.array(branchPattern).min(1).max(20).superRefine((patterns, ctx) => {
    const seen = new Set<string>();
    patterns.forEach((pattern, i) => {
      const key = pattern.toLowerCase();
      if (seen.has(key)) ctx.addIssue({ code: "custom", path: [i], message: `"${pattern}" is listed more than once.` });
      seen.add(key);
    });
  }),
});

const project = z.strictObject({
  kind: z.literal("project"),
  id,
  match: z.strictObject({ remotes: strings, roots: strings }),
  mode: z.enum(["inject", "observe", "enforce"]),
  config: z.strictObject({
    test: text.optional(),
    lint: text.optional(),
    run: text.optional(),
    folders: keyed(text).optional(),
    do_not_touch: strings.optional(),
  }).optional(),
  ungated: strings,
  stack_overrides: keyed(strings),
  log_paths: z.boolean().default(false),
  git: projectGit.optional(),
});

const settings = z.strictObject({
  kind: z.literal("settings"),
  id: z.literal("settings"),
  brief_chars: z.literal(6000),
  read_chars: z.literal(4000),
  pull_chars: z.literal(8000),
  compact_chars: z.literal(8000),
  inject_on_read: z.boolean(),
  tasks: keyed(strings),
});

export const fixtureSchema = z.strictObject({
  kind: z.literal("fixture"),
  id,
  project: text,
  role: text,
  path,
  stacks: strings,
  task: text.optional(),
  expect: strings,
  absent: strings.optional(),
});

const nonblank = z.string().trim().min(1);

/** What an agent step hands on; the format 2 runner checks each kind differently. */
const artifactKind = z.enum(["plan", "patch", "review", "notes", "pull-request"]);
export type ArtifactKind = z.output<typeof artifactKind>;

/** The Skills or Templates an agent step uses, by ID: at most 5, each once. */
const workspaceIds = z.array(workspaceId).max(5).superRefine((ids, ctx) => {
  const seen = new Set<string>();
  ids.forEach((value, i) => {
    if (seen.has(value)) ctx.addIssue({ code: "custom", path: [i], message: `"${value}" is listed more than once.` });
    seen.add(value);
  });
});

const stepAgent = z.strictObject({
  provider: text,
  model: nonblank.optional(),
  effort: text.optional(),
  profile: nonblank.optional(),
  assets: strings.optional(),
  skills: workspaceIds.optional(),
  templates: workspaceIds.optional(),
  instructions: text.max(2000).optional(),
  output: nonblank.optional(),
  /** Absent means `notes`. */
  produces: artifactKind.optional(),
});

const workflowStep = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/u),
  label: text.min(1).max(60),
  type: z.enum(["agent", "gate", "check"]),
  inputs: z.array(nonblank).max(10).optional(),
  independent_of: text.optional(),
  agent: stepAgent.optional(),
}).superRefine((step, ctx) => {
  if (step.type === "agent" && !step.agent) {
    ctx.addIssue({ code: "custom", path: ["agent"], message: "An agent step needs agent settings." });
  } else if (step.type !== "agent" && step.agent) {
    ctx.addIssue({ code: "custom", path: ["agent"], message: "Only an agent step takes agent settings." });
  }
  const seen = new Set<string>();
  step.inputs?.forEach((input, i) => {
    if (seen.has(input)) ctx.addIssue({ code: "custom", path: ["inputs", i], message: `Input "${input}" is listed more than once.` });
    seen.add(input);
  });
});

/**
 * Steps saved before format 2 could run took one `input`; this reads it as `inputs` so stored items and files keep
 * parsing. `both` says the step also set `inputs`, which then wins and the `input` is dropped.
 */
export const readLegacyInput = <Step extends object>(step: Step): { step: Step; both: boolean } => {
  if (!("input" in step)) return { step, both: false };
  const { input, ...rest } = step as Step & { input?: unknown; inputs?: unknown };
  if (input === undefined) return { step: rest as Step, both: false };
  if (rest.inputs !== undefined) return { step: rest as Step, both: true };
  return { step: { ...rest, inputs: [input] } as Step, both: false };
};

export const workflowStepSchema = z.preprocess((value, ctx) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  const { step, both } = readLegacyInput(value);
  if (both) ctx.addIssue({ code: "custom", path: ["input"], message: "A step takes either input or inputs, not both. Keep inputs." });
  return step;
}, workflowStep);

export const workflowEdgeSchema = z.strictObject({
  from: text,
  to: text,
  when: z.enum(["approved", "changes_requested", "passed", "failed"]).optional(),
  // Lint owns the 1 to 10 range (workflow_round_limit) so authors get a plain-language message.
  max_rounds: z.int().positive().optional(),
});

const workflow = z.strictObject({
  kind: z.literal("workflow"),
  id: path,
  name: text.min(1).max(120),
  description: text.optional(),
  assignment_defaults: z.strictObject({ role: text.optional() }).optional(),
  steps: z.array(workflowStepSchema).min(1).max(50),
  edges: z.array(workflowEdgeSchema).max(200),
  layout: z.record(text, z.strictObject({ x: z.number(), y: z.number() }))
    .refine((layout) => Object.keys(layout).length <= 50, "expected at most 50 layout entries").optional(),
});

/**
 * The Rules to follow first and the output Templates a Skill or Command links, in authored order. They never affect rule
 * selection; lint owns their limits, duplicates and unknown IDs so authors get a plain-language message.
 */
const links = {
  rules: z.array(path).optional(),
  templates: z.array(workspaceId).optional(),
};

/**
 * Lint owns the body checks (skill_body, template_body, command_body and their limits) and the argument hint checks so
 * authors get a plain-language message.
 */
const skill = z.strictObject({
  kind: z.literal("skill"),
  id: workspaceId,
  name: text.min(1).max(120),
  description: text.min(1),
  body: text,
  ...links,
});

const template = z.strictObject({
  kind: z.literal("template"),
  id: workspaceId,
  name: text.min(1).max(120),
  description: text.min(1),
  body: text,
});

/** A prompt an agent runs by name, like /review-pr; `argument_hint` is what the client shows after the name. */
const command = z.strictObject({
  kind: z.literal("command"),
  id: workspaceId,
  name: text.min(1).max(120),
  description: text.min(1),
  argument_hint: text.optional(),
  body: text,
  ...links,
});

const discovery = {
  classification: classificationSchema.transform((value) => Object.keys(value).length ? value : undefined).optional(),
};

/** Discovery metadata is versioned by authoring, not compiled into runtime snapshots. */
export const authoredItemSchema = z.discriminatedUnion("kind", [
  rule.extend(discovery), stack, kit, agent.extend(discovery), project.extend(discovery), settings, fixtureSchema, workflow.safeExtend(discovery),
  skill.extend(discovery), template.extend(discovery), command.extend(discovery),
]);
export type WorkflowItem = Extract<AuthoredItem, { kind: "workflow" }>;
export type AuthoredItem = z.output<typeof authoredItemSchema>;

const digest = text.regex(/^[0-9a-f]{12}$/u);
// A compiled Rule ID is a literal map key, including keys Zod's record parser drops.
const roleBindings = z.preprocess(
  (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? Object.entries(value) : undefined,
  z.array(z.tuple([path, z.array(id)])),
).transform((entries) => Object.fromEntries(entries));

export const snapshotCompatibility = {
  legacy: { format: 2, min_runtime: "0.0.1" },
  nativeEffort: { format: 3, min_runtime: "0.0.2" },
  skills: { format: 4, min_runtime: "0.0.3" },
  gitWorkflow: { format: 5, min_runtime: "0.0.4" },
  commands: { format: 6, min_runtime: "0.0.5" },
  links: { format: 7, min_runtime: "0.0.6" },
} as const;

export const usesNativeEffort = (item: AuthoredItem) => item.kind === "agent" && item.native?.effort !== undefined;
export const usesGitWorkflow = (item: AuthoredItem) => item.kind === "project" && item.git !== undefined;

/** The link fields each kind may carry; empty and absent mean the same. */
export const linkFields = { skill: ["rules", "templates"], command: ["rules", "templates"], agent: ["skills", "templates"] } as const;
type Linkable = { kind: string; rules?: unknown; templates?: unknown; skills?: unknown };
const linkedFields = (item: Linkable): readonly string[] =>
  Object.hasOwn(linkFields, item.kind) ? linkFields[item.kind as keyof typeof linkFields] : [];

/** The fields of an item that link Rules, Skills or Templates and are not empty. */
export const usedLinkFields = (item: Linkable) => linkedFields(item).filter((field) => {
  const value = (item as Record<string, unknown>)[field];
  return Array.isArray(value) && value.length > 0;
});

/** A Skill or Command linking Rules or Templates, or an Agent Profile linking Skills or Templates. */
export const usesLinks = (item: Linkable) => usedLinkFields(item).length > 0;

/** The key (kind:id) of every item an item links, each once, in the order authored. */
export const linkedKeys = (item: Linkable): string[] => [...new Set(usedLinkFields(item).flatMap((field) =>
  ((item as Record<string, unknown>)[field] as unknown[]).map((id) => `${field.slice(0, -1)}:${String(id)}`)))];

const snapshot = z.strictObject({
  min_runtime: text,
  lint: z.int().positive(),
  org: text,
  version: z.int().positive(),
  changes: z.array(z.int().nonnegative()),
  settings: settings.extend({ digest }),
  stacks: z.array(stack.extend({ digest })),
  projects: z.array(project.extend({ digest })),
  items: z.array(z.discriminatedUnion("kind", [
    rule.extend({ digest }), kit.extend({ digest }), agent.extend({ digest }), skill.extend({ digest }), template.extend({ digest }),
    command.extend({ digest }),
  ])),
  fixtures: z.array(fixtureSchema.extend({ digest })),
  roles: roleBindings,
});
export const isSkillOrTemplate = (item: { kind: string }) => item.kind === "skill" || item.kind === "template";
export const isCommand = (item: { kind: string }) => item.kind === "command";

/** Only format 7 carries links from Skills, Commands and Agent Profiles, so older runtimes never meet them. */
const withoutLinks = ({ items }: z.output<typeof snapshot>, ctx: z.RefinementCtx) => {
  items.forEach((item, index) => {
    for (const field of usedLinkFields(item)) {
      ctx.addIssue({
        code: "custom", path: ["items", index, field], message: "Linked Rules, Skills and Templates require snapshot format 7.",
      });
    }
  });
};

/** Only formats 6 and 7 carry Commands, so older runtimes never meet them. */
const withoutCommands = ({ items }: z.output<typeof snapshot>, ctx: z.RefinementCtx) => {
  items.forEach((item, index) => {
    if (isCommand(item)) {
      ctx.addIssue({ code: "custom", path: ["items", index, "kind"], message: "Commands require snapshot format 6." });
    }
  });
};

/** Only format 5 carries a project's Git workflow, so older runtimes never meet it. */
const withoutGitWorkflow = ({ projects }: z.output<typeof snapshot>, ctx: z.RefinementCtx) => {
  projects.forEach((project, index) => {
    if (project.git !== undefined) {
      ctx.addIssue({
        code: "custom", path: ["projects", index, "git"], message: "A project's Git workflow requires snapshot format 5.",
      });
    }
  });
};

/** Only formats 4 to 6 carry Skills and Templates, so older runtimes never meet them. */
const withoutSkillsOrTemplates = ({ items }: z.output<typeof snapshot>, ctx: z.RefinementCtx) => {
  items.forEach((item, index) => {
    if (isSkillOrTemplate(item)) {
      ctx.addIssue({ code: "custom", path: ["items", index, "kind"], message: "Skills and Templates require snapshot format 4." });
    }
  });
};
const legacySnapshot = snapshot.extend({
  format: z.literal(snapshotCompatibility.legacy.format),
}).superRefine((value, ctx) => {
  value.items.forEach((item, index) => {
    if (usesNativeEffort(item)) {
      ctx.addIssue({ code: "custom", path: ["items", index, "native", "effort"], message: "Native effort requires snapshot format 3." });
    }
  });
  withoutSkillsOrTemplates(value, ctx);
  withoutGitWorkflow(value, ctx);
  withoutCommands(value, ctx);
  withoutLinks(value, ctx);
});
const effortSnapshot = snapshot.extend({
  format: z.literal(snapshotCompatibility.nativeEffort.format),
  min_runtime: z.literal(snapshotCompatibility.nativeEffort.min_runtime),
}).superRefine((value, ctx) => {
  withoutSkillsOrTemplates(value, ctx);
  withoutGitWorkflow(value, ctx);
  withoutCommands(value, ctx);
  withoutLinks(value, ctx);
});

const skillsSnapshot = snapshot.extend({
  format: z.literal(snapshotCompatibility.skills.format),
  min_runtime: z.literal(snapshotCompatibility.skills.min_runtime),
}).superRefine((value, ctx) => {
  withoutGitWorkflow(value, ctx);
  withoutCommands(value, ctx);
  withoutLinks(value, ctx);
});

/** Format 5 is a superset of format 4: it may also carry Skills, Templates and native effort. */
const gitWorkflowSnapshot = snapshot.extend({
  format: z.literal(snapshotCompatibility.gitWorkflow.format),
  min_runtime: z.literal(snapshotCompatibility.gitWorkflow.min_runtime),
}).superRefine((value, ctx) => {
  withoutCommands(value, ctx);
  withoutLinks(value, ctx);
});

/** Format 6 is a superset of format 5: it may also carry a project's Git workflow, Skills, Templates and native effort. */
const commandsSnapshot = snapshot.extend({
  format: z.literal(snapshotCompatibility.commands.format),
  min_runtime: z.literal(snapshotCompatibility.commands.min_runtime),
}).superRefine(withoutLinks);

/** Format 7 is a superset of format 6: it may also carry Commands, a project's Git workflow, Skills, Templates and native effort. */
const linksSnapshot = snapshot.extend({
  format: z.literal(snapshotCompatibility.links.format),
  min_runtime: z.literal(snapshotCompatibility.links.min_runtime),
});

export const snapshotSchema = z.discriminatedUnion("format", [
  legacySnapshot, effortSnapshot, skillsSnapshot, gitWorkflowSnapshot, commandsSnapshot, linksSnapshot,
]);
export type Snapshot = z.output<typeof snapshotSchema>;
