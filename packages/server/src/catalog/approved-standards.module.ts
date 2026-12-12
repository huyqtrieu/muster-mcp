import { Module } from "@nestjs/common";
import { ApprovedStandardsService } from "./approved-standards.service.ts";

@Module({ providers: [ApprovedStandardsService], exports: [ApprovedStandardsService] })
export class ApprovedStandardsModule {}
