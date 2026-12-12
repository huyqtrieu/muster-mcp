import { Injectable } from "@nestjs/common";
import { isClassifiable, type AuthoredItem } from "@std/core";
import { ApiError, itemCursor, itemKey, itemKinds, keyFor, lintAuthoredItems, needsVocabulary, parseItem, versionContent } from "@std/core/authoring";
import { DataSource } from "typeorm";
import type { Actor } from "../auth/actor.ts";
import { AuthService } from "../auth/auth.service.ts";
import { checkRegisteredLabels } from "../classification/registered-labels.ts";
import { ApprovedStandardsService } from "./approved-standards.service.ts";
import { classificationFromQuery, filterClassification, omitEmptyClassification } from "./classification-query.ts";
import { Versions, type Version } from "./item-version.entity.ts";
import { Items, type Item } from "./item.entity.ts";

const pageSize = 50;
type Summary = Item & { etag: string | null; classification: Version["classification"] };
type History = Pick<Version, "version" | "digest" | "author" | "createdAt">;

const history = ({ version, digest, author, createdAt }: History) => ({ version, digest, author, createdAt: createdAt.toISOString() });
const present = (row: History & { body: string }) => ({ ...history(row), item: JSON.parse(row.body) as AuthoredItem });
const conflict = () => new ApiError(412, "draft_conflict", "The draft has changed. Reload the item before saving.");

@Injectable()
export class CatalogService {
  constructor(
    private readonly db: DataSource,
    private readonly auth: AuthService,
    private readonly approved: ApprovedStandardsService,
  ) {}

  async list(query: URLSearchParams) {
    const kind = query.get("kind") || null;
    const q = query.get("q")?.trim() || null;
    const after = itemCursor.safeParse(query.get("after") || null);
    if ((kind && !itemKinds.safeParse(kind).success) || (q && (q.length > 1024 || q.includes("\0"))) || !after.success) {
      throw new ApiError(422, "invalid_query");
    }

    const list = this.db.getRepository(Items).createQueryBuilder("i")
      .leftJoin(Versions.options.name, "v", "v.itemKey = i.key AND v.version = i.draftVersion")
      .select("i.key", "key").addSelect("i.kind", "kind").addSelect("i.id", "id")
      .addSelect("i.draftVersion", "draftVersion").addSelect("i.approvedVersion", "approvedVersion")
        .addSelect("v.classification", "classification")
      .addSelect("v.etag", "etag").orderBy("i.key").limit(pageSize + 1);
    if (kind) list.andWhere("i.kind = :kind", { kind });
    if (q) list.andWhere("strpos(lower(i.id), lower(:q)) > 0", { q });
    if (after.data !== null) list.andWhere("i.key > :after", { after: after.data });
    filterClassification(list, classificationFromQuery(query));
    const records = await list.getRawMany<Summary>();
    const items = records.slice(0, pageSize).map(omitEmptyClassification);
    return { items, next: records.length > pageSize ? items.at(-1)?.key ?? null : null };
  }

  async get(key: string) {
    if (key.includes("\0")) throw new ApiError(404, "not_found");
    const rows = await this.db.getRepository(Items).createQueryBuilder("i")
      .innerJoin(Versions.options.name, "v", "v.itemKey = i.key")
      .select("i.kind", "kind").addSelect("i.id", "id")
      .addSelect("i.draftVersion", "draftVersion").addSelect("i.approvedVersion", "approvedVersion")
      .addSelect("v.version", "version").addSelect("v.digest", "digest").addSelect("v.author", "author")
      .addSelect("v.createdAt", "createdAt").addSelect("v.etag", "etag")
      .addSelect("CASE WHEN v.version IN (i.draftVersion, i.approvedVersion) THEN v.body END", "body")
      .where("i.key = :key", { key }).orderBy("v.version", "DESC")
      .getRawMany<Omit<Item, "key"> & History & { body: string | null; etag: string }>();
    const first = rows[0];
    if (!first) throw new ApiError(404, "not_found");
    const draft = rows.find((row) => row.version === first.draftVersion);
    const approved = rows.find((row) => row.version === first.approvedVersion);
    return {
      key, kind: first.kind, id: first.id,
      draft: draft?.body ? { ...present({ ...draft, body: draft.body }), etag: draft.etag } : null,
      approved: approved?.body ? present({ ...approved, body: approved.body }) : null,
      versions: rows.map(history),
    };
  }

  async version(key: string, value: string) {
    const version = Number(value);
    if (key.includes("\0") || !/^[1-9]\d*$/u.test(value) || version > 2_147_483_647) {
      throw new ApiError(404, "not_found");
    }
    const row = await this.db.manager.findOneBy(Versions, { itemKey: key, version });
    if (!row) throw new ApiError(404, "not_found");
    return present(row);
  }

  async save(actor: Actor, key: string, match: string, raw: unknown) {
    const item = parseItem(raw);
    if (key !== keyFor(item) || !itemKey.safeParse(key).success || key.includes("\0")) {
      throw new ApiError(422, "item_key_mismatch", "The route key must match the item's kind and ID.");
    }
    const content = await versionContent(item);
    const classification = isClassifiable(item) ? item.classification ?? null : null;
    const now = new Date();
    return this.auth.mutate(actor, async (tx) => {
      const vocabulary = needsVocabulary([item]) ? await this.approved.get("settings:settings", tx) : null;
      const warnings = lintAuthoredItems([item], vocabulary?.item);
      if (classification) await checkRegisteredLabels(tx, classification);

      let version: number;
      if (match === "*") {
        // The database arbitrates concurrent creates, including requests from different processes.
        const inserted = await tx.createQueryBuilder().insert().into(Items).values({
          key, kind: item.kind, id: item.id, draftVersion: null, approvedVersion: null,
        }).orIgnore().returning("key").execute();
        if (inserted.raw.length !== 1) throw conflict();
        version = 1;
      } else {
        const current = await tx.findOne(Items, { where: { key }, lock: { mode: "pessimistic_write" } });
        if (current?.draftVersion == null) throw conflict();
        const draft = await tx.findOneBy(Versions, { itemKey: key, version: current.draftVersion });
        if (draft?.etag !== match) throw conflict();
        version = current.draftVersion + 1;
      }

      const row = { ...content, itemKey: key, version, author: actor.email, createdAt: now, classification };
      await tx.insert(Versions, row);
      await tx.update(Items, { key }, { draftVersion: version });
      return { key, draft: { ...present(row), etag: row.etag }, warnings };
    });
  }
}
