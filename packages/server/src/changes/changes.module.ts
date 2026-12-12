import { Module, type DynamicModule } from "@nestjs/common";
import { ChangesController } from "./changes.controller.ts";
import { ChangesService } from "./changes.service.ts";

@Module({
  providers: [ChangesService],
  controllers: [ChangesController],
})
export class ChangesModule {
  static register(auth: DynamicModule): DynamicModule {
    return { module: ChangesModule, imports: [auth] };
  }
}
