import { matchesAny } from "./glob.ts";
import type { Snapshot } from "./schema.ts";

function normalizeRemote(remote: string): string | undefined {
  const value = remote.trim();
  let host: string;
  let path: string;
  if (/^[a-z][a-z\d+.-]*:\/\//iu.test(value)) {
    try {
      const url = new URL(value);
      if (!url.host || !["http:", "https:", "ssh:", "git:", "git+ssh:"].includes(url.protocol)) return undefined;
      host = url.protocol === "ssh:" && url.port === "22" ? url.hostname : url.host;
      path = decodeURI(url.pathname);
    } catch {
      return undefined;
    }
  } else {
    // Git's SCP-style syntax and the authored host/path spelling.
    const parts = /^(?:[^@/\s]+@)?(\[[^\]]+\]|[^:/\\\s]+)(?::|\/)(.+)$/u.exec(value);
    if (!parts) return undefined;
    host = parts[1]!;
    path = parts[2]!;
  }
  path = path.replace(/^\/+|\/+$/gu, "").replace(/\.git$/u, "");
  if (!path || path.includes("\\")) return undefined;
  return `${host.toLowerCase()}/${path.normalize("NFC")}`;
}

/** Enrol by the actual worktree root or its Git remote metadata; never contact the remote. */
export function matchProject(projects: Snapshot["projects"], root: string, remotes: readonly string[]) {
  const normalized = new Set(remotes.map(normalizeRemote).filter((remote) => remote !== undefined));
  for (const project of projects) {
    if (project.match.remotes.some((remote) => {
      const candidate = normalizeRemote(remote);
      return candidate !== undefined && normalized.has(candidate);
    })) {
      return { project, by: "remote" as const };
    }
    if (matchesAny(root.normalize("NFC"), project.match.roots)) return { project, by: "root" as const };
  }
}

export function projectConfigLines(config: Snapshot["projects"][number]["config"]): string[] {
  if (!config) return [];
  const lines = [];
  for (const key of ["test", "lint", "run"] as const) {
    if (config[key]?.trim()) lines.push(`- ${key}: ${config[key]}`);
  }
  const folders = Object.entries(config.folders ?? {}).filter(([path, purpose]) => path.trim() && purpose.trim());
  if (folders.length) lines.push(`- folders: ${folders.map(([dir, purpose]) => `${dir} = ${purpose}`).join("; ")}`);
  const globs = config.do_not_touch?.filter((glob) => glob.trim()) ?? [];
  if (globs.length) lines.push(`- do not touch: ${globs.join(", ")}`);
  return lines;
}
