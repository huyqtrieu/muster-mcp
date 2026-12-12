import { Module, type DynamicModule } from "@nestjs/common";
import { MembersController } from "./members.controller.ts";
import { MembersService } from "./members.service.ts";

@Module({
  providers: [MembersService],
  controllers: [MembersController],
})
export class MembersModule {
  static register(auth: DynamicModule): DynamicModule {
    return { module: MembersModule, imports: [auth] };
  }
}
