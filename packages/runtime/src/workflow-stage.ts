import {
  composeBriefWithReferences, lintWorkflow, renderAgentSkill, renderDelivered, type Snapshot, type StandardsFile,
} from "../../core/src/index.ts";
import { isKitPayloadPath } from "../../core/src/path.ts";
import { workflowConfigurationPath, type WorkflowConfiguration, type WorkflowConfigurationV2 } from "../../core/src/workflow.ts";
import { readBriefAssignment } from "./brief-assignment.ts";
import { writeExport } from "./export-files.ts";
import { fromJson, pathInRoot, sha256, toJson } from "./workflow-files.ts";
import { inventory, inventoryPath, type Inventory } from "./workflow-records.ts";
import {
  bundleGitOf, manifestV2, snapshotPath, stepBriefPath, stepReferencesPath, stepSkillPath, stepTemplatePath, type ManifestV2,
} from "./workflow-records-v2.ts";
import { runbook, runbookRevision } from "./workflow-runbook.ts";
import { assetSlot, graphRunbookRevision, profileItems, renderGraphRunbook } from "./workflow-runbook-v2.ts";

/** Everything a portable bundle is staged from, once the snapshot and the reviewed inventory are read. */
export interface StageInput {
  snapshot: Snapshot;
  /** The snapshot's bytes, whose sha256 bundle.json records; snapshot.json, when staged, holds exactly these bytes. */
  snapshotBytes: Buffer;
  /** The workflow configuration that supplies the assignment; absent for a plain format 1 assignment. */
  config?: WorkflowConfiguration | WorkflowConfigurationV2;
  role: string;
  task: string;
  /** Target paths as given on the command line, or the configured paths joined to the repository root. */
  targets: string[];
  /** The repository the configured paths were joined to; required with config. */
  repositoryRoot?: string;
  inventoryBytes: Buffer;
  dest: string;
  source: NonNullable<ManifestV2["source"]>;
  /** Stage snapshot.json in the bundle; only a pulled format 2 bundle can carry it. */
  includeSnapshot: boolean;
}

function record({ path, text }: StandardsFile) {
  return { path, sha256: sha256(text) };
}

type SnapshotItem = Snapshot["items"][number];

/**
 * The text a bundle stages for a Skill (its SKILL.md, with the approved Rules and Templates it links) or a Template (its
 * body), and std pull prints for it. A linked Template in omitTemplates is staged beside the Skill, so it is named by ID.
 */
export function workspaceItemText(item: Extract<SnapshotItem, { kind: "skill" | "template" }>, items: Snapshot["items"],
                                  omitTemplates?: ReadonlySet<string>): string {
  return item.kind === "skill" ? renderAgentSkill({ ...item, body: renderDelivered(item, items, { omitTemplates }) }) : `${item.body}\n`;
}

/** The IDs of one kind of snapshot item, the catalog a workflow's references are linted against. */
const idsOf = (snapshot: Snapshot, kind: SnapshotItem["kind"]) =>
  new Set(snapshot.items.flatMap((item) => item.kind === kind ? [item.id] : []));

type Step = WorkflowConfigurationV2["steps"][number];

/**
 * The Skills and Templates an agent step's Agent Profile links that the snapshot has and the step doesn't name itself, in
 * the order the profile links them. A link the snapshot lacks was warned about at compile and is left out.
 */
export function profileLinks(snapshot: Snapshot, step: Step): { skills: string[]; templates: string[] } {
  const profile = snapshot.items.find((item) => item.kind === "agent" && item.id === step.agent?.profile);
  const linked = (kind: "skill" | "template", ids: readonly string[] = [], named: readonly string[] = []) =>
    ids.filter((id) => !named.includes(id) && snapshot.items.some((item) => item.kind === kind && item.id === id));
  return profile?.kind === "agent"
    ? { skills: linked("skill", profile.skills, step.agent?.skills), templates: linked("template", profile.templates, step.agent?.templates) }
    : { skills: [], templates: [] };
}

/**
 * Skills or Templates staged for an agent step, from the snapshot, as files under the step's directory, by ID: the ones the
 * step names, then the ones its Agent Profile brings. Every Template staged for the step is staged once, so a Skill that
 * also links it names it by ID.
 */
function stepItems(snapshot: Snapshot, step: Step, kind: "skill" | "template", ids: readonly string[], staged: ReadonlySet<string>) {
  return ids.map((id): [string, StandardsFile] => {
    const item = snapshot.items.find((found) => found.kind === kind && found.id === id);
    // Lint refuses a step naming an item the snapshot lacks before anything is staged.
    if (item?.kind !== kind) throw new Error(`Step ${JSON.stringify(step.id)} uses ${kind} ${JSON.stringify(id)}, which the snapshot lacks.`);
    const path = kind === "skill" ? stepSkillPath(step.id, id) : stepTemplatePath(step.id, id);
    return [id, { path, text: workspaceItemText(item, snapshot.items, staged) }];
  });
}

