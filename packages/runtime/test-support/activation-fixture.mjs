import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { basename, dirname, isAbsolute, join } from "node:path";

const home = process.env.STD_HOME;
if (!home || !isAbsolute(home) || basename(home) !== "std-home" ||
    !basename(dirname(home)).startsWith(".std-fixture-")) {
  throw new Error("This fault injector requires a synthetic STD_HOME.");
}
if (new URL(import.meta.url).searchParams.has("publish")) {
  const open = fs.open;
  fs.open = async (path, flags, ...args) => {
    if (path === join(home, "sync.lock") && flags === "wx") {
      // A competing activation completed after preflight but before lock acquisition.
      await fs.rename(join(dirname(home), "competing-state.json"), join(home, "state.json"));
    }
    return open(path, flags, ...args);
  };
} else {
  const current = join(home, "current");
  const rename = fs.rename;
  fs.rename = async (source, target) => {
    if (target === current) throw new Error("synthetic current rename failure");
    return rename(source, target);
  };
}
syncBuiltinESMExports();
