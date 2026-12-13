# Reviewed assets for the portable workflow

This inventory maps the staged runbook's asset slots to existing local instructions. Review here means the local files were inspected for fit and dependencies, not that discovery, invocation, or enforcement was tested in any client. The [capability matrix](portable-agent-workflow.md#client-capability-matrix) records client evidence separately.

## Selected entrypoints

Source labels identify the inspected installations: **Superpowers** is [obra/superpowers](https://github.com/obra/superpowers), local plugin version `5.0.7` at commit `b7a8f76985f1e93e75dd2f2a3b424dc731bd9d37`. The hashes for its files below match the files in that local Git revision. **Matt Pocock Skills** is [mattpocock/skills](https://github.com/mattpocock/skills), plugin version `1.3.2` in local metadata; no commit was available in that installed copy. Pin the inspected bytes, not the plugin version or a moving branch. Paths in the table are relative to each source, not to a user's home.

| Runbook slot | Existing asset and source-relative entrypoint | SHA-256 of reviewed bytes | Required capabilities and explicit invocation |
| --- | --- | --- | --- |
| `planning` | Superpowers `skills/writing-plans/SKILL.md` | `90056bad3d5f196fa7c9fec0ffe592e6d9c86bc983e406642a51d1a4198b7024` | Read the task and repository, write the plan artifact, and interact with the task owner. Supply the Skill for plan authoring and plan self-check; the runbook's approval and handoff replace its suggested plan location, execution handoff, commits, and subagent dispatch. Plan self-check is not independent patch review. |
| `tdd` | Matt Pocock Skills `skills/engineering/tdd/SKILL.md` | `5505d25bbaa8fc14a79e4d20163936958992a2995b7f1dd1d6197edc9ed722e0` | Read the plan and repo, confirm public test seams with the task owner, edit in scope, and run the applicable tests. Give the implementing session the pinned Skill and its referenced guidance. Use the test loop for behavior changes; don't manufacture a failing test for docs-only work. |
| `verification` | Superpowers `skills/verification-before-completion/SKILL.md` | `ea52d15aabaf72bc6b558efe2c126f161b53961090ddcd712000273bfe8c7b6c` | Run the plan's required checks against the exact patch and retain commands, results, and safe evidence. Supply this Skill to the implementing session before it reports success; a previous run or an agent's assertion isn't current evidence. |
| `reviewer` | Superpowers `agents/code-reviewer.md` | `b17be291994b798cf34b74c5d0afcb9da92dd466453557933161cc4e7332029d` | Read the plan, scoped standards, base and patch diff, and verification evidence; return actionable findings. Supply the definition in a fresh user-started session and use the runbook's verdict and provenance contract. The definition has `model: inherit`, not a portable tool or permission policy. Keep review read-only; propose fixes rather than editing the patch. |

The intended invocation for all four rows is **explicit/manual**; this is a delivery design, not a client support claim. A future native wrapper may bind a pinned asset to a verified discovery or delegation mechanism, not rewrite its instructions or relax the runbook gates.

The `tdd` Skill refers to additional local files. Retain their source-relative layout and verify their hashes before supplying them; do not assume that checking `SKILL.md` covers its dependencies:

| Matt Pocock Skills companion path | SHA-256 |
| --- | --- |
| `skills/engineering/tdd/tests.md` | `859f9e592c188fda4fc7277dd180e4ce9c7a2e13f6efe1f6f29eccc9d28c106a` |
| `skills/engineering/tdd/mocking.md` | `3ceb807fdf4a47d6a93d4d9a891e5ba6d362a6247bd08adc451feebfc17361ef` |
| `skills/engineering/codebase-design/SKILL.md` (reference when a seam is in question) | `2c20617f87ec8af6a434859f381b2f061a69b530444e74eb39e78bb016a6d1e2` |

## Supply and register local assets

1. Use already available, operator-approved files. Choose an agreed local asset directory (or a separately supplied bundle-local asset directory) with regular files under that root. Keep the referenced files alongside the entrypoints as appropriate. Do not fetch or install anything during a run, vendor third-party instructions into Git, depend on named plugins in a personal config, or use absolute home paths or symlink escapes as asset references.
2. `workflow prepare` pins the checked-in [reviewed inventory JSON](portable-workflow-assets.json) by default and stages it as `asset-inventory.json`. Pass that file or a byte-identical copy as `--inventory` to `start` and `validate`, and arrange the available files under `--assets` with the inventory's `superpowers/` and `mattpocock/` prefixes. If staging the same reviewed files at different relative locations, review the path changes and retain the published pins, then use `workflow prepare --inventory <file>` and start a new run from that bundle. The inventory is the operator's trust input, not a submission from an agent. Hashing a replacement does not make it reviewed. No fallback assets or native invocation modes are registered for this runbook.
3. Give each fresh session the actual pinned instructions for its step, only where authorized. A path, name, or digest alone does not deliver the procedure. Keep asset content and local paths out of shared evidence; record only the approved source, relative identifiers, and digests needed to reproduce the fixture.

See [Local handoff CLI](portable-agent-workflow.md#local-handoff-cli) for the registration, invocation and capability attestation fields. The CLI rechecks every file listed for the current step, including all three `tdd` companions in the published inventory.

## Other candidates considered

These files are not registered equivalents. The Superpowers candidates are from the same locally inspected revision as above. The Matt Pocock `code-review` candidate's inspected SHA-256 is `034f9ad06a221478f76139f907727782a4f30514142838136761c7b5446bb06d`.

| Candidate (source and entrypoint) | Fit and limitations |
| --- | --- |
| Superpowers `skills/brainstorming/SKILL.md` | Useful for design exploration before the assignment is understood; its separate design approval and optional browser flow aren't needed for a scoped plan. |
| Superpowers `skills/test-driven-development/SKILL.md` | Existing alternative for test-first code changes. It includes its own refactor cycle; the selected `tdd` Skill explicitly centers confirmed public test seams. Do not switch based on name or automatic discovery. |
| Superpowers `skills/subagent-driven-development/SKILL.md` | Useful precedent for isolated review context. Its per-task dispatch, prompt templates, and in-session orchestration are not required and aren't the manual, user-started workflow. |
| Matt Pocock Skills `skills/engineering/code-review/SKILL.md` | Useful spec and standards review criteria, but it is a coordinating Skill that expects two subagents, not a reviewer agent definition for one fresh session. |

There is no identified procedure gap requiring a new Skill. The staged runbook coordinates approval and artifact handoff; it does not copy the selected procedures.
