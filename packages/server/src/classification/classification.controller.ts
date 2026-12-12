import { Controller, Get, Post, Req, UseGuards } from "@nestjs/common";
import { ActorGuard } from "../auth/actor.guard.ts";
import { currentActor, requireAdmin, type AuthenticatedRequest } from "../auth/actor.ts";
import { readJson } from "../common/http.ts";
import { ClassificationService } from "./classification.service.ts";

@Controller("api/classification/labels")
@UseGuards(ActorGuard)
export class ClassificationController {
  constructor(private readonly classification: ClassificationService) {}

  @Get()
  list() {
    return this.classification.list();
  }

  @Post()
  async add(@Req() req: AuthenticatedRequest) {
    const actor = currentActor(req);
    requireAdmin(actor);
    return this.classification.add(actor, await readJson(req, 1024));
  }
}
