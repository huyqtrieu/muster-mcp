/** A portable relative file path, not a path to be resolved against the host. */
export function isRelativePath(path: string): boolean {
  return !/[\\:\u0000-\u001f\u007f]/u.test(path)
    && path.split("/").every((part) => part.length > 0 && !/[.\p{White_Space}]$/u.test(part));
}

export function isKitPayloadPath(path: string): boolean {
  const [root, id, section, firstFilePart] = path.split("/", 4);
  return root === "kits" && !!id && section === "files" && !!firstFilePart && isRelativePath(path);
}
