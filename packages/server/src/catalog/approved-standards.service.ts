import { Injectable } from "@nestjs/common";
import type { AuthoredItem, Classification } from "@std/core";
import { DataSource } from "typeorm";
import { filterClassification, omitEmptyClassification } from "./classification-query.ts";
import { Versions } from "./item-version.entity.ts";
import { Items } from "./item.entity.ts";

const pageSize = 50;

@Injectable()
export class ApprovedStandardsService {
  constructor(private readonly db: DataSource) {}

  async list(kind?: AuthoredItem["kind"], after?: string, filters: Classification = {}) {
    const read = this.db.getRepository(Items).createQueryBuilder("i")
      .innerJoin(Versions.options.name, "v", "v.itemKey = i.key AND v.version = i.approvedVersion")
      .select("i.key", "key").addSelect("i.kind", "kind").addSelect("i.id", "id").addSelect("i.approvedVersion", "version")
      .addSelect("v.classification", "classification")
      .where("i.approvedVersion IS NOT NULL").orderBy("i.key").limit(pageSize + 1);
    if (kind) read.andWhere("i.kind = :kind", { kind });
    if (after) read.andWhere("i.key > :after", { after });
    filterClassification(read, filters);
    const rows = await read.getRawMany<{
      key: string; kind: AuthoredItem["kind"]; id: string; version: number; classification: Classification | null;
    }>();
    const items = rows.slice(0, pageSize).map(omitEmptyClassification);
    return { items, next: rows.length > pageSize ? items.at(-1)?.key ?? null : null };
  }

  async get(key: string, manager = this.db.manager) {
    const normalizedKey = key.normalize("NFC");
    const row = await manager.getRepository(Items).createQueryBuilder("i")
      .innerJoin(Versions.options.name, "v", "v.itemKey = i.key AND v.version = i.approvedVersion")
      .select("v.version", "version").addSelect("v.digest", "digest").addSelect("v.body", "body")
      .where("i.key = :key", { key: normalizedKey })
      .getRawOne<{ version: number; digest: string; body: string }>();
    return row ? { key: normalizedKey, version: row.version, digest: row.digest, item: JSON.parse(row.body) as AuthoredItem } : null;
  }
}
