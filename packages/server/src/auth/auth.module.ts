import { Module, type DynamicModule } from "@nestjs/common";
import { APP_OPTIONS, type AppOptions } from "../config.ts";
import { AuthService } from "./auth.service.ts";
import { SessionController } from "./session.controller.ts";

@Module({
  providers: [AuthService],
  controllers: [SessionController],
  exports: [AuthService],
})
export class AuthModule {
  static register(options: Pick<AppOptions, "demo" | "mcp">): DynamicModule {
    return { module: AuthModule, providers: [{ provide: APP_OPTIONS, useValue: options }] };
  }
}
