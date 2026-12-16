import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { classificationFacets, classificationValue, type AuthoredItem } from "@std/core";
import { itemKey, keyFor, lintAuthoredItems, parseItem, versionContent } from "@std/core/authoring";
import type { DataSource } from "typeorm";
import { z } from "zod";
import { Versions } from "../catalog/item-version.entity.ts";
import { Items } from "../catalog/item.entity.ts";
import { ChangeItems } from "../changes/change-item.entity.ts";
import { Changes } from "../changes/change.entity.ts";
import { ClassificationLabels } from "../classification/classification-label.entity.ts";
import { Audits } from "./audit.entity.ts";

const fixtures = z.strictObject({
  /** Tech stack and other labels the preview registers, so the items below can carry them. */
  labels: z.array(z.strictObject({ facet: z.enum(classificationFacets), value: classificationValue })).default([]),
  items: z.array(z.unknown()).min(1),
  actions: z.array(z.discriminatedUnion("type", [
    z.strictObject({
      type: z.literal("change"), title: z.string().min(1).max(200), keys: z.array(itemKey).min(1).max(50),
      status: z.enum(["approved", "open", "rejected"]), note: z.string().max(2000).optional(),
    }),
    z.strictObject({ type: z.literal("revise-rule"), key: itemKey, body: z.string() }),
  ])),
});
const author = "member@example.test";
const reviewer = "maintainer@example.test";
type Draft = { item: AuthoredItem; version: number; approved: number | null };

export const seedPreview = async (db: DataSource) => {
  const file = new URL("../../../../fixtures/authoring-preview.json", import.meta.url);
  const dataset = fixtures.parse(JSON.parse(await readFile(file, "utf8")));

  return db.transaction(async (tx) => {
    const table = (metadata: ReturnType<DataSource["getMetadata"]>) =>
      [metadata.schema, metadata.tableName].filter((part) => part !== undefined).map((part) => db.driver.escape(part)).join(".");
    // Keep the empty check and every fixture write atomic, including when setup runs concurrently.
    await tx.query(`LOCK TABLE ${table(db.getMetadata(Items))}, ${table(db.getMetadata(Changes))} IN SHARE ROW EXCLUSIVE MODE`);
    if (await tx.exists(Items) || await tx.exists(Changes)) return false;

    const drafts = new Map<string, Draft>();
    const save = async (item: AuthoredItem, previous?: Draft) => {
      lintAuthoredItems([item]);
      const key = keyFor(item);
      const version = (previous?.version ?? 0) + 1;
      if (!previous) await tx.insert(Items, { key, kind: item.kind, id: item.id, draftVersion: null, approvedVersion: null });
      await tx.insert(Versions, { ...await versionContent(item), itemKey: key, version, author, createdAt: new Date() });
      await tx.update(Items, { key }, { draftVersion: version });
      drafts.set(key, { item, version, approved: previous?.approved ?? null });
    };

    if (dataset.labels.length) await tx.insert(ClassificationLabels, dataset.labels);
    for (const raw of dataset.items) await save(parseItem(raw));
    for (const action of dataset.actions) {
      if (action.type === "revise-rule") {
        const draft = drafts.get(action.key);
        if (draft?.item.kind !== "rule") throw new Error("Demo revision does not name a seeded Rule.");
        await save(parseItem({ ...draft.item, body: action.body }), draft);
        continue;
      };

      const { status, title, note, keys } = action;
      const id = randomUUID();
      const createdAt = new Date();
      const closed = status !== "open";
      await tx.insert(Changes, {
        id, title, status, author, reviewer: closed ? reviewer : null,
        note: closed ? note ?? null : null, createdAt, reviewedAt: closed ? createdAt : null,
      });
      await tx.insert(ChangeItems, keys.map((key, position) => {
        const draft = drafts.get(key);
        if (!draft || draft.approved === draft.version) throw new Error("Demo Change must select a pending draft.");
        return { changeId: id, itemKey: key, position, beforeVersion: draft.approved, toVersion: draft.version };
      }));
      if (status === "approved") {
        for (const key of keys) {
          const draft = drafts.get(key);
          if (!draft) throw new Error("Missing demo draft.");
          await tx.update(Items, { key }, { approvedVersion: draft.version });
          draft.approved = draft.version;
        }
      }
      if (closed) {
        await tx.insert(Audits, { ts: createdAt, actor: reviewer, action: "change_reviewed", object: id, detail: { status } });
      }
    }
    return true;
  });
}
