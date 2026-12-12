import { Injectable } from "@nestjs/common";
import { classificationFacets, classificationValue } from "@std/core";
import { ApiError } from "@std/core/authoring";
import { DataSource } from "typeorm";
import { z } from "zod";
import { requireAdmin, type Actor } from "../auth/actor.ts";
import { AuthService } from "../auth/auth.service.ts";
import { Audits } from "../database/audit.entity.ts";
import { ClassificationLabels } from "./classification-label.entity.ts";

const labelBody = z.strictObject({ facet: z.enum(classificationFacets), value: classificationValue });

@Injectable()
export class ClassificationService {
  constructor(private readonly db: DataSource, private readonly auth: AuthService) {}

  async list() {
    return { labels: await this.db.manager.find(ClassificationLabels, { order: { facet: "ASC", value: "ASC" } }) };
  }

  async add(actor: Actor, raw: unknown) {
    requireAdmin(actor);
    const parsed = labelBody.safeParse(raw);
    if (!parsed.success) throw new ApiError(422, "invalid_label", "Choose a group and enter a label of up to 64 characters.");
    const label = parsed.data;
    return this.auth.mutate(actor, async (tx) => {
      const inserted = await tx.createQueryBuilder().insert().into(ClassificationLabels)
        .values(label).orIgnore().returning("value").execute();
      if (inserted.raw.length === 0) throw new ApiError(409, "label_exists", "This label already exists in this group.");
      await tx.insert(Audits, {
        ts: new Date(), actor: actor.email, action: "classification_label_added",
        object: `${label.facet}:${label.value}`, detail: label,
      });
      return label;
    });
  }
}
