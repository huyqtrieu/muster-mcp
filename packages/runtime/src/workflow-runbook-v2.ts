import { producedKind, resolveInput, workflowEdges, workflowOrder, type ArtifactKind, type WorkflowEdge } from "../../core/src/index.ts";
import { workflowClients, type WorkflowConfigurationV2 } from "../../core/src/workflow.ts";
import { continuation, type Outcome } from "./workflow-graph-run.ts";
import { stepBriefPath, stepSkillPath, stepTemplatePath, type BundleGit } from "./workflow-records-v2.ts";

/**
 * The runbook revision new bundles get. Revisions 1 (without step Briefs), 2 (step Briefs, "pull" resolved to the staged
 * references), 3 (std pull answers from the bundle), 4 (staged Skills and Templates, pull-request steps) and 5 (the
 * Project's Git workflow) are frozen: their text must not change.
 */
export const graphRunbookRevision = 6;
type Revision = 1 | 2 | 3 | 4 | 5 | typeof graphRunbookRevision;

/** Per agent step, the IDs of the Skills and Templates its Agent Profile brings that the step doesn't name itself. */
export type ProfileItems = Record<string, { skills: readonly string[]; templates: readonly string[] }>;

/**
 * From revision 6, the Skills and Templates bundle.json records for each agent step beyond those the step names: the ones
 * its Agent Profile links, in the order recorded. Staging and validation both read them from the recorded steps, so the
 * runbook renders the same bytes at both.
 */
export function profileItems(config: Pick<WorkflowConfigurationV2, "steps">,
                             steps: Partial<Record<string, { skills?: Record<string, unknown>; templates?: Record<string, unknown> }>> = {}): ProfileItems {
  return Object.fromEntries(config.steps.flatMap((step) => {
    const recorded = steps[step.id];
    if (step.type !== "agent" || !recorded) return [];
    const beyond = (staged: Record<string, unknown> = {}, named: readonly string[] = []) =>
      Object.keys(staged).filter((id) => !named.includes(id));
    return [[step.id, { skills: beyond(recorded.skills, step.agent?.skills), templates: beyond(recorded.templates, step.agent?.templates) }]];
  }));
}

/** A step's `review` asset is the inventory's `reviewer` slot; every other asset name is its slot. */
export const assetSlot = (asset: string) => asset === "review" ? "reviewer" : asset;

/** What a pull-request step does outside the developer's machine. */
const remoteEffect = `- Changes the remote: it pushes one new branch and opens one pull request,
  never pushes to the base branch, never force-pushes, never merges. The
  client's own Git and forge credentials are used (for example gh); Muster's
  MCP Token is never involved.`;

/** From revision 5, where a pull request goes when the Project declares no Git workflow. */
const startBranchBase = `- Git workflow: the Project declares none. Open the pull request against the
  branch the run started from (baseBranch in handoff.json) with --base and
  that branch; if baseBranch is null, ask the operator for the base.`;

/** Wraps a list item at 78 columns, continuing it two spaces in. */
function listItem(text: string): string {
  const lines: string[] = [];
  let line = "-";
  for (const word of text.split(" ")) {
    if (line.length > 1 && line.length + 1 + word.length > 78) {
      lines.push(line);
      line = " ";
    }
    line += ` ${word}`;
  }
  return [...lines, line].join("\n");
}

/**
 * From revision 5, what a pull-request step's branch checks are for and, when the Project declares a Git workflow, where
 * its run must start.
 */
const branchChecks = (git: BundleGit | undefined) => listItem([
  "Branch checks: they catch mistakes and drift; they do not replace branch protection on the Git host, which the team",
  "should configure for the protected branches.",
  ...(git ? ["Start this run from a checkout the project enrolls (by remote or root), so a worktree must match the project's roots or remotes."] : []),
].join(" "));

/** From revision 5, the Project's Git workflow as a pull-request step's section states it. */
const gitWorkflow = ({ baseBranch, protectedBranches }: BundleGit) => listItem([
  `Git workflow: the Project's base branch is ${quote(baseBranch)} and its protected branches are ${list(protectedBranches)}.`,
  `Open the pull request against the base branch with --base ${quote(baseBranch)}.`,
  "In a protected branch, * matches any characters except / and a ** segment matches any number of whole segments.",
].join(" "));

