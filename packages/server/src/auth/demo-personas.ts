import type { Role } from "../members/member.entity.ts";

export const demoRoles = ["member", "maintainer", "admin"] as const satisfies readonly Role[];
