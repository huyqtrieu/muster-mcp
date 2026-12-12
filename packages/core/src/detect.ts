import type { Snapshot } from "./schema.ts";

type Detector = Snapshot["stacks"][number]["detect"][number];
type Overrides = Snapshot["projects"][number]["stack_overrides"];
type ReadManifest = (path: string, limit: number) => Promise<Uint8Array | undefined>;
const manifestLimit = 64 * 1024;

interface Detection {
  stack: string;
  detectorFile: string;
  manifest?: string;
  status: "matched" | "not matched" | "not found" | "over 64 KiB";
}

async function nearest(file: string, directories: string[], read: ReadManifest) {
  for (let depth = directories.length; depth >= 0; depth--) {
    const path = [...directories.slice(0, depth), file].join("/");
    const bytes = await read(path, manifestLimit + 1);
    if (bytes !== undefined) return { path, bytes };
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function detectorMatch(detector: Detector, text: string): { version?: string } | undefined {
  if (!("dep" in detector)) return (detector.contains?.every((part) => text.includes(part)) ?? true) ? {} : undefined;

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!record(json)) return undefined;
  for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    const deps = json[field];
    if (!record(deps) || !Object.hasOwn(deps, detector.dep)) continue;
    const declaration = deps[detector.dep];
    if (typeof declaration !== "string" || !declaration.trim()) continue;
    // Recognize single-major declarations, not unions, aliases or installed versions.
    const version = declaration.trim();
    const parsed = /^[~^=]?\s*v?(\d+)(?:\.(?:\d+|[xX*])){0,2}(?:-[\w.-]+)?(?:\+[\w.-]+)?$/u.exec(version);
    if (detector.major === undefined || (parsed && Number(parsed[1]) === detector.major)) {
      return parsed ? { version } : {};
    }
  }
}

function directoryOverride(directory: string, overrides: Overrides) {
  let match: { prefix: string; ids: string[] } | undefined;
  for (const [key, ids] of Object.entries(overrides)) {
    const prefix = key === "." ? "" : key.replace(/^\.\//u, "").replace(/\/+$/u, "");
    if ((!match || prefix.length > match.prefix.length) &&
        (!prefix || directory === prefix || directory.startsWith(`${prefix}/`))) {
      match = { prefix, ids };
    }
  }
  return match;
}

/** Stack detection is independent of the filesystem: callers supply bounded, project-relative reads. */
export async function detectStacks(stacks: Snapshot["stacks"], scope: {
  overrides: Overrides;
} & ({ path: string } | { directory: string }), read: ReadManifest) {
  const directories = "path" in scope ? scope.path.split("/").slice(0, -1)
    : scope.directory ? scope.directory.split("/") : [];
  const override = directoryOverride(directories.join("/").normalize("NFC"), scope.overrides);
  const evidence: Detection[] = [];
  const versions = new Map<string, string>();
  if (override) {
    return { stacks: [...new Set(override.ids)].sort(), evidence, versions, override: override.prefix || "." };
  }
  const manifests = new Map<string, Awaited<ReturnType<typeof nearest>>>();
  const detected: string[] = [];
  const decoder = new TextDecoder();
  for (const stack of stacks) {
    let matched = false;
    for (const detector of stack.detect) {
      if (!manifests.has(detector.file)) {
        manifests.set(detector.file, await nearest(detector.file, directories, read));
      }
      const manifest = manifests.get(detector.file);
      const match = manifest && manifest.bytes.length <= manifestLimit
        ? detectorMatch(detector, decoder.decode(manifest.bytes)) : undefined;
      const status = !manifest ? "not found"
        : manifest.bytes.length > manifestLimit ? "over 64 KiB"
        : match ? "matched" : "not matched";
      evidence.push({
        stack: stack.id, detectorFile: detector.file, manifest: manifest?.path, status,
      });
      matched ||= status === "matched";
      if (match?.version !== undefined && !versions.has(stack.id)) versions.set(stack.id, match.version);
    }
    if (matched) detected.push(stack.id);
  }
  return { stacks: detected, evidence, versions };
}