/** Capabilities an agent session must report for what its step produces. */
export const kindCapabilities: Record<ArtifactKind, readonly string[]> = {
  plan: ["read-repository", "write-plan"],
  patch: ["read-repository", "edit-in-scope"],
  review: ["read-handoff", "separate-session", "read-only-review"],
  notes: ["read-repository"],
  "pull-request": ["read-repository", "commit", "push-branch", "open-pull-request"],
};

type Step = WorkflowConfigurationV2["steps"][number];

const quote = (value: string) => JSON.stringify(value);
const list = (values: readonly string[]) => values.map(quote).join(", ");
// Labels go in headings, so control characters and line breaks collapse to single spaces.
const heading = (label: string) => label.replace(/[\s\x00-\x1f\x7f-\x9f]+/gu, " ").trim();

const conditions: Record<NonNullable<WorkflowEdge["when"]>, string> = {
  approved: "When approved",
  changes_requested: "When changes requested",
  passed: "When passed",
  failed: "When failed",
};
const outcomeLabels: Record<Outcome, string> = {
  done: "When done",
  approved: conditions.approved,
  "changes-requested": conditions.changes_requested,
  passed: conditions.passed,
  failed: conditions.failed,
};

/** The outcomes a step can end with. */
const outcomesOf = (step: Step): Outcome[] => step.type === "check" ? ["passed", "failed"]
  : step.type === "gate" || producedKind(step) === "review" ? ["approved", "changes-requested"] : ["done"];
const ends = "none; accepting this step can complete the run.";
const stops = "none; the run pauses here for a human.";

/** From revision 3, a patch for an assignment without target paths may change any repository file. */
const openScopePatch = `kind "patch", session, baseRevision and planSha256 from the plan
  input, and patch: a ref to the patch against that base. The patch may change
  any file in the repository, never a file outside it or under .git.`;

const submissions: Record<ArtifactKind | "gate" | "check", string> = {
  plan: `kind "plan", session and plan: a ref to a plan file
  {baseRevision, body, requiredChecks: [{id, command}]}. baseRevision is the
  full Git commit ID the plan builds on.`,
  patch: `kind "patch", session, baseRevision and planSha256 from the plan
  input, and patch: a ref to the patch against that base. The patch may change
  only the assignment's target paths.`,
  review: `kind "review", session, mode "manual", patchSha256 of the patch
  input, findings (a ref) and verdict "approved" or "changes-requested".`,
  notes: `kind "notes", session and notes: a ref to any text file. Notes are
  recorded by digest only.`,
  "pull-request": `kind "pull-request", session, baseRevision: the plan's approved
  base; patchSha256: the sha256 of the accepted patch input; branch: the new
  branch pushed, a short branch name (not @, and not starting with refs/,
  heads/, tags/ or remotes/) that is not main, not master and not the branch
  the run started from (baseBranch in handoff.json), compared without regard
  to case; headRevision: the pushed commit, a full Git commit ID available
  locally, one commit whose only parent is baseRevision and whose tree is the
  base tree with the accepted patch applied; url: the https URL of the pull
  request opened, with no user name, password, query or fragment; and
  description: a ref to the pull request description, a non-empty Markdown
  file in the format of the step's Templates. The runner checks the commit
  offline; that the pull request exists is the session's attestation. Keep
  the pushed branch, or its commit, in the local repository: later validation
  re-reads headRevision.`,
  gate: `kind "gate" and approval {by, decision, inputs}. decision is
  "approved" or "changes-requested"; inputs maps each input name to the
  sha256 of the accepted artifact the approver read.`,
  check: `kind "check" and verification: a ref to a verification file
  {format: 1, runId, round, patchSha256, checks: [{id, command, result, log?}]}
  bound to the patch input. List every required check of the plan once;
  result is "passed", "failed" or "not-run".`,
};

/** From revision 5, a pull-request submission when the Project declares a Git workflow. */
const protectedPullRequest = `kind "pull-request", session, baseRevision: the plan's approved
  base; patchSha256: the sha256 of the accepted patch input; branch: the new
  branch pushed, a short branch name (not @, and not starting with refs/,
  heads/, tags/ or remotes/) that is not main, not master, not the branch
  the run started from (baseBranch in handoff.json) and not the Project's
  base branch, and that matches none of the Project's protected branches,
  compared without regard to case; headRevision: the pushed commit, a full
  Git commit ID available locally, one commit whose only parent is
  baseRevision and whose tree is the base tree with the accepted patch
  applied; url: the https URL of the pull request opened, with no user name,
  password, query or fragment; and description: a ref to the pull request
  description, a non-empty Markdown file in the format of the step's
  Templates. The runner checks the commit offline; that the pull request
  exists is the session's attestation. Keep the pushed branch, or its
  commit, in the local repository: later validation re-reads headRevision.`;

