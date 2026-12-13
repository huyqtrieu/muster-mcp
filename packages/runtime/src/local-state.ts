import { randomUUID } from "node:crypto";
import { constants, lstatSync, unlinkSync, type Stats } from "node:fs";
import { copyFile, lstat, mkdir, open, readdir, readFile, rename, unlink, type FileHandle } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { snapshotSchema, type Snapshot } from "../../core/src/index.ts";
import { errorCode } from "./fs.ts";

export function stdHome(): string {
  const home = process.env.STD_HOME ?? join(homedir(), ".std");
  if (!isAbsolute(home)) throw new Error("STD_HOME must be an absolute path.");
  return home;
}

async function readJsonFile(path: string): Promise<{ value: unknown; bytes: Buffer } | undefined> {
  let bytes: Buffer;
  try {
    bytes = await readFile(path);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return undefined;
    throw error;
  }
  try {
    return { value: JSON.parse(bytes.toString("utf8")), bytes };
  } catch {
    throw new Error(`${path}: invalid JSON.`);
  }
}

async function readJson(path: string): Promise<unknown> {
  return (await readJsonFile(path))?.value;
}

interface State extends Record<string, unknown> {
  mode?: "cloud" | "local";
  local_version?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readState(home: string): Promise<State> {
  const state = await readJson(join(home, "state.json"));
  if (state === undefined) return {};
  if (!isRecord(state) || (state.mode !== undefined && state.mode !== "local" && state.mode !== "cloud") ||
      (state.local_version !== undefined &&
        !(typeof state.local_version === "number" && Number.isSafeInteger(state.local_version) && state.local_version >= 0))) {
    throw new Error("state.json: invalid mode or local version.");
  }
  return state as State;
}

interface Current {
  version: number;
  local?: true;
}

async function readCurrent(home: string): Promise<Current | undefined> {
  const current = await readJson(join(home, "current"));
  if (current === undefined) return undefined;
  if (!isRecord(current) || typeof current.version !== "number" ||
      !Number.isSafeInteger(current.version) || current.version <= 0 ||
      (current.local !== undefined && current.local !== true)) {
    throw new Error("current: invalid snapshot pointer.");
  }
  return { version: current.version, local: current.local };
}

function localSnapshot(value: unknown, version: number): Snapshot | undefined {
  const parsed = snapshotSchema.safeParse(value);
  if (parsed.success && parsed.data.version === version && parsed.data.org === "local") return parsed.data;
}

export async function readLocalSnapshot(home: string): Promise<Snapshot> {
  return (await readLocalSnapshotFile(home)).snapshot;
}

export async function readLocalSnapshotFile(home: string): Promise<{ snapshot: Snapshot; bytes: Buffer }> {
  const state = await readState(home);
  if (state.mode === "cloud") throw new Error("Cannot explain an unsigned local snapshot in cloud mode.");
  const current = await readCurrent(home);
  if (state.mode !== "local" || !current?.local) {
    throw new Error("No active local snapshot. Run `std build <standards-dir>` first.");
  }
  const path = join(home, "snapshots", `${current.version}.json`);
  const file = await readJsonFile(path);
  const snapshot = file && localSnapshot(file.value, current.version);
  if (!snapshot || !file) {
    throw new Error(`${path}: not a supported local snapshot. Run \`std build <standards-dir>\` again.`);
  }
  return { snapshot, bytes: file.bytes };
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    throw error;
  }
}

export async function nextLocalVersion(home: string, state: State): Promise<number> {
  const current = state.mode === "cloud" ? undefined : await readCurrent(home);
  if (state.mode === "cloud" || (!state.mode && current && !current.local)) {
    throw new Error("Cannot build a local snapshot in cloud mode. Run `std build --reset-local` to switch modes.");
  }
  let last = Math.max(state.local_version ?? 0, current?.local ? current.version : 0);
  while (last < Number.MAX_SAFE_INTEGER) {
    const version = ++last;
    const base = join(home, "snapshots", String(version));
    if (!(await exists(`${base}.json`) || await exists(`${base}.manifest`) || await exists(`${base}.sig`))) return version;
  }
  throw new Error("The local snapshot version counter is exhausted.");
}

function unlinkIfSameFile(path: string, original: Stats, checkContents = false): boolean {
  try {
    const current = lstatSync(path);
    if (current.dev !== original.dev || current.ino !== original.ino ||
        (checkContents && (current.mtimeMs !== original.mtimeMs || current.size !== original.size))) return false;
    unlinkSync(path);
    return true;
  } catch (error) {
    if (errorCode(error) === "ENOENT") return true;
    throw error;
  }
}

function ownerIsDead(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return errorCode(error) === "ESRCH";
  }
}

