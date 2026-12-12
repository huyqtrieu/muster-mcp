# M1-01 synthetic fixture results

**Fixture evidence only.** This is not dogfood evidence and does not count toward KG1. No real home, settings, hook wiring, transcripts, or commands were used.

## Repeat the check

From the repository root, using Node v24:

```sh
node tools/measure/baseline.mjs --home fixtures/measure/home --repo fixtures/measure/repo --json
node --test tools/measure/*.test.mjs

(
  set -eu
  scratch="fixtures/measure/replay-$$"
  mkdir "$scratch"
  trap 'rm -r "$scratch"' EXIT
  for event in pretool-agent pretool-bash instructions-loaded pretool-write pretool-notebookedit posttool-edit; do
    node tools/measure/log-hook.mjs --log "$scratch/events.jsonl" < "fixtures/measure/$event.json"
  done
  cat "$scratch/events.jsonl"
)
```

The baseline accepts only explicit directories beneath this fixture directory. It counts `home/.claude/CLAUDE.md`, `repo/{CLAUDE.md,CLAUDE.local.md}`, `repo/.claude/CLAUDE.md`, and the direct `.md` entries in each `.claude/{rules,agents}` directory. Estimates are Unicode code points divided by four, including line endings in instruction and unconditional rule files. It recognizes a top-level `paths` key in `---`-delimited block frontmatter and reads simple single-line plain or quoted `description` values. It is not a general YAML parser and does not resolve imports, nested instruction trees, or ancestor directories.

The collector accepts one synthetic JSON object per invocation, appending one record to a fresh or previously generated fixture log. `event` preserves the hook name and therefore the phase. For `Bash`, it takes only the target of a single trailing `>` or `>>` in a simple, single-line fixture command. Other command shapes are rejected; the collector never executes the command or stores its text. `Edit` and `Write` use `file_path`; `NotebookEdit` uses `notebook_path`. These values are relative identifiers, never opened as files. `InstructionsLoaded` records the rule path, reason, and trigger path when supplied. A supplied `agent_id` is recorded; the `Agent` pre-event keeps the subagent type and prompt length in code points. A supported post-event records the UTF-8 byte length of `tool_response` if present (compact JSON for a non-string response).

Filesystem paths stay beneath `fixtures/measure/` and cannot traverse symlinks. Files must be regular and single-link. Run against a static fixture tree. Neither CLI falls back to environment-derived defaults. Invalid events are rejected before opening the log.

## Observed

The instruction files contained 400 characters total, the two unconditional rule files 600 each, and the three descriptions 240 each. The path-scoped rule did not contribute.

```json
{"claude_md":100,"unconditional_rules":300,"agent_descriptions":180,"agents":3,"total":580}
```

The six-input replay produced exactly these six lines; no fixture content canaries appeared in the log:

```jsonl
{"event":"PreToolUse","agent_id":"synthetic-agent-01","tool_name":"Agent","subagent_type":"fixture-reviewer","prompt_chars":25}
{"event":"PreToolUse","tool_name":"Bash","target":"src/demo.ts"}
{"event":"InstructionsLoaded","agent_id":"synthetic-agent-01","file_path":".claude/rules/synthetic-typescript.md","load_reason":"path_glob_match","trigger_file_path":"src/demo.ts"}
{"event":"PreToolUse","tool_name":"Write","target":"src/demo.ts"}
{"event":"PreToolUse","tool_name":"NotebookEdit","target":"notebooks/demo.ipynb"}
{"event":"PostToolUse","agent_id":"synthetic-agent-01","tool_name":"Edit","target":"src/demo.ts","output_bytes":42}
```

On Node v24.12.0, the public CLI suite passed 20/20 tests (8 baseline, 12 collector). Examples observed on RED: the rule count was `undefined` instead of `300`; a valid Agent input created no log; and Bash failed to derive a redirect target without an extra field, while accepting an invented target for a command that only printed quoted text. The suite verifies fixture-only path rejection, rejection without log changes, append behavior, output sizes, and omission of prompt, command, response and source content. Replay and test scratch directories are removed after use.

## M1-01 file inventory

- `tools/measure/baseline.mjs`
- `tools/measure/baseline.test.mjs`
- `tools/measure/fixture-paths.mjs`
- `tools/measure/log-hook.mjs`
- `tools/measure/log-hook.test.mjs`
- `fixtures/measure/RESULTS.md`
- `fixtures/measure/home/.claude/CLAUDE.md`
- `fixtures/measure/home/.claude/agents/fixture-reviewer.md`
- `fixtures/measure/home/.claude/rules/synthetic-home.md`
- `fixtures/measure/repo/CLAUDE.md`
- `fixtures/measure/repo/CLAUDE.local.md`
- `fixtures/measure/repo/.claude/CLAUDE.md`
- `fixtures/measure/repo/.claude/agents/fixture-reporter.md`
- `fixtures/measure/repo/.claude/agents/fixture-verifier.md`
- `fixtures/measure/repo/.claude/rules/synthetic-project.md`
- `fixtures/measure/repo/.claude/rules/synthetic-typescript.md`
- `fixtures/measure/instructions-loaded.json`
- `fixtures/measure/posttool-edit.json`
- `fixtures/measure/pretool-agent.json`
- `fixtures/measure/pretool-bash.json`
- `fixtures/measure/pretool-notebookedit.json`
- `fixtures/measure/pretool-write.json`