function agentLines({ agent }: Step): string[] {
  if (!agent) return [];
  const provider = Object.hasOwn(workflowClients, agent.provider)
    ? `${workflowClients[agent.provider as keyof typeof workflowClients]} (${quote(agent.provider)})` : quote(agent.provider);
  const lines = [
    `- Provider: ${provider}, model ${agent.model === undefined ? "provider default" : quote(agent.model)}, ` +
      `effort ${agent.effort === undefined ? "not set" : quote(agent.effort)}`,
    `- Agent Profile: ${agent.profile === undefined ? "none" : quote(agent.profile)}`,
    `- Assets: ${agent.assets?.length ? list(agent.assets.map(assetSlot)) : "none"}`,
  ];
  if (agent.instructions !== undefined) lines.push(`- Instructions: in workflow-config.json`);
  return lines;
}

function stepSection(config: WorkflowConfigurationV2, step: Step, position: number, back: Set<WorkflowEdge>, revision: Revision,
                     git: BundleGit | undefined, profile: ProfileItems[string] | undefined): string {
  const kind = producedKind(step);
  if (kind === "pull-request" && revision < 4) throw new Error(`Runbook revision ${revision} has no pull-request step; prepare a new bundle.`);
  const type = step.type === "agent"
    ? kind === "pull-request" ? "agent step that opens a pull request" : `agent step that produces ${kind === "notes" ? "notes" : `a ${kind}`}`
    : step.type === "gate" ? "gate (a person approves or requests changes)" : "check (the operator runs the plan's required checks)";
  const inputs = (step.inputs ?? []).map((name) => {
    const source = resolveInput(config, step.id, name);
    return source ? `${quote(name)} from ${quote(source.step)}` : quote(name);
  });
  const lines = [`### ${position}. ${heading(step.label)} (${step.id})`, "", `- Type: ${type}`];
  if (revision !== 1 && step.type === "agent") {
    lines.push(`- Brief: ${stepBriefPath(step.id)} and the REFERENCES.md beside it, for Role ${quote(step.agent?.profile ?? config.assignment.role)}`);
  }
  if (revision >= 4 && step.agent?.skills?.length) {
    lines.push(`- Skills: ${step.agent.skills.map((id) => stepSkillPath(step.id, id)).join(", ")}`);
  }
  if (revision >= 4 && step.agent?.templates?.length) {
    lines.push(`- Templates: ${step.agent.templates.map((id) => stepTemplatePath(step.id, id)).join(", ")}`);
  }
  if (revision >= 6 && profile?.skills.length) {
    lines.push(`- Agent Profile Skills: ${profile.skills.map((id) => stepSkillPath(step.id, id)).join(", ")}`);
  }
  if (revision >= 6 && profile?.templates.length) {
    lines.push(`- Agent Profile Templates: ${profile.templates.map((id) => stepTemplatePath(step.id, id)).join(", ")}`);
  }
  lines.push(...agentLines(step));
  lines.push(`- Inputs: ${inputs.length ? inputs.join(", ") : "none"}`);
  if (step.independent_of !== undefined) lines.push(`- Independent of: ${quote(step.independent_of)}`);
  if (kind !== null) lines.push(`- Session capabilities: ${kindCapabilities[kind].join(", ")}`);
  if (kind === "pull-request") lines.push(remoteEffect);
  const guarded = revision >= 5 && kind === "pull-request";
  if (guarded) lines.push(git ? gitWorkflow(git) : startBranchBase, branchChecks(git));
  const open = revision >= 3 && kind === "patch" && !config.assignment.paths.length;
  lines.push(`- Submit: ${open ? openScopePatch : guarded && git ? protectedPullRequest : submissions[kind ?? (step.type as "gate" | "check")]}`);
  const out = config.edges.filter((edge) => edge.from === step.id);
  const outcomes = outcomesOf(step);
  if (!out.length && outcomes.length === 1) {
    lines.push(`- Next: ${ends}`);
  } else {
    lines.push("- Next:");
    for (const edge of out) {
      const when = edge.when === undefined ? "Always" : conditions[edge.when];
      lines.push(back.has(edge)
        ? `  - ${when}: back to ${quote(edge.to)}, at most ${edge.max_rounds} round${edge.max_rounds === 1 ? "" : "s"}`
        : `  - ${when}: ${quote(edge.to)}`);
    }
    // Outcomes no edge takes end the run if they are positive and the step has no next step; otherwise they pause it.
    for (const outcome of outcomes) {
      const next = continuation(config, step.id, outcome).to;
      if (next === "end" || next === "stop") lines.push(`  - ${outcomeLabels[outcome]}: ${next === "end" ? ends : stops}`);
    }
  }
  return lines.join("\n");
}

