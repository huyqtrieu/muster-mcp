import "reflect-metadata";
import { join } from "node:path";
import { ConsoleLogger, type LoggerService } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.ts";
import { ProblemFilter, requestLog } from "./common/http.ts";
import { appOptions, type AppOptions } from "./config.ts";

export const createApplication = async (options: AppOptions, logger: LoggerService = new ConsoleLogger({ json: true })) => {
  const config = appOptions(options);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config, logger), {
    // Keep raw framework and driver exceptions out of the structured application logs.
    logger: false, bodyParser: false, abortOnError: false,
  });

  app.disable("x-powered-by");
  app.disable("etag");
  app.use(requestLog(logger));
  app.useGlobalFilters(new ProblemFilter());
  if (config.webDirectory) {
    app.useStaticAssets(join(config.webDirectory, "assets"), { prefix: "/assets/", index: false, immutable: true, maxAge: "1y" });
  };
  return app;
}
