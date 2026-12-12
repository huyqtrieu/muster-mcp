import assert from "node:assert/strict";
import test from "node:test";

test("demo auth and MCP require a loopback listener outside the Compose preview", {
  skip: process.env.STD_AUTHORING_BACKEND !== "postgres",
}, async () => {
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
