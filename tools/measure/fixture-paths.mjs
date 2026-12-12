import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const workspace = fileURLToPath(new URL('../../', import.meta.url));
const fixtureRoot = resolve(workspace, 'fixtures/measure');

export function fixturePath(input) {
  const path = resolve(input);
  const within = relative(fixtureRoot, path);
  if (!within || within === '..' || within.startsWith(`..${sep}`) || isAbsolute(within)) {
    throw new Error('Path must be inside fixtures/measure');
  }
  return path;
}

export function fixtureStat(input) {
  const path = fixturePath(input);
  let entry = workspace;
  for (const part of relative(workspace, path).split(sep)) {
    entry = join(entry, part);
    const stat = lstatSync(entry, { throwIfNoEntry: false });
    if (!stat) return undefined;
    if (stat.isSymbolicLink()) throw new Error('Symlinks are not allowed in fixture paths');
    if (entry === path) return stat;
    if (!stat.isDirectory()) throw new Error('Expected a fixture directory');
  }
}

function requirePlainFile(stat) {
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Expected a regular, single-link fixture file');
}

function withFixtureFile(path, flags, use) {
  const fd = openSync(path, flags | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    requirePlainFile(fstatSync(fd));
    return use(fd);
  } finally {
    closeSync(fd);
  }
}

export function fixtureText(path) {
  const stat = fixtureStat(path);
  if (!stat) return '';
  requirePlainFile(stat);
  return withFixtureFile(path, constants.O_RDONLY, (fd) => readFileSync(fd, 'utf8'));
}

export function appendFixtureLine(path, line) {
  const stat = fixtureStat(path);
  if (stat) requirePlainFile(stat);
  const flags = constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT;
  withFixtureFile(path, flags, (fd) => writeFileSync(fd, `${line}\n`, 'utf8'));
}
