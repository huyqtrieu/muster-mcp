import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, rm } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { backend } from "../test-support/harness.mjs";

const postgres = { skip: process.env.STD_AUTHORING_BACKEND !== "postgres" };

test("demo auth and MCP require a loopback listener outside the Compose preview", postgres, async () => {
  const { runtimeOptions } = await import("../dist/config.js");
  const demo = { DATABASE_URL: "postgres://demo@localhost/preview", LOCAL_DEMO_AUTH: "enabled" };

  assert.throws(() => runtimeOptions({ ...demo, HOST: "0.0.0.0" }), /loopback/u);
  assert.throws(() => runtimeOptions({ ...demo, HOST: "::", LOCAL_MCP: "enabled" }), /loopback/u);
  assert.throws(() => runtimeOptions({
    ...demo, HOST: "::", LOCAL_MCP: "enabled", STD_DOCKER_PREVIEW: "nest",
  }), /loopback/u);
  assert.throws(() => runtimeOptions({
    ...demo, HOST: "0.0.0.0", PORT: "8790", STD_DOCKER_PREVIEW: "nest",
  }), /loopback/u);
  assert.equal(runtimeOptions(demo).host, "127.0.0.1");
  assert.equal(runtimeOptions({ ...demo, HOST: "::1", LOCAL_MCP: "enabled" }).mcp, true);
  assert.equal(runtimeOptions({
    ...demo, HOST: "0.0.0.0", LOCAL_MCP: "enabled", STD_DOCKER_PREVIEW: "nest",
  }).port, 8789);
});

test("the localhost preview serves the console from a hidden checkout directory", postgres, async (t) => {
  const directory = new URL(`../dist/.worktree-${randomUUID()}/`, import.meta.url);
  await mkdir(directory);
  t.after(() => rm(directory, { recursive: true }));
  await copyFile(new URL("../../web/index.html", import.meta.url), new URL("index.html", directory));

  const api = await backend(t, { webDirectory: fileURLToPath(directory) });
  const response = await api.request("/");
  assert.equal(response.status, 200);
  assert.match(await response.text(), /<title>Muster MCP<\/title>/u);
});
