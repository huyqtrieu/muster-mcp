import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const plugin = new URL("../../../plugin/", import.meta.url);

test("std --version reports the provisional plugin manifest version", () => {
  const bundle = fileURLToPath(new URL("dist/std.mjs", plugin));
  const result = spawnSync(process.execPath, [bundle, "--version"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");

  const manifest = JSON.parse(readFileSync(new URL(".claude-plugin/plugin.json", plugin), "utf8"));
  assert.equal(result.stdout, `${manifest.version}\n`);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.name, "std");
  assert.equal(manifest.engines["claude-code"], ">=2.1.328");
  assert.deepEqual(manifest.userConfig, {
    node_path: { type: "file", default: "node" },
  });
});
