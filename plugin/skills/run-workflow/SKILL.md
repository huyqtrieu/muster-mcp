---
name: run-workflow
description: Run a ticket through one of the team's approved Muster workflows. Use when the user asks to "do this ticket with the <name> workflow", "run the <name> workflow", or to pull and follow a Muster workflow with its approved standards.
---

# Run a Muster workflow

Pull an approved workflow and the approved standards from the Muster server, then work through its steps one at a time. Each agent step has its own Brief, and may have Skills (how to do the work) and Templates (the format of what it writes). Briefs, Skills and Templates are advisory; they grant no permissions.

Use `std` from the plugin. If it is not on the PATH, run `node "${CLAUDE_PLUGIN_ROOT}/dist/std.mjs"` in its place.

## Before you start

- The MCP Token comes from the `MUSTER_MCP_TOKEN` environment variable. Never write it to a file, a command line argument, a log or a submission. If it is not set, stop and ask the user to set it from **Connect MCP** in the console.
- Pull works only against the Nest server, which serves MCP. The Worker preview has no MCP.
- Run from the root of the enrolled Git repository the ticket changes. Pull the workflow from there too: when you pass no paths, each step Brief's stacks are detected from the current directory, so running it from a subdirectory can give a different Brief.

## Steps

1. **Name the workflow.** If the user did not name one, ask which. When the Muster MCP server is connected, offer the choices from its `list_workflows` tool. You need the workflow key and the server origin (for example `https://muster.example.com`); ask if either is missing.
2. **Write the ticket.** Save the ticket text, as the user gave it, to a file outside the repository, such as `$TMPDIR/ticket.md`.
3. **Target paths are optional.** Pass paths to pull only if the user named them; patch steps may then change only those. With no paths, a patch step may change any file in the repository, never outside it or under `.git`, and a plan lists every file it will change. Do not invent a path list to be safe.
4. **Pull.** Choose a new bundle directory whose parent exists:

   ```sh
   std workflow pull <workflow-key> --server <origin> --dest <bundle> --task-file <ticket-file>
   ```

   Append the user's paths only if they named some. Add `--role <role>` only if the workflow names no default Role. Pull writes a bundle with a `RUNBOOK.md`, one Brief per agent step, each step's Skills and Templates, and the pinned standards. Never run it again during the run; pull a new bundle if the ticket, paths, workflow or standards change.
5. **Start the run.** Use a new run directory outside the bundle and the bundle's pinned `asset-inventory.json`. The inventory file and the assets directory must sit outside the run directory:

   ```sh
   std workflow start --bundle <bundle> --run <run> --inventory <bundle>/asset-inventory.json
   ```

   It prints `Next step: <id> (brief: steps/<id>/BRIEF.md)`, or `Next steps: …` when several are ready; work them in any order. When the workflow has a step that opens a pull request, start records the branch the checkout is on as the run's base branch, which the pull request may not push to, so start from the branch the pull request should target.
6. **Work each ready step.** Repeat until validation prints `Next step: complete`:
   1. Read `RUNBOOK.md` for the step: what to do, what to submit and where it goes next.
   2. Read the step's Brief, `steps/<id>/BRIEF.md`, and the `REFERENCES.md` beside it.
   3. Read the step's Skills, `steps/<id>/skills/<skill>/SKILL.md`, before you work, and follow them for the step's work. Write the step's output in the format of its Templates, `steps/<id>/templates/<template>.md`. The step's section of `RUNBOOK.md` lists them, including the ones its Agent Profile brings (`Agent Profile Skills:` and `Agent Profile Templates:`); many steps have none.
   4. Pull standards from the bundle as you work. Give `--path` relative to the repository root, wherever in the repository you run `std pull`, and give the step's Role, the one named in the step's Brief or the `RUNBOOK.md`:

      ```sh
      std pull --bundle <bundle> --role <step-role> --path <file>
      std pull --bundle <bundle> --id <rule:id, kit:id, skill:id or template:id>
      std pull --bundle <bundle> --role <step-role> --task <text>
      ```

      Run the first before you edit each file, and the second for every Rule or Kit the Brief lists, or to read a Skill or Template again. Use the third only for a different task. These read only the standards the bundle pinned; they never contact the server and need no token. Do not fetch a catalog item through MCP instead, because the approved catalog may have moved on.
   5. Do the step's work, within the target paths if there are any. A plan lists every file it will change.
   6. Write the submission as a JSON file in the run directory.
   7. Validate it:

      ```sh
      std workflow validate --bundle <bundle> --run <run> --inventory <bundle>/asset-inventory.json --assets <assets> --input <run-relative-submission>
      ```

      `<run-relative-submission>` is the submission's path relative to the run directory, such as `plan.json` for `<run>/plan.json`. `<assets>` is the directory holding the reviewed local assets, outside the run directory; ask the user for it if you do not have it.
7. **Report.** Tell the user the outcome and where the bundle and run directories are.

## A step that opens a pull request

`RUNBOOK.md` names it an "agent step that opens a pull request". It is the one step that changes the remote: it pushes one new branch and opens one pull request. It never pushes to the base branch, never force-pushes and never merges.

- Follow the step's Skill for how to commit, push and open the pull request, and write the description in the format of its Template.
- Before pushing, check that the commit holds exactly the reviewed change: record `git write-tree` right after `git apply --index`, commit with `--no-verify` (a commit hook must not change the reviewed tree), then require `git rev-parse HEAD^{tree}` to print the recorded tree and `git rev-parse HEAD^@` to print exactly the approved base. If either differs, stop and ask the user; do not push.
- Open the pull request against the right base. When the Project declares a Git workflow, the step's section in `RUNBOOK.md` has a `Git workflow:` line: pass its base branch as `--base`, and never push to or name your branch after one of its protected branches (`*` matches within one path segment, a `**` segment matches whole segments, case is ignored). Without that line, use `baseBranch` in `handoff.json`; if it is null, ask the user. `--base` is guidance: Muster cannot see the pull request's target.
- The branch checks catch mistakes and drift; they do not replace branch protection, which the team should configure on the Git host for the protected branches. When the Project declares a Git workflow, start the run from a checkout the Project enrolls by remote or root.
- It uses your own Git and forge credentials (for example `gh`), never the MCP Token. If Git or forge credentials are missing, stop and ask the user to set them up. Do not make up a URL or submit a pull request you did not open; the run waits at the step.
- Submit kind `pull-request` with `step`, `session`, `baseRevision` (the plan's approved base), `patchSha256` (the accepted patch), `branch` (the new branch: a short name that is not `main`, `master` or the branch the run started from, `baseBranch` in `handoff.json`, and, when the Project declares a Git workflow, not its base branch and matching none of its protected branches), `headRevision` (the full ID of the one commit, on the approved base, that holds exactly the accepted patch; keep it in the local repository), `url` (the pull request's https URL, without a user name, password, query or fragment) and `description` (a ref to the description file, not empty). Validation checks the commit offline; that the pull request exists is your attestation.

## When to stop

Stop and report to the user, without working around it, when:

- validation exits 1, or a step pauses;
- a gate needs a human approval, or a review needs a separate session you cannot provide;
- an asset, permission or check the runbook requires is unavailable;
- a pull request step has no Git or forge credentials, or the push is refused.

Do not edit `handoff.json`, the bundle or an earlier submission to get past a rejection. Do not approve a gate on the user's behalf.
