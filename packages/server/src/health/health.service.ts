import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { DataSource } from "typeorm";
import { Items } from "../catalog/item.entity.ts";

@Injectable()
export class HealthService {
  constructor(private readonly db: DataSource) {}

  async check() {
    try {
      await this.db.manager.existsBy(Items, { key: "settings:settings" });
      return { status: "ok" };
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
