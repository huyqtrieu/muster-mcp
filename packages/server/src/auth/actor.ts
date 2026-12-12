import type { Request } from "express";
import { ApiError } from "@std/core/authoring";
import { pick } from "lodash-es";
import type { Identity } from "../members/member.entity.ts";

export type Actor = Identity & { sessionHash: string };
export type AuthenticatedRequest = Request & { actor?: Actor };
export const identity = (member: Identity): Identity => pick(member, ["email", "role"]);

export const requireAdmin = (actor: Actor) => {
  if (actor.role !== "admin") throw new ApiError(403, "forbidden");
};

export const currentActor = (req: AuthenticatedRequest) => {
  if (!req.actor) throw new Error("The controller requires ActorGuard.");
  return req.actor;
};
