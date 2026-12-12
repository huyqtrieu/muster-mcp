import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

function eventFixture(name) {
  return readFileSync(new URL(`../../fixtures/measure/${name}.json`, import.meta.url), 'utf8');
}

function collect(input, ...args) {
  const run = spawnSync(process.execPath, ['tools/measure/log-hook.mjs', ...args], {
    cwd: new URL('../../', import.meta.url),
    encoding: 'utf8',
    env: {},
    input,
  });
  assert.ifError(run.error);
  return run;
}

function scratchLog(t) {
  const scratch = `fixtures/measure/test-log-${randomUUID()}`;
  mkdirSync(scratch);
  t.after(() => rmSync(scratch, { recursive: true }));
  return join(scratch, 'events.jsonl');
}

function records(log) {
  const lines = readFileSync(log, 'utf8').split('\n');
  assert.equal(lines.pop(), '');
  return lines.map((line) => JSON.parse(line));
}

test('collector requires an explicit fixture log destination', () => {
  const run = collect(eventFixture('pretool-agent'));
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Usage:.*--log/);
  assert.equal(run.stdout, '');
});

test('collector refuses log paths that escape the fixture directory', () => {
  const run = collect(eventFixture('pretool-agent'), '--log', 'fixtures/measure/../measure-outside/events.jsonl');
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /inside fixtures\/measure/);
});

test('collector rejects malformed JSON without creating a log or printing the input', (t) => {
  const log = scratchLog(t);
  const run = collect('SYNTHETIC_JSON_CANARY', '--log', log);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Invalid JSON on stdin/);
  assert.doesNotMatch(run.stderr + run.stdout, /SYNTHETIC_JSON_CANARY/);
  assert.equal(existsSync(log), false);
});

test('collector rejects unsupported events without changing an existing log', (t) => {
  const log = scratchLog(t);
  const before = '{"event":"fixture-seed"}\n';
  writeFileSync(log, before);
  const run = collect('{"hook_event_name":"UserPromptSubmit","prompt":"SYNTHETIC_UNSUPPORTED"}', '--log', log);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Unsupported hook event/);
  assert.doesNotMatch(run.stderr + run.stdout, /SYNTHETIC_UNSUPPORTED/);
  assert.equal(readFileSync(log, 'utf8'), before);
});

test('collector refuses a symlinked output without changing its synthetic target', (t) => {
  const log = scratchLog(t);
  const target = join(dirname(log), 'canary.jsonl');
  const before = '{"event":"fixture-seed"}\n';
  writeFileSync(target, before);
  symlinkSync('canary.jsonl', log);
  const run = collect(eventFixture('pretool-agent'), '--log', log);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /symlink/i);
  assert.equal(readFileSync(target, 'utf8'), before);
});

test('collector records only Agent metadata, with a prompt character count', (t) => {
  const log = scratchLog(t);
  const run = collect(eventFixture('pretool-agent'), '--log', log);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout + run.stderr, '');
  assert.equal(existsSync(log), true, 'expected an Agent record at the explicit log path');
  const [line, tail] = readFileSync(log, 'utf8').split('\n');
  assert.equal(tail, '');
  assert.deepEqual(JSON.parse(line), {
    event: 'PreToolUse',
    tool_name: 'Agent',
    agent_id: 'synthetic-agent-01',
    subagent_type: 'fixture-reviewer',
    prompt_chars: 25,
  });
});

test('collector appends the Bash redirect target without retaining or running the command', (t) => {
  const log = scratchLog(t);
  const first = collect(eventFixture('pretool-agent'), '--log', log);
  assert.equal(first.status, 0, first.stderr);
  const before = readFileSync(log, 'utf8');
  const marker = join(dirname(log), 'bash-ran');
  const bash = JSON.parse(eventFixture('pretool-bash'));
  bash.tool_input.command = `printf '%s\\n' 'SYNTHETIC_BASH_CANARY' >> ${marker}`;

  const run = collect(JSON.stringify(bash), '--log', log);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout + run.stderr, '');
  assert.equal(existsSync(marker), false);
  const after = readFileSync(log, 'utf8');
  assert.ok(after.startsWith(before));
  const [line, tail] = after.slice(before.length).split('\n');
  assert.equal(tail, '');
  assert.deepEqual(JSON.parse(line), { event: 'PreToolUse', tool_name: 'Bash', target: marker });
});

test('collector does not infer a Bash write from quoted text or an extra target field', (t) => {
  const log = scratchLog(t);
  const bash = JSON.parse(eventFixture('pretool-bash'));
  bash.tool_input.command = "printf '%s\\n' 'SYNTHETIC_BASH_CANARY > src/demo.ts'";
  bash.tool_input.target = 'src/demo.ts';

  const run = collect(JSON.stringify(bash), '--log', log);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Bash.*write target/);
  assert.doesNotMatch(run.stderr + run.stdout, /SYNTHETIC_BASH_CANARY/);
  assert.equal(existsSync(log), false);
});

test('collector keeps only rule-load identifiers and reason from InstructionsLoaded', (t) => {
  const log = scratchLog(t);
  const run = collect(eventFixture('instructions-loaded'), '--log', log);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(records(log), [{
    event: 'InstructionsLoaded',
    agent_id: 'synthetic-agent-01',
    file_path: '.claude/rules/synthetic-typescript.md',
    load_reason: 'path_glob_match',
    trigger_file_path: 'src/demo.ts',
  }]);
});

test('collector uses only the file target from Edit and Write inputs', (t) => {
  const log = scratchLog(t);
  const write = eventFixture('pretool-write');
  const edit = JSON.parse(write);
  edit.tool_name = 'Edit';
  edit.tool_input = {
    file_path: 'src/demo.ts',
    old_string: 'SYNTHETIC_OLD_SOURCE',
    new_string: 'SYNTHETIC_NEW_SOURCE',
  };
  for (const input of [write, JSON.stringify(edit)]) {
    const run = collect(input, '--log', log);
    assert.equal(run.status, 0, run.stderr);
  }
  assert.deepEqual(records(log), [
    { event: 'PreToolUse', tool_name: 'Write', target: 'src/demo.ts' },
    { event: 'PreToolUse', tool_name: 'Edit', target: 'src/demo.ts' },
  ]);
});

test('collector keeps the NotebookEdit target without cell source', (t) => {
  const log = scratchLog(t);
  const run = collect(eventFixture('pretool-notebookedit'), '--log', log);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(records(log), [
    { event: 'PreToolUse', tool_name: 'NotebookEdit', target: 'notebooks/demo.ipynb' },
  ]);
});

test('collector keeps PostToolUse output sizes only when a response is provided', (t) => {
  const log = scratchLog(t);
  const bash = JSON.parse(eventFixture('pretool-bash'));
  bash.hook_event_name = 'PostToolUse';
  bash.tool_response = 'SYNTHETIC_POST 🧪';
  const write = JSON.parse(eventFixture('pretool-write'));
  write.hook_event_name = 'PostToolUse';
  for (const input of [eventFixture('posttool-edit'), JSON.stringify(bash), JSON.stringify(write)]) {
    const run = collect(input, '--log', log);
    assert.equal(run.status, 0, run.stderr);
  }
  assert.deepEqual(records(log), [
    { event: 'PostToolUse', tool_name: 'Edit', agent_id: 'synthetic-agent-01', target: 'src/demo.ts', output_bytes: 42 },
    { event: 'PostToolUse', tool_name: 'Bash', target: 'src/demo.ts', output_bytes: 19 },
    { event: 'PostToolUse', tool_name: 'Write', target: 'src/demo.ts' },
  ]);
});
