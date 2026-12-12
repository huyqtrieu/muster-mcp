import { Controller, Get } from "@nestjs/common";
import { HealthService } from "./health.service.ts";

@Controller()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get("healthz")
  check() {
    return this.health.check();
  }
}
