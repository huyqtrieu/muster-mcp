import { Controller, Get, Param, Patch, Req, UseGuards } from "@nestjs/common";
import { ActorGuard } from "../auth/actor.guard.ts";
import { currentActor, requireAdmin, type AuthenticatedRequest } from "../auth/actor.ts";
import { readJson } from "../common/http.ts";
import { MembersService } from "./members.service.ts";

@Controller("api/members")
@UseGuards(ActorGuard)
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.members.list(currentActor(req));
  }

  @Patch(":email")
  async update(@Param("email") email: string, @Req() req: AuthenticatedRequest) {
    const actor = currentActor(req);
    requireAdmin(actor);
    return this.members.update(actor, email, await readJson(req, 1024));
  }
}
