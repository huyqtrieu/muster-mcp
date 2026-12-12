import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

function baseline(...args) {
  const result = spawnSync(process.execPath, ['tools/measure/baseline.mjs', ...args], {
    cwd: new URL('../../', import.meta.url),
    encoding: 'utf8',
    env: {},
  });
  assert.ifError(result.error);
  return result;
}

test('baseline requires explicit fixture home and repo arguments', () => {
  const run = baseline('--json');
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Usage:.*--home.*--repo/);
  assert.equal(run.stdout, '');
});

test('baseline refuses fixture lookalike paths outside its boundary', () => {
  const run = baseline(
    '--home', 'fixtures/measure/../measure-outside/pretend-home',
    '--repo', 'fixtures/measure/repo',
    '--json',
  );
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /inside fixtures\/measure/);
  assert.equal(run.stdout, '');
});

test('baseline refuses to follow a symlink to a synthetic home', (t) => {
  const scratch = `fixtures/measure/test-baseline-${randomUUID()}`;
  mkdirSync(scratch);
  t.after(() => rmSync(scratch, { recursive: true }));
  const home = join(scratch, 'linked-home');
  symlinkSync('../home', home);

  const run = baseline('--home', home, '--repo', 'fixtures/measure/repo', '--json');
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /symlink/i);
  assert.equal(run.stdout, '');
});

test('baseline estimates 100 tokens for the synthetic home and project instruction files', () => {
  const run = baseline('--home', 'fixtures/measure/home', '--repo', 'fixtures/measure/repo', '--json');
  assert.equal(run.status, 0, run.stderr);
  assert.notEqual(run.stdout, '', 'expected JSON counts on stdout');
  assert.equal(JSON.parse(run.stdout).claude_md, 100);
});

test('baseline estimates 300 tokens for rules without native path scope', () => {
  const run = baseline('--home', 'fixtures/measure/home', '--repo', 'fixtures/measure/repo', '--json');
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).unconditional_rules, 300);
});

test('baseline estimates 180 tokens for descriptions of three agents, omitting their bodies', () => {
  const run = baseline('--home', 'fixtures/measure/home', '--repo', 'fixtures/measure/repo', '--json');
  assert.equal(run.status, 0, run.stderr);
  const { agent_descriptions, agents } = JSON.parse(run.stdout);
  assert.deepEqual({ agent_descriptions, agents }, { agent_descriptions: 180, agents: 3 });
});

test('baseline prints only the five requested counts, totaling 580 tokens', () => {
  const run = baseline('--home', 'fixtures/measure/home', '--repo', 'fixtures/measure/repo', '--json');
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), {
    claude_md: 100,
    unconditional_rules: 300,
    agent_descriptions: 180,
    agents: 3,
    total: 580,
  });
});

test('baseline distinguishes an indented paths key from text in a nested scalar', (t) => {
  const repo = `fixtures/measure/test-baseline-${randomUUID()}`;
  const rules = join(repo, '.claude', 'rules');
  mkdirSync(rules, { recursive: true });
  t.after(() => rmSync(repo, { recursive: true }));
  writeFileSync(join(rules, 'conditional.md'), '---\n  paths: [src/*.ts]\n---\n');
  writeFileSync(join(rules, 'unconditional.md'), '---\nnote: |\n  paths: x\n---\nHi!\n');

  const run = baseline('--home', 'fixtures/measure/home', '--repo', repo, '--json');
  assert.equal(run.status, 0, run.stderr);
  // The fixture home contributes 150; the 31-character unconditional project rule adds 7.75.
  assert.equal(JSON.parse(run.stdout).unconditional_rules, 157.75);
});
