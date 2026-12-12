import { Module, type DynamicModule, type LoggerService } from "@nestjs/common";
import { ApprovedStandardsModule } from "../catalog/approved-standards.module.ts";
import { McpTokensController } from "./mcp-tokens.controller.ts";
import { McpTokensService } from "./mcp-tokens.service.ts";
import { McpController, MCP_LOGGER } from "./mcp.controller.ts";

@Module({
  imports: [ApprovedStandardsModule],
  providers: [McpTokensService],
  controllers: [McpTokensController, McpController],
})
export class McpModule {
  static register(auth: DynamicModule, logger: LoggerService): DynamicModule {
    return { module: McpModule, imports: [auth], providers: [{ provide: MCP_LOGGER, useValue: logger }] };
  }
}
