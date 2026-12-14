import { z } from "zod";

// Git reads these as the start of a full ref name, so a short branch name must not use them.
const refPrefix = /^(?:refs|heads|tags|remotes)\//iu;

/** The first branch-name rule `value` breaks, or undefined. Only a pattern may use `*`. */
function branchProblem(value: string, pattern: boolean): string | undefined {
  if (value.length < 1 || value.length > 100) return "Use 1 to 100 characters.";
  if (value === "@" || value.toUpperCase() === "HEAD") return `"${value}" is not a branch name.`;
  if (refPrefix.test(value)) return "Use a short branch name, not starting with refs/, heads/, tags/ or remotes/.";
  for (const part of ["..", "@{", "//"]) if (value.includes(part)) return `Remove "${part}".`;
  if (!(pattern ? /^[A-Za-z0-9._\-/*]+$/u : /^[A-Za-z0-9._\-/]+$/u).test(value)) {
    return pattern ? "Use only letters, digits, and . _ - / *." : "Use only letters, digits, and . _ - /.";
  }
  if (value.startsWith("-")) return "Don't start with -.";
  if (value.startsWith("/") || value.endsWith("/")) return "Don't start or end with /.";
  // As Git does, the dot rules hold for each part between slashes, not only for the whole name.
  const segments = value.split("/");
  if (segments.some((segment) => segment.startsWith("."))) {
    return "Don't start the name, or a part after /, with a dot.";
  }
  if (segments.some((segment) => /(?:\.lock|\.)$/u.test(segment))) {
    return "Don't end the name, or a part before /, with .lock or a dot.";
  }
  return undefined;
}

const branch = (pattern: boolean) => z.string().superRefine((value, ctx) => {
  const message = branchProblem(value, pattern);
  if (message) ctx.addIssue({ code: "custom", message });
});

/** A short branch name, such as `develop` or `release/1.2`. */
export const branchName = branch(false);

/** A short branch name or a pattern where `*` matches within one segment and a `**` segment matches any number of them. */
export const branchPattern = branch(true);

/**
 * Whether `name` matches one pattern segment, where `*` matches zero or more characters. Linear and without
 * backtracking blow-up: runs of `*` collapse, and on a mismatch only the most recent `*` takes one more character.
 */
function matchesSegment(name: string, part: string): boolean {
  let i = 0;
  let j = 0;
  let star = -1;
  let resume = 0;
  while (i < name.length) {
    if (j < part.length && part[j] === "*") {
      while (j < part.length && part[j] === "*") j++;
      star = j;
      resume = i;
    } else if (j < part.length && part[j] === name[i]) {
      i++;
      j++;
    } else if (star >= 0) {
      j = star;
      i = ++resume;
    } else {
      return false;
    }
  }
  while (j < part.length && part[j] === "*") j++;
  return j === part.length;
}

/**
 * Whether `branch` matches `pattern`, without case. Both split on `/`; `*` matches zero or more characters within one
 * segment and a segment that is exactly `**` matches zero or more whole segments. The console and the runner share this.
 * Each (branch segment, pattern segment) pair is compared at most once, so the time is bounded by their product.
 */
export function matchesBranchPattern(branch: string, pattern: string): boolean {
  const names = branch.toLowerCase().split("/");
  const parts = pattern.toLowerCase().split("/");
  const seen = new Map<number, boolean>();
  const match = (i: number, j: number): boolean => {
    if (j === parts.length) return i === names.length;
    const key = i * (parts.length + 1) + j;
    const known = seen.get(key);
    if (known !== undefined) return known;
    const part = parts[j]!;
    const result = part === "**"
      ? match(i, j + 1) || (i < names.length && match(i + 1, j))
      : i < names.length && matchesSegment(names[i]!, part) && match(i + 1, j + 1);
    seen.set(key, result);
    return result;
  };
  return match(0, 0);
}
