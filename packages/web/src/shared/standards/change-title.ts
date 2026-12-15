import type { AuthoredItem } from "@std/core";
import { itemTitle } from "./item-record.tsx";

/** A starting Change title: "Update …" when the item already has an approved version, otherwise "Add …". */
export const changeTitleFromLabel = (label: string, hasApproved: boolean) => `${hasApproved ? "Update" : "Add"} ${label}`;

export const changeTitleFor = (item: AuthoredItem, hasApproved: boolean) =>
  changeTitleFromLabel(itemTitle(item) ?? item.id, hasApproved);
