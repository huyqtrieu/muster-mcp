import { lstat, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { StandardsFile } from "../../core/src/index.ts";
import { isRelativePath } from "../../core/src/path.ts";
import { errorCode } from "./fs.ts";

function validatePaths(files: readonly StandardsFile[]): void {
  const entries = new Map<string, { path: string; file: boolean }>();
  for (const { path } of files) {
    if (!isRelativePath(path) || /[\uD800-\uDFFF]/u.test(path)) {
      throw new Error(`Unsafe export path: ${JSON.stringify(path)}.`);
    }
    for (let end = path.indexOf("/"); ; end = path.indexOf("/", end + 1)) {
      const file = end === -1;
      const part = file ? path : path.slice(0, end);
      // Check files and directories for aliases on case-insensitive, Unicode-normalizing filesystems.
      const key = part.normalize("NFC").toUpperCase().normalize("NFC");
      const existing = entries.get(key);
      if (existing && (existing.path !== part || file || existing.file)) {
        throw new Error(`Conflicting export paths: ${JSON.stringify(existing.path)} and ${JSON.stringify(part)}.`);
      }
      entries.set(key, { path: part, file });
      if (file) break;
    }
  }
}

async function createDestination(destination: string): Promise<string> {
  if (!destination.trim() || destination.split(/[\\/]/u).includes("..")) {
    throw new Error("Export destination must be explicit and must not contain parent (..) segments.");
  }
  const root = resolve(destination);
  const parents: string[] = [];
  for (let parent = dirname(root); dirname(parent) !== parent; parent = dirname(parent)) parents.unshift(parent);
  for (const parent of parents) {
    const stat = await lstat(parent).catch((error: unknown) => {
      if (errorCode(error) !== "ENOENT") throw error;
    });
    if (!stat?.isDirectory()) throw new Error(`Export parent must be an existing directory, not a symlink: ${parent}`);
  }

  // A private, fresh tree avoids merging into a checkout or using pre-existing descendants.
  await mkdir(root, { mode: 0o700 }).catch((error: unknown) => {
    if (errorCode(error) === "EEXIST") throw new Error(`Export destination already exists: ${root}`);
    throw error;
  });
  return root;
}

export async function writeExport(destination: string, files: readonly StandardsFile[]): Promise<void> {
  validatePaths(files);
  const root = await createDestination(destination);
  for (const { path, text } of files) {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(file, text, { flag: "wx", mode: 0o600 });
  }
}
