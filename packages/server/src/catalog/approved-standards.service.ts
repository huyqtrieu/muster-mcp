import { Injectable } from "@nestjs/common";
import type { AuthoredItem, Classification } from "@std/core";
import { catalogDigest } from "@std/core/catalog";
import { DataSource, type EntityManager } from "typeorm";
import { filterClassification, omitEmptyClassification } from "./classification-query.ts";
import { Versions } from "./item-version.entity.ts";
import { Items } from "./item.entity.ts";
import { linkedKeys, withLinks, type ApprovedEntry } from "./linked-standard.ts";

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

  async listWorkflows(after?: string) {
    const read = this.db.getRepository(Items).createQueryBuilder("i")
      .innerJoin(Versions.options.name, "v", "v.itemKey = i.key AND v.version = i.approvedVersion")
      .select("i.key", "key").addSelect("i.approvedVersion", "version")
      .addSelect("v.digest", "digest").addSelect("v.body", "body")
      .where("i.approvedVersion IS NOT NULL").andWhere("i.kind = :kind", { kind: "workflow" })
      .orderBy("i.key").limit(pageSize + 1);
    if (after) read.andWhere("i.key > :after", { after });
    const rows = await read.getRawMany<{ key: string; version: number; digest: string; body: string }>();
    const items = rows.slice(0, pageSize).map(({ key, version, digest, body }) => {
      const workflow = JSON.parse(body) as Extract<AuthoredItem, { kind: "workflow" }>;
      return { key, name: workflow.name, version, digest, steps: workflow.steps.length };
    });
    return { items, next: rows.length > pageSize ? items.at(-1)?.key ?? null : null };
  }

  async exportApproved(after?: string) {
    // One snapshot for the page and the catalog, so an approval between the reads cannot mix two catalog states.
    return this.db.transaction("REPEATABLE READ", async (manager) => {
      const read = manager.getRepository(Items).createQueryBuilder("i")
        .innerJoin(Versions.options.name, "v", "v.itemKey = i.key AND v.version = i.approvedVersion")
        .select("i.key", "key").addSelect("i.approvedVersion", "version")
        .addSelect("v.digest", "digest").addSelect("v.body", "body")
        .where("i.approvedVersion IS NOT NULL").orderBy("i.key").limit(pageSize + 1);
      if (after) read.andWhere("i.key > :after", { after });
      const rows = await read.getRawMany<{ key: string; version: number; digest: string; body: string }>();
      const items = rows.slice(0, pageSize).map(({ key, version, digest, body }) =>
        ({ key, version, digest, item: JSON.parse(body) as AuthoredItem }));
      const all = await manager.getRepository(Items).createQueryBuilder("i")
        .innerJoin(Versions.options.name, "v", "v.itemKey = i.key AND v.version = i.approvedVersion")
        .select("i.key", "key").addSelect("i.approvedVersion", "version").addSelect("v.digest", "digest")
        .where("i.approvedVersion IS NOT NULL")
        .getRawMany<{ key: string; version: number; digest: string }>();
      return { items, next: rows.length > pageSize ? items.at(-1)?.key ?? null : null, catalog: await catalogDigest(all) };
    });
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

  /**
   * One approved Standard as MCP returns it: a Skill, Command or Agent Profile also carries the approved items it links and
   * the text delivered with them. One snapshot, so an approval between the reads cannot mix two catalog states.
   */
  async getStandard(key: string) {
    return this.db.transaction("REPEATABLE READ", async (manager) => {
      const entry = await this.get(key, manager);
      if (!entry) return null;
      const linked = await this.approvedByKeys(linkedKeys(entry.item), manager);
      // One hop further for an Agent Profile: the Rules and Templates its Skills link.
      const viaSkills = entry.item.kind === "agent"
        ? await this.approvedByKeys(linked.flatMap(({ item }) => item.kind === "skill" ? linkedKeys(item) : []), manager)
        : [];
      return withLinks(entry, [...linked, ...viaSkills]);
    });
  }

  private async approvedByKeys(keys: string[], manager: EntityManager): Promise<ApprovedEntry[]> {
    if (!keys.length) return [];
    const rows = await manager.getRepository(Items).createQueryBuilder("i")
      .innerJoin(Versions.options.name, "v", "v.itemKey = i.key AND v.version = i.approvedVersion")
      .select("i.key", "key").addSelect("i.approvedVersion", "version")
      .addSelect("v.digest", "digest").addSelect("v.body", "body")
      .where("i.key IN (:...keys)", { keys: [...new Set(keys)] })
      .getRawMany<{ key: string; version: number; digest: string; body: string }>();
    return rows.map(({ key, version, digest, body }) => ({ key, version, digest, item: JSON.parse(body) as AuthoredItem }));
  }
}
