import { ConsoleLogger } from "@nestjs/common";
import { createApplication } from "./app.ts";
import { runtimeOptions } from "./config.ts";

const logger = new ConsoleLogger({ json: true });

try {
  const { databaseUrl, demo, mcp, host, port, webDirectory } = runtimeOptions(process.env);
  const app = await createApplication({ databaseUrl, demo, mcp, ...(webDirectory ? { webDirectory } : {}) }, logger);
  app.enableShutdownHooks();
  try {
    await app.listen(port, host);
  } catch (error) {
    await app.close();
    throw error;
  }
  logger.log({ event: "authoring.ready", port, demo });
} catch {
  logger.error({ event: "authoring.startup_failed", message: "Check PostgreSQL, application configuration and the listen address." });
  process.exitCode = 1;
}
