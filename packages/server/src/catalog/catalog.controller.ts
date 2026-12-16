import { Controller, Get, Param, Put, Req, UseGuards } from "@nestjs/common";
import { ApiError } from "@std/core/authoring";
import type { Request } from "express";
import { ActorGuard } from "../auth/actor.guard.ts";
import { currentActor, type AuthenticatedRequest } from "../auth/actor.ts";
import { readJson } from "../common/http.ts";
import { CatalogService } from "./catalog.service.ts";

@Controller("api/items")
@UseGuards(ActorGuard)
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  list(@Req() req: Request) {
    return this.catalog.list(new URL(req.originalUrl, "http://localhost").searchParams);
  }

  @Get(":key")
  item(@Param("key") key: string) {
    return this.catalog.get(key.normalize("NFC"));
  }

  @Get(":key/used-by")
  usedBy(@Param("key") key: string) {
    return this.catalog.usedBy(key.normalize("NFC"));
  }

  @Get(":key/versions/:version")
  version(@Param("key") key: string, @Param("version") version: string) {
    return this.catalog.version(key.normalize("NFC"), version);
  }

  @Put(":key/draft")
  async save(@Param("key") key: string, @Req() req: AuthenticatedRequest) {
    const match = req.get("if-match");
    if (!match) throw new ApiError(412, "draft_conflict", "Send the current draft ETag, or * to create an item.");
    return this.catalog.save(currentActor(req), key.normalize("NFC"), match, await readJson(req, 768 * 1024));
  }
}
