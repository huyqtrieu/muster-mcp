import { Module, type DynamicModule } from "@nestjs/common";
import { ClassificationController } from "./classification.controller.ts";
import { ClassificationService } from "./classification.service.ts";

@Module({
  providers: [ClassificationService],
  controllers: [ClassificationController],
})
export class ClassificationModule {
  static register(auth: DynamicModule): DynamicModule {
    return { module: ClassificationModule, imports: [auth] };
  }
}
