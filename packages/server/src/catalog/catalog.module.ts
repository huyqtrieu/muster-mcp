import { Module, type DynamicModule } from "@nestjs/common";
import { ApprovedStandardsModule } from "./approved-standards.module.ts";
import { CatalogController } from "./catalog.controller.ts";
import { CatalogService } from "./catalog.service.ts";
import { StandardsController } from "./standards.controller.ts";

@Module({
  imports: [ApprovedStandardsModule],
  providers: [CatalogService],
  controllers: [CatalogController, StandardsController],
})
export class CatalogModule {
  static register(auth: DynamicModule): DynamicModule {
    return { module: CatalogModule, imports: [auth] };
  }
}
