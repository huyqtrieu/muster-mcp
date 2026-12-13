import { execFile } from "node:child_process";
import { lstat, readFile, realpath } from "node:fs/promises";
import { devNull } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { errorCode } from "./fs.ts";

export function toPosix(path: string): string {
  return path.split(sep).join("/");
}

async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
}

async function canonicalFile(path: string): Promise<string> {
  const tail: string[] = [];
  // Do not collapse `..` before realpath; it can follow a symlink into a different checkout.
  let ancestor = isAbsolute(path) ? path : `${process.cwd()}${sep}${path}`;
  for (;;) {
    try {
      return join(await realpath(ancestor), ...tail);
    } catch (error) {
      if (errorCode(error) !== "ENOENT" || dirname(ancestor) === ancestor ||
          (await statIfPresent(ancestor))?.isSymbolicLink()) throw error;
    }
    const segment = basename(ancestor);
    if (segment === "..") throw new Error("Cannot resolve a parent segment past a missing directory.");
    if (segment !== ".") tail.unshift(segment);
    ancestor = dirname(ancestor);
  }
}

export async function findRepository(target: string, { directory = false } = {}) {
  const file = await canonicalFile(target);
  for (let root = directory ? file : dirname(file); ; root = dirname(root)) {
    const marker = join(root, ".git");
    const entry = await statIfPresent(marker);
    if (entry?.isDirectory() || entry?.isFile()) {
      return { root, path: toPosix(relative(root, file)), gitFile: entry.isFile() };
    }
    if (dirname(root) === root) return undefined;
  }
}

type Repository = NonNullable<Awaited<ReturnType<typeof findRepository>>>;
const exec = promisify(execFile);

export async function gitDirectories({ root, gitFile }: Repository) {
  let gitDir = join(root, ".git");
  let commonDir = gitDir;
  if (gitFile) {
    const pointer = /^gitdir: ([^\r\n]+)\r?\n?$/u.exec(await readFile(gitDir, "utf8"));
    if (!pointer) throw new Error("Invalid .git file: expected a gitdir pointer.");
    gitDir = resolve(root, pointer[1]!);
    const common = join(gitDir, "commondir");
    commonDir = await statIfPresent(common)
      ? resolve(gitDir, (await readFile(common, "utf8")).replace(/\r?\n$/u, "")) : gitDir;
  }
  return { gitDir, commonDir };
}

export async function readRemotes(repository: Repository): Promise<string[]> {
  const { gitDir, commonDir } = await gitDirectories(repository);
  const config = join(commonDir, "config");
  if (!(await statIfPresent(config))?.isFile()) return [];
  try {
    const { stdout } = await exec("git", ["config", "--file", config, "--no-includes", "--null",
      "--get-regexp", "^remote\\..*\\.url$"], {
      cwd: repository.root, encoding: "utf8",
      env: { PATH: process.env.PATH, GIT_DIR: gitDir, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull },
    });
    return stdout.split("\0").filter(Boolean).map((entry) => entry.slice(entry.indexOf("\n") + 1));
  } catch (error) {
    const failure = error as { code?: number | string; stderr?: string };
    if (failure.code === 1 && !failure.stderr) return []; // No matching keys.
    throw new Error(`Cannot read local Git remote metadata from ${config}.`);
  }
}
