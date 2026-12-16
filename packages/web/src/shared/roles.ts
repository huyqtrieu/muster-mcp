import type { TeamRole } from "./api/authoring.ts";

/** The workspace roles in order of what they can do, each with its name and one line on what it adds. */
export const teamRoles = ["member", "maintainer", "admin"] as const satisfies readonly TeamRole[];

export const roleNames: Record<TeamRole, string> = { member: "Member", maintainer: "Maintainer", admin: "Admin" };

export const roleAbilities: Record<TeamRole, string> = {
  member: "Draft standards and submit them for review.",
  maintainer: "Draft standards and review teammates’ changes.",
  admin: "Review changes and manage team members.",
};
