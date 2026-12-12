import { Injectable } from "@nestjs/common";
import { ApiError } from "@std/core/authoring";
import { DataSource, IsNull, Not } from "typeorm";
import { z } from "zod";
import { requireAdmin, type Actor } from "../auth/actor.ts";
import { AuthService } from "../auth/auth.service.ts";
import { Sessions } from "../auth/session.entity.ts";
import { Audits } from "../database/audit.entity.ts";
import { McpCredentials } from "../mcp/mcp-token.entity.ts";
import { Members } from "./member.entity.ts";

const patchBody = z.strictObject({ role: z.enum(["member", "maintainer"]), disabled: z.boolean() });

@Injectable()
export class MembersService {
  constructor(private readonly db: DataSource, private readonly auth: AuthService) {}

  async list(actor: Actor) {
    requireAdmin(actor);
    return { members: await this.db.manager.find(Members, { order: { email: "ASC" } }) };
  }

  async update(actor: Actor, key: string, raw: unknown) {
    requireAdmin(actor);
    const parsed = patchBody.safeParse(raw);
    if (!parsed.success) throw new ApiError(422, "invalid_membership");
    if (key.includes("\0")) throw new ApiError(404, "not_found");
    const email = key.toLowerCase();
    return this.auth.mutate(actor, async (tx) => {
      const target = await tx.findOne(Members, {
        where: { email, role: Not("admin") }, lock: { mode: "pessimistic_write" },
      });
      if (!target) {
        if (await tx.existsBy(Members, { email })) throw new ApiError(403, "forbidden");
        throw new ApiError(404, "not_found");
      }
      const now = new Date();
      const { role, disabled } = parsed.data;
      await tx.update(Members, { email }, { role, disabled });
      await tx.insert(Audits, { ts: now, actor: actor.email, action: "member_updated", object: email, detail: { role, disabled } });
      if (disabled) {
        await tx.update(Sessions, { email, revokedAt: IsNull() }, { revokedAt: now });
        await tx.update(McpCredentials, { email, revokedAt: IsNull() }, { revokedAt: now });
      }
      return { email, role, disabled };
    });
  }
}
