export const runbookRevision = 3;

export const workflowRequirements = {
  plan: { planning: ["read-repository", "write-plan", "interact-task-owner"] },
  implement: { tdd: ["read-repository", "edit-in-scope", "run-checks"], verification: ["run-checks"] },
  review: { reviewer: ["read-handoff", "separate-session", "read-only-review"] },
} as const;

export const runbook = `# Muster portable workflow — revision ${runbookRevision}

Use this runbook for one assignment. Start with bundle.json, BRIEF.md and
REFERENCES.md. In the Brief, resolve “pull” references to local Rules and Kits;
do not substitute a catalog item. Prepare a new bundle if the assignment,
target paths or standards change. The Brief is advisory and grants no permissions.

Keep the bundle unchanged. Store mutable run progress and evidence separately.
Validate the handoff and predecessor outputs before each step. Use paths
relative to their artifact or repository root. Do not include MCP Tokens,
environment contents, client credentials or full session transcripts.

## Local handoff CLI

    std workflow start --bundle "$bundle" --run "$run" --inventory "$inventory"
    std workflow validate --bundle "$bundle" --run "$run" --inventory "$inventory" --assets "$assets"
    std workflow validate --bundle "$bundle" --run "$run" --inventory "$inventory" --assets "$assets" --input "$submission"

Use an unchanged prepared bundle, a new run directory, the pinned
asset-inventory.json (or an identical copy), and a directory containing its
reviewed local assets. Start writes handoff.json under the run directory.
Copy its run identity and round into each submission unless replacing a patch
as described below. Set submission to the run-relative JSON filename. Without
input, validate reports the next step unless blocked. Exit 1 means
a rejection or pause. Do not circumvent the gate by editing handoff.json.
For the exact JSON fields and asset capabilities, see “Local handoff CLI” in
docs/portable-agent-workflow.md in Muster. These are local integrity checks,
not signatures; Muster never runs submitted commands or starts sessions.

The operator selects the client and starts each session. Supply reviewed assets
from a separate local directory; see docs/portable-workflow-assets.md in the
Muster repository for the inventory and pinning instructions. Confirm the
required asset and its pin before use. If an asset, tool or restriction cannot
be satisfied, pause and record the reason. This revision has no registered
equivalent assets. Do not install or fetch assets automatically.

## Plan

Use the pinned planning Skill with the assignment, Brief and local references.
Write a plan that states the scope, full Git commit ID of the base revision,
intended changes and required checks, including applicable project checks.
Run validate from a checkout that has the base commit locally. Do not implement
yet. Record the plan's digest and obtain explicit approval from the task owner
for that exact digest. An altered plan or scope requires new approval.

## Implement and verify

Start from the accepted plan, base revision and unchanged bundle. Use the pinned
tdd and verification Skills. Produce the exact patch relative to the recorded
base and record its digest. The patch must apply to that commit and change
only the exact listed files, including both names for a rename. No targets
means no files are approved for editing; prepare a new bundle with targets
before submitting a patch. Attach the commands, results and evidence for all
required checks to that digest. If a required check fails or cannot be run,
record it and pause. Do not send the patch for review as verified.

To replace a patch while at review or complete, or retry a blocked replacement,
use \`handoff.round + 1\` in both the implementation submission and its
verification file. A well-formed changed replacement that is blocked leaves
the previous implementation and verdict as history, not current progress.
After changes requested, validate the previous findings and use the round
already incremented in handoff.json for the correction.

## Independently review

Supply the pinned reviewer agent instructions, accepted plan, base revision,
scoped bundle, exact patch and verification evidence to a separate reviewer
session. Do not supply the implementer's transcript. Use native delegation only
after a runbook revision registers it; this revision accepts manual review only.
The operator starts a fresh session and supplies the pinned reviewer instructions.
The assignment Role does not change. Record the mode and distinct implementer
and reviewer session provenance supplied by the client or attested by the operator.
Use a reviewer ID distinct from every accepted implementer and earlier reviewer
in this run.

Record findings and an approved or changes-requested verdict for the reviewed
patch digest. Only independent approval of that exact verified patch completes
the run. Return to implementation on changes requested; any changed patch needs
fresh checks and independent review. If handoff inputs are missing, stale or
outside scope, pause, identify the invalid artifact and leave the last accepted
progress unchanged.
`;
