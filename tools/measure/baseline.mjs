import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { fixturePath, fixtureStat, fixtureText } from './fixture-paths.mjs';

function inputs() {
  const usage = 'Usage: node tools/measure/baseline.mjs --home <fixture-dir> --repo <fixture-dir> [--json]';
  try {
    const { values } = parseArgs({
      options: { home: { type: 'string' }, repo: { type: 'string' }, json: { type: 'boolean' } },
    });
    if (values.home && values.repo) return values;
  } catch {
    // Keep errors to usage rather than echoing arguments.
  }
  throw new Error(usage);
}

function estimate(text) {
  return [...text].length / 4;
}

function frontmatter(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines[0].trimEnd() !== '---') return '';
  const end = lines.findIndex((line, i) => i > 0 && line.trimEnd() === '---');
  if (end < 0) throw new Error('Unterminated fixture frontmatter');
  const fields = lines.slice(1, end);
  const first = fields.find((line) => line.trim() && !line.trimStart().startsWith('#'));
  const padding = /^ */.exec(first ?? '')[0];
  return fields.map((line) => line.startsWith(padding) ? line.slice(padding.length) : line).join('\n');
}

function agentDescription(text) {
  const value = /^description[ \t]*:[ \t]*(.*)$/m.exec(frontmatter(text))?.[1].trim();
  const scalar = value?.match(/^"([^"\\]+)"$|^'([^']+)'$|^([^"'|>#].*)$/);
  if (!scalar) throw new Error('Expected a single-line fixture agent description');
  return scalar[1] ?? scalar[2] ?? scalar[3];
}

function markdown(directory) {
  const stat = fixtureStat(directory);
  if (!stat) return [];
  if (!stat.isDirectory()) throw new Error('Expected a fixture Markdown directory');
  return readdirSync(directory).filter((name) => name.endsWith('.md')).map((name) => (
    fixtureText(join(directory, name))
  ));
}

try {
  const args = inputs();
  const home = fixturePath(args.home);
  const repo = fixturePath(args.repo);
  if (![home, repo].every((dir) => fixtureStat(dir)?.isDirectory())) {
    throw new Error('Expected fixture directories for --home and --repo');
  }
  const claude_md = [
    join(home, '.claude', 'CLAUDE.md'),
    join(repo, 'CLAUDE.md'),
    join(repo, 'CLAUDE.local.md'),
    join(repo, '.claude', 'CLAUDE.md'),
  ].reduce((sum, path) => sum + estimate(fixtureText(path)), 0);
  const roots = [home, repo].map((dir) => join(dir, '.claude'));
  const rules = roots.flatMap((dir) => markdown(join(dir, 'rules')));
  const unconditional_rules = rules.reduce((sum, rule) => (
    /^(?:paths|'paths'|"paths")[ \t]*:/m.test(frontmatter(rule)) ? sum : sum + estimate(rule)
  ), 0);
  const descriptions = roots.flatMap((dir) => markdown(join(dir, 'agents'))).map(agentDescription);
  const agent_descriptions = descriptions.reduce((sum, description) => sum + estimate(description), 0);
  const total = claude_md + unconditional_rules + agent_descriptions;
  console.log(JSON.stringify({ claude_md, unconditional_rules, agent_descriptions, agents: descriptions.length, total }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
