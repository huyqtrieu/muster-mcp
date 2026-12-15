import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { AuthoredItem } from "@std/core";
import { ApiError, countChanges, itemKey, parseChangeQuery } from "@std/core/authoring";
import { DataSource, type EntityManager, type SelectQueryBuilder } from "typeorm";
import { z } from "zod";
import type { Actor } from "../auth/actor.ts";
import { AuthService } from "../auth/auth.service.ts";
import { Versions } from "../catalog/item-version.entity.ts";
import { Items } from "../catalog/item.entity.ts";
import { Audits } from "../database/audit.entity.ts";
import { ChangeItems, type ChangeItem } from "./change-item.entity.ts";
import { Changes, type Change } from "./change.entity.ts";
import { liveReviewItems } from "./live-review.ts";

const submitBody = z.strictObject({
  title: z.string().trim().min(1).max(200).refine((value) => !value.includes("\0")),
  items: z.array(z.strictObject({ key: itemKey, etag: z.string().min(1).max(128) })).min(1).max(50),
});
const reviewBody = z.strictObject({
  decision: z.enum(["approve", "reject"]),
  note: z.string().max(2000).refine((value) => !value.includes("\0")).optional(),
});
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

type ChangeSummary = Change;
type DetailRow = { key: string; version: number; beforeVersion: number | null; before: string | null; after: string };
const summary = ({ id, title, status, author, reviewer, note, createdAt, reviewedAt }: ChangeSummary) =>
  ({ id, title, status, author, reviewer, note, createdAt: createdAt.toISOString(), reviewedAt: reviewedAt?.toISOString() ?? null });
const staleDraft = () => new ApiError(412, "draft_conflict", "Reload the selected drafts.");

const lockItems = async (tx: EntityManager, keys: string[]) => {
  const rows = await tx.getRepository(Items).createQueryBuilder("i")
    .where("i.key IN (:...keys)", { keys }).orderBy("i.key").setLock("pessimistic_write").getMany();
  return new Map(rows.map((item) => [item.key, item]));
};

const detailRows = (query: SelectQueryBuilder<Change>, itemJoin = "ci.changeId = c.id") =>
  query.leftJoin(ChangeItems.options.name, "ci", itemJoin)
    .leftJoin(Versions.options.name, "av", "av.itemKey = ci.itemKey AND av.version = ci.toVersion")
    .leftJoin(Versions.options.name, "bv", "bv.itemKey = ci.itemKey AND bv.version = ci.beforeVersion")
    .select("ci.itemKey", "key").addSelect("ci.toVersion", "version").addSelect("ci.beforeVersion", "beforeVersion")
    .addSelect("bv.body", "before").addSelect("av.body", "after")
    .orderBy("ci.position");

const changeDetail = (change: ChangeSummary, rows: DetailRow[]) => ({
  ...summary(change),
  items: rows.map(({ key, version, beforeVersion, before, after }) => ({
    key, version, beforeVersion, before: before === null ? null : JSON.parse(before) as AuthoredItem, after: JSON.parse(after) as AuthoredItem,
  })),
});

const detail = async (db: EntityManager, change: Change) => {
  const rows = await detailRows(db.getRepository(Changes).createQueryBuilder("c"))
    .where("c.id = :id AND av.version IS NOT NULL", { id: change.id }).getRawMany<DetailRow>();
  return changeDetail(change, rows);
};

@Injectable()
export class ChangesService {
  constructor(private readonly db: DataSource, private readonly auth: AuthService) {}

  async list(actor: Actor, query: URLSearchParams) {
    const { limit, offset, status, mine, paged } = parseChangeQuery(query);
    // The unpaged list stays newest first. A paged list of every status leads with the open Changes, which need action,
    // and the open list itself is a review queue, so it starts with the oldest.
    const direction = status === "open" ? "ASC" : "DESC";
    const ordered = this.db.getRepository(Changes).createQueryBuilder("c");
    if (paged && !status) ordered.orderBy("CASE WHEN c.status = 'open' THEN 0 ELSE 1 END", "ASC");
    ordered.addOrderBy("c.createdAt", direction).addOrderBy("c.id", direction);
    if (status) ordered.andWhere("c.status = :status", { status });
    if (mine) ordered.andWhere("c.author = :me", { me: actor.email });
    if (limit !== undefined) ordered.take(limit).skip(offset);
    const changes = await ordered.getMany();
    if (!paged) return { changes: changes.map(summary) };
    const grouped = this.db.getRepository(Changes).createQueryBuilder("c")
      .select("c.status", "status").addSelect("COUNT(*)", "n").groupBy("c.status");
    if (mine) grouped.where("c.author = :me", { me: actor.email });
    const counts = countChanges(await grouped.getRawMany<{ status: string; n: string }>());
    return { changes: changes.map(summary), total: status ? counts[status] : counts.all, counts };
  }

  async get(id: string) {
    const change = uuid.test(id) ? await this.db.manager.findOneBy(Changes, { id }) : null;
    if (!change) throw new ApiError(404, "not_found");
    return detail(this.db.manager, change);
  }

