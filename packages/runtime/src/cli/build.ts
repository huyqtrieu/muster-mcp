import { readdir, readFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { compileStandards, loadStandards } from "../../../core/src/index.ts";
import { activateLocal, nextLocalVersion, readState, stdHome, withStateLock } from "../local-state.ts";

async function readStandards(root: string) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    const file = resolve(entry.parentPath, entry.name);
    const path = relative(root, file).split(sep).join("/");
    if (!entry.isFile()) throw new Error(`${path}: expected a regular standards file.`);
    const bytes = await readFile(file);
    try {
      files.push({ path, text: utf8.decode(bytes) });
    } catch {
      throw new Error(`${path}: expected UTF-8 text.`);
    }
  }
  return loadStandards(files);
}

export async function build(standardsDir: string): Promise<number> {
  const home = stdHome();
  const preflightVersion = await nextLocalVersion(home, await readState(home));
  const items = await readStandards(resolve(standardsDir));
  const preflight = await compileStandards(items, { version: preflightVersion });
  if (!preflight.snapshot) {
    reportDiagnostics(preflight);
    return 1;
  }
  return withStateLock(home, async () => {
    const state = await readState(home);
    const version = await nextLocalVersion(home, state);
    const result = version === preflightVersion ? preflight : await compileStandards(items, { version });
    reportDiagnostics(result);
    if (!result.snapshot) return 1;
    await activateLocal(home, state, result.snapshot);
    console.log(`Activated local snapshot ${version}.`);
    return 0;
  });
}

/** Prints each compile diagnostic to stderr, one line each. */
export function reportDiagnostics(result: Awaited<ReturnType<typeof compileStandards>>): void {
  for (const { severity, kind, id, field, message } of result.diagnostics) {
    console.error(`${severity}: ${kind} ${id}${field ? ` (${field})` : ""}: ${message}`);
  }
}
