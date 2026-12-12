import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const golden = new URL("../../../fixtures/golden/", import.meta.url);

export function goldenStandards() {
  const root = fileURLToPath(new URL("standards/", golden));
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = resolve(entry.parentPath, entry.name);
      return { path: relative(root, file).split(sep).join("/"), text: readFileSync(file, "utf8") };
    });
}
