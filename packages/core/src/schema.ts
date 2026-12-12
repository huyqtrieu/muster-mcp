import { z } from "zod";
import { classificationSchema } from "./classification-schema.ts";
import { normalizeText } from "./normalize.ts";
import { isRelativePath } from "./path.ts";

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

export const claudeEffortLevels = ["low", "medium", "high", "xhigh", "max"] as const;

const agent = z.strictObject({
  kind: z.literal("agent"),
  id,
  instructions: text,
  done: strings,
  default_task: text.optional(),
  rules: strings,
  kits: strings,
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

const discovery = {
  classification: classificationSchema.transform((value) => Object.keys(value).length ? value : undefined).optional(),
};

/** Discovery metadata is versioned by authoring, not compiled into runtime snapshots. */
export const authoredItemSchema = z.discriminatedUnion("kind", [
  rule.extend(discovery), stack, kit, agent.extend(discovery), project.extend(discovery), settings, fixtureSchema,
]);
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
} as const;

export const usesNativeEffort = (item: AuthoredItem) => item.kind === "agent" && item.native?.effort !== undefined;

const snapshot = z.strictObject({
  min_runtime: text,
  lint: z.int().positive(),
  org: text,
  version: z.int().positive(),
  changes: z.array(z.int().nonnegative()),
  settings: settings.extend({ digest }),
  stacks: z.array(stack.extend({ digest })),
  projects: z.array(project.extend({ digest })),
  items: z.array(z.discriminatedUnion("kind", [rule.extend({ digest }), kit.extend({ digest }), agent.extend({ digest })])),
  fixtures: z.array(fixtureSchema.extend({ digest })),
  roles: roleBindings,
});
const legacySnapshot = snapshot.extend({
  format: z.literal(snapshotCompatibility.legacy.format),
}).superRefine(({ items }, ctx) => {
  items.forEach((item, index) => {
    if (usesNativeEffort(item)) {
      ctx.addIssue({ code: "custom", path: ["items", index, "native", "effort"], message: "Native effort requires snapshot format 3." });
    }
  });
});
const effortSnapshot = snapshot.extend({
  format: z.literal(snapshotCompatibility.nativeEffort.format),
  min_runtime: z.literal(snapshotCompatibility.nativeEffort.min_runtime),
});

export const snapshotSchema = z.discriminatedUnion("format", [legacySnapshot, effortSnapshot]);
export type Snapshot = z.output<typeof snapshotSchema>;
