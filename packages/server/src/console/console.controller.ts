import { join } from "node:path";
import { Controller, Get, Inject, Res } from "@nestjs/common";
import type { Response } from "express";

export const WEB_DIRECTORY = Symbol("WebDirectory");

@Controller()
export class ConsoleController {
  constructor(@Inject(WEB_DIRECTORY) private readonly webDirectory: string) {}

  @Get()
  index(@Res() res: Response) {
    res.set("Cache-Control", "no-cache").sendFile(join(this.webDirectory, "index.html"));
  }
}
