import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { errorCode } from "./fs.ts";

export function manifestReader(root: string) {
  return async (path: string, limit: number): Promise<Uint8Array | undefined> => {
    try {
      const file = await realpath(join(root, path));
      const rel = relative(root, file);
      if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
        throw new Error(`${path}: detector manifest points outside the Git root.`);
      }
      const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        if (!(await handle.stat()).isFile()) return undefined;
        const bytes = Buffer.alloc(limit);
        let length = 0;
        while (length < limit) {
          const { bytesRead } = await handle.read(bytes, length, limit - length, length);
          if (!bytesRead) break;
          length += bytesRead;
        }
        return bytes.subarray(0, length);
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (errorCode(error) === "ENOENT" || errorCode(error) === "ENOTDIR") return undefined;
      throw error;
    }
  };
}
