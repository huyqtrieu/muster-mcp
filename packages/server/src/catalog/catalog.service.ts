import { Injectable } from "@nestjs/common";
import { isClassifiable, linkedKeys, type AuthoredItem } from "@std/core";
import {
  ApiError, itemKey, keyFor, lintAuthoredItems, needsVocabulary, parseCatalogQuery, parseItem, usedByFrom, usedByQuery, versionContent,
  type LinkingVersionRow,
} from "@std/core/authoring";
import { decodeCatalogSummary, readCatalogPage } from "@std/core/catalog";
import { DataSource, In } from "typeorm";
import type { Actor } from "../auth/actor.ts";
import { AuthService } from "../auth/auth.service.ts";
import { liveReviewItems } from "../changes/live-review.ts";
import { checkRegisteredLabels } from "../classification/registered-labels.ts";
import { ApprovedStandardsService } from "./approved-standards.service.ts";
import { classificationFromQuery, filterClassification, omitEmptyClassification } from "./classification-query.ts";
import { Versions, type Version } from "./item-version.entity.ts";
import { Items, type Item } from "./item.entity.ts";

type CatalogRow = Item & { etag: string | null; draftAuthor: string | null; inReview: boolean; classification: Version["classification"]; summaryJson: string | null };
type History = Pick<Version, "version" | "digest" | "author" | "createdAt">;

// Stored Rules are serialized from the strict schema, where only the top-level Summary has this key.
// Keep it escaped: a version can contain escapes that PostgreSQL JSONB cannot decode.
const ruleSummaryToken = String.raw`CASE WHEN i.kind = 'rule' THEN
  substring(v.body FROM $summary$"summary"[[:space:]]*:[[:space:]]*("(?:[^"\\]|\\.)*")$summary$)
END`;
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
    const { kind, q, after } = parseCatalogQuery(query);
    const inReview = liveReviewItems(this.db.manager)
      .andWhere("ci.itemKey = i.key AND ci.toVersion = i.draftVersion").select("1");
    const list = this.db.getRepository(Items).createQueryBuilder("i")
      .leftJoin(Versions.options.name, "v", "v.itemKey = i.key AND v.version = i.draftVersion")
      .select("i.key", "key").addSelect("i.kind", "kind").addSelect("i.id", "id")
      .addSelect("i.draftVersion", "draftVersion").addSelect("i.approvedVersion", "approvedVersion")
      .addSelect("v.classification", "classification").addSelect(ruleSummaryToken, "summaryJson")
      .addSelect("v.etag", "etag").addSelect("v.author", "draftAuthor")
      .addSelect(`EXISTS (${inReview.getQuery()})`, "inReview").orderBy("i.key");
    if (kind) list.andWhere("i.kind = :kind", { kind });
    filterClassification(list, classificationFromQuery(query));
    return readCatalogPage({ q, after }, async (cursor, limit) => {
      const chunk = list.clone().limit(limit);
      if (cursor !== null) chunk.andWhere("i.key > :cursor", { cursor });
      return (await chunk.getRawMany<CatalogRow>()).map(({ summaryJson, ...row }) =>
        omitEmptyClassification({ ...row, summary: decodeCatalogSummary({ kind: row.kind, summaryJson }) }));
    });
  }

  async get(key: string) {
    if (key.includes("\0")) throw new ApiError(404, "not_found");
    const activeReview = liveReviewItems(this.db.manager)
      .andWhere("ci.itemKey = i.key AND ci.toVersion = i.draftVersion")
      .select("c.id").orderBy("c.createdAt", "ASC").addOrderBy("c.id", "ASC").limit(1);
    const rows = await this.db.getRepository(Items).createQueryBuilder("i")
      .innerJoin(Versions.options.name, "v", "v.itemKey = i.key")
      .select("i.kind", "kind").addSelect("i.id", "id")
      .addSelect("i.draftVersion", "draftVersion").addSelect("i.approvedVersion", "approvedVersion")
      .addSelect("v.version", "version").addSelect("v.digest", "digest").addSelect("v.author", "author")
      .addSelect("v.createdAt", "createdAt").addSelect("v.etag", "etag")
      .addSelect("CASE WHEN v.version IN (i.draftVersion, i.approvedVersion) THEN v.body END", "body")
      .addSelect(`CASE WHEN v.version = i.draftVersion THEN (${activeReview.getQuery()}) END`, "changeId")
      .where("i.key = :key", { key }).orderBy("v.version", "DESC")
      .getRawMany<Omit<Item, "key"> & History & { body: string | null; etag: string; changeId: string | null }>();
    const first = rows[0];
    if (!first) throw new ApiError(404, "not_found");
    const draft = rows.find((row) => row.version === first.draftVersion);
    const approved = rows.find((row) => row.version === first.approvedVersion);
    return {
      key, kind: first.kind, id: first.id,
      draft: draft?.body ? { ...present({ ...draft, body: draft.body }), etag: draft.etag } : null,
      approved: approved?.body ? present({ ...approved, body: approved.body }) : null,
      review: draft?.changeId ? { changeId: draft.changeId, version: draft.version } : null,
      versions: rows.map(history),
    };
  }

  /** The Skills, Commands and Agent Profiles whose approved version or pending draft links the item. */
  async usedBy(key: string) {
    if (key.includes("\0") || !(await this.db.manager.existsBy(Items, { key }))) throw new ApiError(404, "not_found");
    const query = usedByQuery(key);
    if (!query) return { key, usedBy: [] };
    // Only current versions that contain the ID's JSON text are read; usedByFrom keeps the ones that link it.
    const rows = await this.db.getRepository(Items).createQueryBuilder("i")
      .innerJoin(Versions.options.name, "v", "v.itemKey = i.key AND v.version IN (i.draftVersion, i.approvedVersion)")
      .select("i.key", "key").addSelect("i.kind", "kind").addSelect("i.id", "id")
      .addSelect("i.draftVersion", "draftVersion").addSelect("i.approvedVersion", "approvedVersion")
      .addSelect("v.version", "version").addSelect("v.body", "body")
      .where("i.kind IN (:...kinds)", { kinds: query.kinds }).andWhere("strpos(v.body, :needle) > 0", { needle: query.needle })
      .getRawMany<LinkingVersionRow>();
    return { key, usedBy: usedByFrom(key, rows) };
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
      // An item that links others is checked against the workspace, drafts included: only the keys it links are read.
      const links = linkedKeys(item);
      const workspace = links.length
        ? (await tx.find(Items, { select: { key: true }, where: { key: In(links) } })).map(({ key }) => key)
        : undefined;
      const warnings = lintAuthoredItems([item], vocabulary?.item, workspace);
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
