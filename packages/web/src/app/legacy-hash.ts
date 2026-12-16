/** The console's old `#/standards` address, rewritten to `#/library` with its path and query kept; null for any other hash. */
export const legacyLibraryHash = (hash: string): string | null =>
  /^#\/standards(?=[/?]|$)/u.test(hash) ? hash.replace(/^#\/standards/u, "#/library") : null;
