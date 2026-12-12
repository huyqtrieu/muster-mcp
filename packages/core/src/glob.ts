import picomatch from "picomatch/posix.js";

export function matchesAny(value: string, patterns: string[]): boolean {
  return picomatch.isMatch(value, patterns, { dot: true });
}