/** The runbook's opening paragraphs: where the assignment's Briefs are and what "pull" in a Brief means at each revision. */
function opening(config: WorkflowConfigurationV2, revision: Revision): string {
  if (revision === 1) {
    return `Use this runbook for one assignment. Start with bundle.json, BRIEF.md and
REFERENCES.md. In the Brief, resolve “pull” references to local Rules and Kits;
do not substitute a catalog item. Prepare a new bundle if the assignment,
target paths, workflow or standards change. The Brief is advisory and grants
no permissions.`;
  }
  const briefs = `Use this runbook for one assignment. Start with bundle.json. At the start of
every agent step, read that step's Brief, steps/<step-id>/BRIEF.md, and the
REFERENCES.md beside it; each agent step below names its Brief and the Role it
was composed for. Gates and checks have no Brief. The top-level BRIEF.md and
REFERENCES.md are background for the whole assignment.`;
  if (revision === 2) {
    return `${briefs} In a Brief, “pull”
means the staged REFERENCES.md and kits/ files: resolve it to those local
Rules and Kits and do not substitute a catalog item. Never run std workflow
pull again during a run. Prepare a new bundle if the assignment, target paths,
workflow or standards change. Briefs are advisory and grant no permissions.`;
  }
  const paragraphs = [briefs];
  if (revision >= 6) {
    paragraphs.push(`Before a step's work, read its Skills and its Agent Profile's Skills; write
the step's output in the format of its Templates and its Agent Profile's.`);
  } else if (revision >= 4) {
    paragraphs.push(`Before a step's work, read its Skills; write the step's output in the format
of its Templates.`);
  }
  paragraphs.push(`Pull more standards from the bundle as you work. std pull answers from the
standards this bundle pinned; it never contacts a server and changes nothing:

    std pull --bundle "$bundle" --role "$role" --path "$file"
    std pull --bundle "$bundle" --id "$id"
    std pull --bundle "$bundle" --role "$role" --task "$task"

Before editing a file, run the first command with the Role your step's Brief
was composed for and that file, and follow the Brief it prints. In a Brief,
resolve “pull {role, path}” with the first command, “pull {id}” with the
second and “pull {role, task}” with the third. Never run std workflow pull
during a run. Prepare a new bundle if the assignment, target paths, workflow
or standards change. Briefs are advisory and grant no permissions.`);
  if (!config.assignment.paths.length) {
    paragraphs.push(`This assignment lists no target paths. The plan step lists, in the plan body,
every file it intends to change. A patch may change any file in the
repository, never a file outside it or under .git. The review step checks the
patch against the plan's list.`);
  }
  return paragraphs.join("\n\n");
}

/**
 * The operator's runbook for one format 2 workflow; the same configuration and revision always render the same bytes.
 * Revision 2 sends each agent step to its own Brief; revision 3 also sends the agent to std pull for the standards of
 * each file and for every pull a Brief asks for; revision 4 also lists each agent step's staged Skills and Templates;
 * revision 5 also states, in a pull-request step, the branch to open it against and the branches it may not push to,
 * from the Project's Git workflow when the bundle pins one; revision 6 also lists, in an agent step, the Skills and
 * Templates its Agent Profile brings (profile, from profileItems). Revisions 1 to 5 are kept for bundles prepared before
 * them; revisions 1 to 4 ignore git and revisions 1 to 5 ignore profile.
 */
