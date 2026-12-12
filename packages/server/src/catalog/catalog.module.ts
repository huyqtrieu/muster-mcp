import { Module, type DynamicModule } from "@nestjs/common";
import { ApprovedStandardsModule } from "./approved-standards.module.ts";
import { CatalogController } from "./catalog.controller.ts";
import { CatalogService } from "./catalog.service.ts";

@Module({
  imports: [ApprovedStandardsModule],
  providers: [CatalogService],
  controllers: [CatalogController],
})
export class CatalogModule {
  static register(auth: DynamicModule): DynamicModule {
    return { module: CatalogModule, imports: [auth] };
  }
}
