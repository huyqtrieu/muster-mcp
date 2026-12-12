import { fileURLToPath } from "node:url";
import { build } from "esbuild";

await build({
  absWorkingDir: fileURLToPath(new URL("../", import.meta.url)),
  entryPoints: ["packages/runtime/src/cli.ts"],
  outfile: "plugin/dist/std.mjs",
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
});
