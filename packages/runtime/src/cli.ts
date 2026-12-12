#!/usr/bin/env node
import manifest from "../../../plugin/.claude-plugin/plugin.json" with { type: "json" };

async function loadCommand<T>(load: () => Promise<T>): Promise<T> {
  // YAML's CommonJS entry needs these builtins while the Node ESM bundle initializes.
  const scope = globalThis as { require?: (id: string) => unknown };
  if (scope.require !== undefined) return load();
  scope.require = (id) => {
    if (id === "process" || id === "buffer") return process.getBuiltinModule(id);
    throw new Error(`Unexpected bundled CommonJS import: ${id}`);
  };
  try {
    return await load();
  } finally {
    delete scope.require;
  }
}

const args = process.argv.slice(2);
try {
  if (args.length === 1 && args[0] === "--version") {
    console.log(manifest.version);
  } else if (args.length === 2 && args[0] === "build" && args[1] === "--reset-local") {
    const { resetLocal } = await loadCommand(() => import("./local-state.ts"));
    await resetLocal();
    console.log("Local mode enabled. Run `std build <standards-dir>` to activate a snapshot.");
  } else if (args.length === 2 && args[0] === "build" && !args[1]!.startsWith("--")) {
    const { build } = await loadCommand(() => import("./cli/build.ts"));
    process.exitCode = await build(args[1]!);
  } else if (args[0] === "why") {
    const { why } = await loadCommand(() => import("./cli/why.ts"));
    await why(args.slice(1));
  } else if (args[0] === "brief") {
    const { brief } = await loadCommand(() => import("./cli/brief.ts"));
    await brief(args.slice(1));
  } else if (args[0] === "export") {
    const { exportStandards } = await loadCommand(() => import("./cli/export.ts"));
    await exportStandards(args.slice(1));
  } else if (args.length === 1 && args[0] === "doctor") {
    const { doctor } = await loadCommand(() => import("./cli/doctor.ts"));
    await doctor();
  } else {
    console.error("Usage: std --version | std build <standards-dir> | std build --reset-local | std why <path> [--role <role>] | std brief --role <role> --task <sentence> [paths...] | std export --help | std doctor");
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