/**
 * The REFERENCES.md for one composed Brief, then the Kit files it lists, staged under kits/ at the bundle root. A note
 * goes after the opening line.
 */
function renderReferences({ supplementalRules, referencedKits }: ReturnType<typeof composeBriefWithReferences>,
                          path = "REFERENCES.md", note?: string): [StandardsFile, ...StandardsFile[]] {
  const sections = ["# Offline references", ["These Rules and Kits come from the same snapshot as BRIEF.md.", note].filter(Boolean).join(" ")];
  const files: StandardsFile[] = [];
  if (supplementalRules.length) {
    sections.push("## Supplemental Rules");
    for (const { id, digest, body } of supplementalRules) sections.push(`### rule:${id}@${digest}`, body);
  }
  if (referencedKits.length) {
    sections.push("## Referenced Kits");
    for (const { id, digest, name, description, files: payload } of referencedKits) {
      const kitFiles = payload.map(({ path, body }) => {
        const staged = `kits/${id}/files/${path}`;
        if (!isKitPayloadPath(staged)) throw new Error(`Unsafe Kit payload path: ${JSON.stringify(staged)}.`);
        return { path: staged, text: body };
      });
      sections.push(`### kit:${id}@${digest}`, [name, description].filter(Boolean).join("\n"),
        kitFiles.length ? kitFiles.map(({ path }) => `- ${JSON.stringify(path)}`).join("\n") : "No files in this Kit.");
      files.push(...kitFiles);
    }
  }
  return [{ path, text: `${sections.join("\n\n")}\n` }, ...files];
}

/**
 * Refuses a format 2 workflow that lint rejects or whose steps use assets the reviewed inventory does not pin, and prints
 * lint warnings to stderr without refusing.
 */
function checkGraph(config: WorkflowConfigurationV2, snapshot: Snapshot, pins: Inventory) {
  const workflowRef = manifestV2.shape.workflow.safeParse(config.workflow);
  if (!workflowRef.success) {
    throw new Error(`workflow configuration: invalid workflow.${workflowRef.error.issues[0]!.path.join(".")}; download it from the console again.`);
  }
  // The whole snapshot is the catalog, so a step naming a Skill or Template it lacks is an error even when it has none.
  const diagnostics = lintWorkflow({ kind: "workflow", id: config.workflow.key, name: config.name, steps: config.steps, edges: config.edges },
    { agentProfiles: idsOf(snapshot, "agent"), skills: idsOf(snapshot, "skill"), templates: idsOf(snapshot, "template") });
  const errors = diagnostics.filter(({ severity }) => severity === "error");
  if (errors.length) {
    throw new Error([`Workflow ${JSON.stringify(config.name)} has errors. Fix them in the workflow editor and download it again.`,
      ...errors.map(({ code, field, message }) => `${code} at ${field}: ${message}`)].join("\n"));
  }
  for (const { code, field, message } of diagnostics.filter(({ severity }) => severity === "warning")) {
    console.error(`warning ${code} at ${field}: ${message}`);
  }
  const slots = Object.keys(pins.assets);
  for (const step of config.steps) {
    for (const asset of step.agent?.assets ?? []) {
      if (!slots.includes(assetSlot(asset))) {
        throw new Error(`Step ${JSON.stringify(step.id)} uses asset ${JSON.stringify(asset)}, which the reviewed inventory does not pin. ` +
          "Use planning, tdd, verification or review.");
      }
    }
  }
}

/**
 * Resolves the assignment against the enrolled repository and writes a new bundle to dest: the Brief and its
 * references, the runbook, the reviewed inventory and, for a workflow, its staged configuration. A format 2 bundle also
 * gets a Brief and references for every agent step, composed for the step's Agent Profile or else the assignment Role,
 * with the Skills and Templates the step names and those its Agent Profile links, and snapshot.json when asked, and pins
 * the project's Git workflow from the snapshot when it declares one. bundle.json is written last.
 */
