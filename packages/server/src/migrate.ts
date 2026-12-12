import { ConsoleLogger } from "@nestjs/common";
import { runtimeOptions } from "./config.ts";
import { migrate } from "./database/migrate.ts";

const logger = new ConsoleLogger({ json: true });
try {
  const { databaseUrl, demo } = runtimeOptions(process.env);
  const result = await migrate(databaseUrl, { demo, seedDemo: process.env.STD_DOCKER_PREVIEW === "nest" });
  logger.log({ event: "authoring.migrated", ...result });
} catch {
  logger.error({ event: "authoring.migration_failed", message: "Check PostgreSQL connectivity and migration state." });
  process.exitCode = 1;
}