  async submit(actor: Actor, raw: unknown) {
    const parsed = submitBody.safeParse(raw);
    if (!parsed.success) throw new ApiError(422, "invalid_change", "Provide a title and up to 50 draft selections.");
    const { items, title } = parsed.data;
    const keys = items.map(({ key }) => key);
    if (new Set(keys).size !== keys.length) throw new ApiError(422, "duplicate_item", "Select each item only once.");
    if (keys.some((key) => key.includes("\0"))) throw staleDraft();
    return this.auth.mutate(actor, async (tx) => {
      const current = await lockItems(tx, keys);
      const change: Change = {
        id: randomUUID(), title, status: "open", author: actor.email, reviewer: null,
        note: null, createdAt: new Date(), reviewedAt: null,
      };
      const selected: ChangeItem[] = [];
      let foreign = false;
      let approved = false;
      for (const [position, { key, etag }] of items.entries()) {
        const item = current.get(key);
        if (item?.draftVersion == null) throw staleDraft();
        const draft = await tx.findOneBy(Versions, { itemKey: key, version: item.draftVersion });
        if (draft?.etag !== etag) throw staleDraft();
        foreign ||= draft.author !== actor.email;
        approved ||= item.draftVersion === item.approvedVersion;
        selected.push({
          changeId: change.id, itemKey: key, position, beforeVersion: item.approvedVersion, toVersion: item.draftVersion,
        });
      }
      if (foreign) throw new ApiError(403, "forbidden", "Only the author of a draft can submit it.");
      if (approved) throw new ApiError(409, "already_approved", "Select a draft that is not already approved.");

      // Saves, approvals, and submissions touching these items serialize on the same item locks.
      const matches = liveReviewItems(tx)
        .innerJoin(Items.options.name, "selected", "selected.key = ci.itemKey AND selected.draftVersion = ci.toVersion")
        .andWhere("ci.itemKey IN (:...keys)", { keys })
        .select("c.id", "id").groupBy("c.id");
      const total = matches.subQuery().select("COUNT(*)").from(ChangeItems, "whole")
        .where("whole.changeId = c.id").getQuery();
      const bestMatch = matches.addSelect(`COUNT(*) = :size AND COUNT(*) = ${total}`, "exact")
        .setParameter("size", keys.length)
        .orderBy("exact", "DESC").addOrderBy("c.createdAt", "ASC").addOrderBy("c.id", "ASC")
        .limit(1);
      // Rejection need not lock the selected items. Read the match and its detail in one
      // statement snapshot rather than locking a Change after taking the item locks.
      const winner = tx.getRepository(Changes).createQueryBuilder("c")
        .innerJoin(`(${bestMatch.getQuery()})`, "live", "live.id = c.id")
        .setParameters(bestMatch.getParameters());
      const rows = await detailRows(winner, "live.exact AND ci.changeId = c.id")
        .addSelect("live.exact", "exact")
        .addSelect("c.id", "id").addSelect("c.title", "title").addSelect("c.status", "status")
        .addSelect("c.author", "author").addSelect("c.reviewer", "reviewer")
        .addSelect("c.note", "note").addSelect("c.createdAt", "createdAt").addSelect("c.reviewedAt", "reviewedAt")
        .getRawMany<ChangeSummary & DetailRow & { exact: boolean }>();
      if (rows[0]) {
        if (!rows[0].exact) throw new ApiError(409, "draft_already_in_review", "Reload the item to find its open Change.");
        return { change: changeDetail(rows[0], rows), created: false };
      }

      await tx.insert(Changes, change);
      await tx.insert(ChangeItems, selected);
      return { change: await detail(tx, change), created: true };
    });
  }

  async review(actor: Actor, id: string, raw: unknown) {
    if (actor.role === "member") throw new ApiError(403, "forbidden");
    const parsed = reviewBody.safeParse(raw);
    if (!parsed.success) throw new ApiError(422, "invalid_review", "Provide a decision and optional note.");
    if (!uuid.test(id)) throw new ApiError(404, "not_found");
    const { decision, note } = parsed.data;
    return this.auth.mutate(actor, async (tx) => {
      const change = await tx.findOne(Changes, { where: { id }, lock: { mode: "pessimistic_write" } });
      if (!change) throw new ApiError(404, "not_found");
      if (change.author === actor.email) throw new ApiError(403, "forbidden", "The author cannot review their own Change.");
      if (change.status !== "open") throw new ApiError(409, "change_closed", "This Change has already been reviewed.");

      if (decision === "approve") {
        const items = await tx.findBy(ChangeItems, { changeId: id });
        const locked = await lockItems(tx, items.map(({ itemKey }) => itemKey));
        if (items.some(({ itemKey, beforeVersion }) => locked.get(itemKey)?.approvedVersion !== beforeVersion)) {
          throw new ApiError(409, "stale_basis", "An approved item changed. Submit a new Change from the current basis.");
        }
        for (const { itemKey, toVersion } of items) {
          await tx.update(Items, { key: itemKey }, { approvedVersion: toVersion });
        }
      }
      const status = decision === "approve" ? "approved" : "rejected";
      const update = { status, reviewer: actor.email, note: note ?? null, reviewedAt: new Date() } as const;
      await tx.update(Changes, { id }, update);
      await tx.insert(Audits, { ts: update.reviewedAt, actor: actor.email, action: "change_reviewed", object: id, detail: { status } });
      return detail(tx, { ...change, ...update });
    });
  }
}
