import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { ApiError } from "@std/core/authoring";
import { addHours } from "date-fns";
import { DataSource, IsNull, MoreThan } from "typeorm";
import { z } from "zod";
import { requireAdmin, type Actor } from "../auth/actor.ts";
import { AuthService } from "../auth/auth.service.ts";
import { Audits } from "../database/audit.entity.ts";
import { Members } from "../members/member.entity.ts";
import { McpCredentials, type McpToken } from "./mcp-token.entity.ts";

const activeLimit = 3;
const lifetimeHours = 90 * 24;
const tokenRequest = z.strictObject({
  name: z.string().trim().min(1).max(64).regex(/^[^\u0000-\u001f\u007f]+$/u),
  recipientEmail: z.email().max(254).transform((email) => email.toLowerCase()),
});
const uuid = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const credential = new RegExp(`^Bearer (std_mcp_(${uuid})_[A-Za-z0-9_-]{43})$`, "iu");
const hash = (secret: string) => createHash("sha256").update(secret).digest();

const metadata = ({ id, email, name, createdAt, expiresAt }: Pick<McpToken, "id" | "email" | "name" | "createdAt" | "expiresAt">) => {
  return {
    id, name, recipientEmail: email, prefix: `std_mcp_${id.slice(0, 8)}`,
    createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString(),
  };
};

@Injectable()
export class McpTokensService {
  constructor(private readonly db: DataSource, private readonly auth: AuthService) {}

  async list(actor: Actor) {
    const rows = await this.db.manager.find(McpCredentials, {
      select: { id: true, email: true, name: true, createdAt: true, expiresAt: true },
      where: { ...(actor.role === "admin" ? {} : { email: actor.email }), revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      order: { createdAt: "DESC" },
    });
    return { tokens: rows.map(metadata) };
  }

  async issue(actor: Actor, raw: unknown) {
    requireAdmin(actor);
    const parsed = tokenRequest.safeParse(raw);
    if (!parsed.success) throw new ApiError(422, "invalid_token_request", "Select a recipient and enter a token name between 1 and 64 characters.");
    const { recipientEmail: email, name } = parsed.data;
    return this.auth.mutate(actor, async (tx) => {
      const recipient = await tx.findOne(Members, {
        where: { email, disabled: false }, lock: { mode: "pessimistic_write" },
      });
      if (!recipient) throw new ApiError(404, "recipient_unavailable", "Select an active member.");
      const createdAt = new Date();
      const active = await tx.countBy(McpCredentials, { email, revokedAt: IsNull(), expiresAt: MoreThan(createdAt) });
      if (active >= activeLimit) throw new ApiError(409, "mcp_token_limit", "This member already has three active tokens.");
      const id = randomUUID();
      const secret = `std_mcp_${id}_${randomBytes(32).toString("base64url")}`;
      const row = {
        id, email, name, hash: hash(secret).toString("hex"),
        createdAt, expiresAt: addHours(createdAt, lifetimeHours), revokedAt: null,
      };
      await tx.insert(McpCredentials, row);
      await tx.insert(Audits, { ts: createdAt, actor: actor.email, action: "mcp_token_issued", object: id, detail: { recipientEmail: email } });
      return { secret, token: metadata(row) };
    }, email === actor.email ? "pessimistic_write" : "pessimistic_read");
  }

  async revoke(actor: Actor, id: string) {
    requireAdmin(actor);
    if (!z.uuid().safeParse(id).success) throw new ApiError(404, "not_found");
    await this.auth.mutate(actor, async (tx) => {
      const where = { id };
      const now = new Date();
      const result = await tx.update(McpCredentials, { ...where, revokedAt: IsNull() }, { revokedAt: now });
      if (result.affected) {
        await tx.insert(Audits, { ts: now, actor: actor.email, action: "mcp_token_revoked", object: id, detail: {} });
      } else if (!await tx.existsBy(McpCredentials, where)) throw new ApiError(404, "not_found");
    });
  }

  async authorize(header: string | undefined) {
    const [, secret, id] = credential.exec(header ?? "") ?? [];
    if (!secret || !id) return false;
    const row = await this.db.getRepository(McpCredentials).createQueryBuilder("t")
      .innerJoin(Members.options.name, "m", "m.email = t.email")
      .select("t.hash", "hash")
      .where("t.id = :id AND t.revokedAt IS NULL AND t.expiresAt > CURRENT_TIMESTAMP AND NOT m.disabled", { id })
      .getRawOne<{ hash: string }>();
    return row !== undefined && timingSafeEqual(hash(secret), Buffer.from(row.hash, "hex"));
  }
}
