import type { EntityManager } from "typeorm";
import { Items } from "../catalog/item.entity.ts";
import { ChangeItems } from "./change-item.entity.ts";
import { Changes } from "./change.entity.ts";

export function liveReviewItems(db: EntityManager) {
  return db.getRepository(ChangeItems).createQueryBuilder("ci")
    .innerJoin(Changes.options.name, "c", "c.id = ci.changeId")
    .where("c.status = 'open'")
    .andWhere((query) => {
      const stale = query.subQuery().select("1").from(ChangeItems, "basis")
        .innerJoin(Items.options.name, "currentItem", "currentItem.key = basis.itemKey")
        .where("basis.changeId = c.id")
        .andWhere("currentItem.approvedVersion IS DISTINCT FROM basis.beforeVersion")
        .getQuery();
      return `NOT EXISTS ${stale}`;
    });
}