export function renderGraphRunbook(config: WorkflowConfigurationV2, revision: Revision = graphRunbookRevision, git?: BundleGit,
                                   profile: ProfileItems = {}): string {
  const { workflow } = config;
  const back = new Set(workflowEdges(config).back);
  const steps = new Map(config.steps.map((step) => [step.id, step]));
  const sections = workflowOrder(config).map((id, index) => stepSection(config, steps.get(id)!, index + 1, back, revision, git,
    profile[id]));
  return `# Muster workflow runbook — revision ${revision}

Workflow ${quote(config.name)}: ${quote(workflow.key)} version ${workflow.version},
digest ${quote(workflow.digest)}. workflow-config.json holds the reviewed steps
and edges this runbook was generated from, including each step's instructions.

${opening(config, revision)}

Keep the bundle unchanged. Store mutable run progress and evidence separately.
Use paths relative to their artifact or repository root. Do not include MCP
Tokens, environment contents, client credentials or full session transcripts.

## Local handoff CLI

    std workflow start --bundle "$bundle" --run "$run" --inventory "$inventory"
    std workflow validate --bundle "$bundle" --run "$run" --inventory "$inventory" --assets "$assets"
    std workflow validate --bundle "$bundle" --run "$run" --inventory "$inventory" --assets "$assets" --input "$submission"

Use an unchanged prepared bundle, a new run directory, the pinned
asset-inventory.json (or an identical copy), and a directory containing its
reviewed local assets. Start writes handoff.json under the run directory.
${revision === 1 ? `Without input, validate reports the ready steps; several steps can be ready at
once. Set submission to the run-relative JSON filename. Every submission copies` : `Without input, validate reports the ready steps and the Brief of each agent
step; several steps can be ready at once. Set submission to the run-relative
JSON filename. Every submission copies`}
format, runId, bundleSha256, runbookRevision and round from handoff.json, and
every submission but a pause names its step in "step". A ref is {path, sha256},
the digest of the file's raw bytes. Exit 1 means a rejection or pause. Do not
circumvent a gate by editing handoff.json. These are local integrity checks,
not signatures; Muster never runs submitted commands or starts sessions.

## How the run moves

The start step is ready until it is accepted. Any other step is ready when the
source of every edge into it is accepted and the edge's condition matches that
source's outcome, so a step that joins branches waits for all of them. Agent
steps end done; review steps and gates end approved or changes requested;
checks end passed, or failed if any required check failed or did not run. An
outcome follows the edges leaving its step that take it. If none does, the run
pauses at that step, except that done, approved or passed at a step with no
next step accepts it. Changes requested and failed never complete a run.

Following an edge back to an earlier step starts a new round. It reopens that
step and every step reachable from it, side branches included; their earlier
records stay in the run history. One traversal past the edge's round limit
pauses the run with "round limit reached; hand to a human" instead. The run is
complete when no step is ready, the run is not paused, and a step with no next
step is accepted as done, approved or passed.

To replace an accepted agent step's artifact, for example a new patch after
checks fail, submit that step again with a different artifact and round set to
the current round plus one. Its own checks must pass. Like a back edge, it
starts a new round and reopens that step and every step reachable from it.

To pause, submit kind "pause" with at (the step ID) and reason. If handoff
inputs are missing, stale or outside scope, pause, identify the invalid
artifact and leave the last accepted progress unchanged. A pause leaves the
paused step unaccepted, whether you submitted it or the run reached it (an
outcome with no edge, or the round limit). While the run is paused, validate
accepts only a corrected submission for the paused step, or a replacement that
reopens it; accepting either clears the pause.

## Sessions and assets

The operator selects the client and starts each agent session. An agent
submission's session is {id, provenance, provider, model?, effort?,
capabilities, assets}. provenance is "client" or "operator"; provider must be
the step's provider; model and effort are recorded as the operator's
attestation and are not enforced. assets maps each inventory slot the step uses
to its pinned entrypoint sha256. Supply reviewed assets from a separate local
directory and confirm each pin before use; do not install or fetch assets
automatically. Gates and checks need no session.

A step that is independent of another rejects any session used for that step,
in any round. A review step also rejects the sessions that produced the patch
it reviews or any patch that patch was built from, and any session that already
reviewed for that step; every review needs a fresh session. A patch step
rejects a patch a back edge sent back; submit a revised one. Do not supply an
implementer's transcript to a reviewer. The assignment Role does not change
between steps${revision === 1 ? "" : revision >= 6
  ? "; an Agent Profile chooses its step's Brief and brings the\nSkills and Templates it links" : "; an Agent Profile only chooses its step's Brief"}.

## Steps

${sections.join("\n\n")}
`;
}