export async function stageBundle(input: StageInput): Promise<void> {
  const { snapshot, snapshotBytes, config, targets, repositoryRoot, inventoryBytes, dest, source, includeSnapshot } = input;
  const graph = config?.format === 2 ? config : undefined;
  if (includeSnapshot && !graph) throw new Error("Only a format 2 workflow bundle can carry its snapshot.");
  if (includeSnapshot && source.kind !== "pull") throw new Error("Only a pulled bundle can carry its snapshot.");
  const assignment = await readBriefAssignment(snapshot, input.role, input.task, targets);
  if (!assignment) {
    const shown = config ? "." : targets[0] ?? ".";
    throw new Error(`Cannot prepare a bundle for ${JSON.stringify(shown)}: no enrolled project. Run from or target an enrolled repository.`);
  }
  const { project, role, task } = assignment;
  const paths = assignment.targets.flatMap(({ path }) => path === undefined ? [] : [path]);
  for (const path of paths) {
    if (!pathInRoot.safeParse(path).success) throw new Error(`Unsafe target path for a portable bundle: ${JSON.stringify(path)}.`);
  }
  if (config && (repositoryRoot !== assignment.repositoryRoot || config.assignment.paths.some((path, index) => path !== paths[index]))) {
    throw new Error("Configured paths must resolve inside the current repository without symlink aliases.");
  }
  const pinned = fromJson(inventoryBytes, inventory, "reviewed inventory");
  if (graph) checkGraph(graph, snapshot, pinned);
  // The staged configuration carries the resolved assignment, and the runbook is rendered from it as start renders it.
  const staged = config && { ...config, assignment: { role, task, paths } };
  const pins = { path: inventoryPath, text: inventoryBytes.toString("utf8") };
  // Copied from the snapshot's project, as validation compares it, never from a draft.
  const git = graph ? bundleGitOf(project) : undefined;
  const composed = composeBriefWithReferences(snapshot, assignment);
  const brief = { path: "BRIEF.md", text: composed.text };
  const supporting = renderReferences(composed);
  if (staged) supporting.push({ path: workflowConfigurationPath, text: toJson(staged) });

  const steps: NonNullable<ManifestV2["steps"]> = {};
  if (graph) {
    const kits = new Set(supporting.map(({ path }) => path));
    for (const step of graph.steps) {
      if (step.type !== "agent") continue;
      const stepRole = step.agent?.profile ?? role;
      const stepComposed = composeBriefWithReferences(snapshot, { ...assignment, role: stepRole });
      const stepBrief = { path: stepBriefPath(step.id), text: stepComposed.text };
      const [references, ...kitFiles] = renderReferences(stepComposed, stepReferencesPath(step.id),
        "Kit file paths are relative to the bundle root.");
      const profile = profileLinks(snapshot, step);
      const templateIds = [...step.agent?.templates ?? [], ...profile.templates];
      const skills = stepItems(snapshot, step, "skill", [...step.agent?.skills ?? [], ...profile.skills], new Set(templateIds));
      const templates = stepItems(snapshot, step, "template", templateIds, new Set(templateIds));
      supporting.push(stepBrief, references, ...[...skills, ...templates].map(([, file]) => file));
      // Every Brief comes from one snapshot, so a Kit file another Brief already staged has the same contents.
      for (const file of kitFiles) {
        if (kits.has(file.path)) continue;
        kits.add(file.path);
        supporting.push(file);
      }
      const recorded = (files: [string, StandardsFile][]) => Object.fromEntries(files.map(([id, file]) => [id, record(file)]));
      steps[step.id] = {
        role: stepRole, brief: record(stepBrief), references: record(references), skills: recorded(skills), templates: recorded(templates),
      };
    }
  }
  // The runbook lists what each step's Agent Profile brings as bundle.json records it, as validation reads it back.
  const guide = { path: "RUNBOOK.md", text: staged?.format === 2
    ? renderGraphRunbook(staged, graphRunbookRevision, git, profileItems(staged, steps)) : runbook };
  if (includeSnapshot) {
    // The bytes go in as given, so the file's digest is the one bundle.json records.
    const text = snapshotBytes.toString("utf8");
    if (sha256(text) !== sha256(snapshotBytes)) throw new Error(`${snapshotPath}: the snapshot bytes are not UTF-8 text.`);
    supporting.push({ path: snapshotPath, text });
  }

  const records = {
    assignment: { project: project.id, role, task, paths },
    snapshot: { org: snapshot.org, version: snapshot.version, format: snapshot.format, sha256: sha256(snapshotBytes) },
    runbook: { revision: graph ? graphRunbookRevision : runbookRevision, ...record(guide) },
    brief: record(brief),
    inventory: record(pins),
    artifacts: supporting.map(record),
  };
  const manifest = graph
    ? { format: 2, workflow: graph.workflow, ...records, steps, source, ...(git ? { git } : {}) } : { format: 1, ...records };
  // Write the manifest last so an interrupted export has no completed bundle to consume.
  await writeExport(dest, [brief, guide, pins, ...supporting, { path: "bundle.json", text: toJson(manifest) }]);
}
