import { lstat, readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { findNativeRuleDuplicates, type StandardsFile } from "../../../core/src/index.ts";
import { errorCode } from "../fs.ts";
import { readLocalSnapshot, stdHome } from "../local-state.ts";
import { findRepository, toPosix } from "../repository.ts";

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isDirectory();
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    throw error;
  }
}

async function readNativeRules(root: string): Promise<StandardsFile[]> {
  const claude = join(root, ".claude");
  const rules = join(claude, "rules");
  if (!await isDirectory(claude) || !await isDirectory(rules)) return [];
  const files = [];
  for (const entry of await readdir(rules, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const path = join(entry.parentPath, entry.name);
    files.push({ path: toPosix(relative(root, path)), text: await readFile(path, "utf8") });
  }
  return files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

export async function doctor(): Promise<void> {
  const snapshot = await readLocalSnapshot(stdHome());
  const repo = await findRepository(process.cwd(), { directory: true });
  const duplicates = findNativeRuleDuplicates(snapshot, await readNativeRules(repo?.root ?? process.cwd()));
  if (duplicates.length === 0) console.log("No duplicate native rules found.");
  for (const { path, ids } of duplicates) {
    console.error(`warning: duplicate native rule ${JSON.stringify(path)} matches snapshot ${ids.join(", ")}`);
  }
}
