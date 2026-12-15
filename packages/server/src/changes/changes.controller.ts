import { Controller, Get, HttpCode, Param, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ApiError } from "@std/core/authoring";
import type { Request, Response } from "express";
import { ActorGuard } from "../auth/actor.guard.ts";
import { currentActor, type AuthenticatedRequest } from "../auth/actor.ts";
import { readJson } from "../common/http.ts";
import { ChangesService } from "./changes.service.ts";

@Controller("api/changes")
@UseGuards(ActorGuard)
export class ChangesController {
  constructor(private readonly changes: ChangesService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.changes.list(currentActor(req), new URL(req.originalUrl, "http://localhost").searchParams);
  }

  @Get(":id")
  change(@Param("id") id: string) {
    return this.changes.get(id);
  }

  @Post()
  async submit(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    const { change, created } = await this.changes.submit(currentActor(req), await readJson(req, 96 * 1024));
    res.status(created ? 201 : 200);
    return change;
  }

  @Post(":id/review")
  @HttpCode(200)
  async review(@Param("id") id: string, @Req() req: AuthenticatedRequest) {
    const actor = currentActor(req);
    if (actor.role === "member") throw new ApiError(403, "forbidden");
    return this.changes.review(actor, id, await readJson(req, 16 * 1024));
  }
}
