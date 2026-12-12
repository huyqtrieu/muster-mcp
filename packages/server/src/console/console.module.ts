import { Module, type DynamicModule } from "@nestjs/common";
import { ConsoleController, WEB_DIRECTORY } from "./console.controller.ts";

@Module({ controllers: [ConsoleController] })
export class ConsoleModule {
  static register(webDirectory: string): DynamicModule {
    return { module: ConsoleModule, providers: [{ provide: WEB_DIRECTORY, useValue: webDirectory }] };
  }
}
