import { Controller, Delete, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import { APP_OPTIONS, type AppOptions } from "../config.ts";
import { ActorGuard } from "./actor.guard.ts";
import { currentActor, identity, type AuthenticatedRequest } from "./actor.ts";
import { AuthService } from "./auth.service.ts";
import { DemoGuard } from "./demo.guard.ts";

@Controller("api")
export class SessionController {
  constructor(private readonly auth: AuthService, @Inject(APP_OPTIONS) private readonly options: Pick<AppOptions, "mcp">) {}

  @Post("dev/session")
  @UseGuards(DemoGuard)
  @HttpCode(200)
  async signIn(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { actor, cookie } = await this.auth.start(req);
    res.setHeader("Set-Cookie", cookie);
    return actor;
  }

  @Delete("dev/session")
  @UseGuards(DemoGuard)
  @HttpCode(204)
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader("Set-Cookie", await this.auth.end(req));
  }

  @Get("me")
  @UseGuards(ActorGuard)
  me(@Req() req: AuthenticatedRequest) {
    return { ...identity(currentActor(req)), demo: true, classificationEnabled: true,
      ...(this.options.mcp ? { mcpConnect: true } : {}) };
  }
}
