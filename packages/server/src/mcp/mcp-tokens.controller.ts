import { Controller, Delete, Get, HttpCode, Param, Post, Req, UseGuards } from "@nestjs/common";
import { ActorGuard } from "../auth/actor.guard.ts";
import { currentActor, type AuthenticatedRequest } from "../auth/actor.ts";
import { readJson } from "../common/http.ts";
import { McpTokensService } from "./mcp-tokens.service.ts";

@Controller("api/mcp/tokens")
@UseGuards(ActorGuard)
export class McpTokensController {
  constructor(private readonly tokens: McpTokensService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.tokens.list(currentActor(req));
  }

  @Post()
  async issue(@Req() req: AuthenticatedRequest) {
    return this.tokens.issue(currentActor(req), await readJson(req, 1024));
  }

  @Delete(":id")
  @HttpCode(204)
  async revoke(@Req() req: AuthenticatedRequest, @Param("id") id: string) {
    await this.tokens.revoke(currentActor(req), id);
  }
}