async function recoverStaleLock(path: string): Promise<boolean> {
  let entry: FileHandle | undefined;
  try {
    entry = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = await entry.stat();
    if (!stat.isFile() || stat.size > 4096) return false;
    let record: unknown;
    try {
      record = JSON.parse(await entry.readFile("utf8"));
    } catch (error) {
      if (error instanceof SyntaxError) return false;
      throw error;
    }
    if (!isRecord(record)) return false;
    const { pid, at } = record;
    const now = Date.now();
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid < 1 || pid > 0x7fffffff ||
        typeof at !== "number" || !Number.isSafeInteger(at) || at < 0 || at > now) return false;
    if (now - at <= 120_000 && !ownerIsDead(pid)) return false;
    return unlinkIfSameFile(path, stat, true);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT") return true;
    if (code === "ELOOP" || code === "EACCES") return false;
    throw error;
  } finally {
    await entry?.close();
  }
}

export async function withStateLock<T>(home: string, action: () => Promise<T>): Promise<T> {
  await mkdir(home, { recursive: true, mode: 0o700 });
  const path = join(home, "sync.lock");
  const busy = () => new Error("Local snapshot activation is busy (sync.lock). Retry after the other operation finishes.");
  let lock: FileHandle;
  try {
    lock = await open(path, "wx", 0o600);
  } catch (error) {
    if (errorCode(error) !== "EEXIST") throw error;
    if (!await recoverStaleLock(path)) throw busy();
    lock = await open(path, "wx", 0o600).catch((error: unknown) => {
      throw errorCode(error) === "EEXIST" ? busy() : error;
    });
  }
  try {
    const owner = await lock.stat();
    try {
      await lock.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }));
      return await action();
    } finally {
      try {
        unlinkIfSameFile(path, owner);
      } catch {
        console.error(`warning: could not release activation lock ${path}`);
      }
    }
  } finally {
    await lock.close();
  }
}

async function writeJson(path: string, value: unknown): Promise<void> {
  const temp = `${path}.${randomUUID()}.new`;
  const handle = await open(temp, "wx", 0o600);
  try {
    try {
      await handle.writeFile(JSON.stringify(value));
    } finally {
      await handle.close();
    }
    await rename(temp, path);
  } catch (error) {
    await unlink(temp);
    throw error;
  }
}

async function pruneLocalSnapshots(dir: string, active: number): Promise<void> {
  if (!(await lstat(dir)).isDirectory()) return;
  const versions = (await readdir(dir, { withFileTypes: true })).flatMap((entry) => {
    const version = Number(/^([1-9]\d*)\.json$/u.exec(entry.name)?.[1]);
    return entry.isFile() && Number.isSafeInteger(version) && version !== active ? [version] : [];
  }).sort((a, b) => b - a);
  let retained = 1; // Always keep the active snapshot, even if the cache has higher versions.
  for (const version of versions) {
    const base = join(dir, String(version));
    if (await exists(`${base}.manifest`) || await exists(`${base}.sig`)) continue;
    const path = `${base}.json`;
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size > 1_000_000) continue;
    const snapshot = localSnapshot(await readJson(path).catch(() => undefined), version);
    if (snapshot && snapshot.changes.length === 0 && ++retained > 5) unlinkIfSameFile(path, stat, true);
  }
}

export async function activateLocal(home: string, state: State, snapshot: Snapshot): Promise<void> {
  const dir = join(home, "snapshots");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const snapshotPath = join(dir, `${snapshot.version}.json`);
  const statePath = join(home, "state.json");
  const backup = `${statePath}.${randomUUID()}.bak`;
  let backedUp = false;
  try {
    await copyFile(statePath, backup, constants.COPYFILE_EXCL);
    backedUp = true;
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
  let snapshotWritten = false;
  let stateWritten = false;
  try {
    await writeJson(snapshotPath, snapshot);
    snapshotWritten = true;
    await writeJson(statePath, { ...state, mode: "local", local_version: snapshot.version });
    stateWritten = true;
    // The pointer rename is the commit point. Restore state if it cannot be moved.
    await writeJson(join(home, "current"), { version: snapshot.version, local: true });
  } catch (error) {
    try {
      if (stateWritten) {
        if (backedUp) {
          backedUp = false; // Preserve the backup if restoring it also fails.
          await rename(backup, statePath);
        } else {
          await unlink(statePath);
        }
      }
    } finally {
      if (snapshotWritten) await unlink(snapshotPath);
    }
    throw error;
  } finally {
    if (backedUp) {
      await unlink(backup).catch(() => console.error(`warning: could not remove activation backup ${backup}`));
    }
  }
  await pruneLocalSnapshots(dir, snapshot.version).catch((error: unknown) => {
    console.error(`warning: could not prune local snapshots: ${error instanceof Error ? error.message : String(error)}`);
  });
}

export async function resetLocal(): Promise<void> {
  const home = stdHome();
  await readState(home);
  await withStateLock(home, async () => {
    const state = await readState(home);
    await writeJson(join(home, "state.json"), { ...state, mode: "local" });
  });
}
