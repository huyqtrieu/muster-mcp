import { Module, type DynamicModule, type LoggerService } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AuthModule } from "./auth/auth.module.ts";
import { CatalogModule } from "./catalog/catalog.module.ts";
import { ChangesModule } from "./changes/changes.module.ts";
import { ClassificationModule } from "./classification/classification.module.ts";
import type { appOptions } from "./config.ts";
import { ConsoleModule } from "./console/console.module.ts";
import { databaseOptions } from "./database/data-source.ts";
import { HealthModule } from "./health/health.module.ts";
import { McpModule } from "./mcp/mcp.module.ts";
import { MembersModule } from "./members/members.module.ts";

@Module({})
export class AppModule {
  static register(config: ReturnType<typeof appOptions>, logger: LoggerService): DynamicModule {
    const auth = AuthModule.register({ demo: config.demo, mcp: config.mcp });
    return {
      module: AppModule,
      imports: [
        TypeOrmModule.forRoot({ ...databaseOptions(config.databaseUrl, config.schema), retryAttempts: 1 }),
        auth,
        MembersModule.register(auth),
        CatalogModule.register(auth),
        ChangesModule.register(auth),
        ClassificationModule.register(auth),
        ...(config.mcp ? [McpModule.register(auth, logger)] : []),
        HealthModule,
        ...(config.webDirectory ? [ConsoleModule.register(config.webDirectory)] : []),
      ],
    };
  }
}
