import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ActorGuard } from "../auth/actor.guard.ts";
import { ApprovedStandardsService } from "./approved-standards.service.ts";

@Controller("api/standards")
@UseGuards(ActorGuard)
export class StandardsController {
  constructor(private readonly approved: ApprovedStandardsService) {}

  @Get("approved")
  approvedPage(@Query("after") after?: string) {
    return this.approved.exportApproved(typeof after === "string" && after ? after.normalize("NFC") : undefined);
  }
}
