import { createHash, randomBytes } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { ApiError } from "@std/core/authoring";
import { addHours } from "date-fns";
import type { Request } from "express";
import { DataSource, IsNull, type EntityManager } from "typeorm";
import { z } from "zod";
import { readJson, requestOrigin } from "../common/http.ts";
import { APP_OPTIONS, type AppOptions } from "../config.ts";
import { Members, type Identity } from "../members/member.entity.ts";
import { identity, type Actor } from "./actor.ts";
import { demoRoles } from "./demo-personas.ts";
import { Sessions } from "./session.entity.ts";

const signInBody = z.strictObject({ persona: z.enum(demoRoles) });
const cookieName = "std_nest_authoring_dev";
const sessionHours = 8;
const sessionSeconds = sessionHours * 60 * 60;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

const sessionHash = (request: Request) => {
  const pairs = request.headers.cookie?.split(";").map((pair) => pair.trim()) ?? [];
  const matching = pairs.filter((pair) => pair.startsWith(`${cookieName}=`));
  const token = matching[0]?.slice(cookieName.length + 1);
  return matching.length === 1 && token && /^[a-f0-9]{64}$/u.test(token) ? hash(token) : undefined;
};

const sessionCookie = (request: Request, token: string, age: number) => {
  const secure = request.protocol === "https" ? "; Secure" : "";
  return `${cookieName}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;
};

@Injectable()
export class AuthService {
  constructor(private readonly db: DataSource, @Inject(APP_OPTIONS) private readonly options: Pick<AppOptions, "demo">) {}

  demoAvailable(req: Request) {
    return this.options.demo && requestOrigin(req) !== undefined;
  }

  async authenticate(req: Request): Promise<Actor | null> {
    const key = this.demoAvailable(req) ? sessionHash(req) : undefined;
    if (!key) return null;
    const member = await this.db.getRepository(Members).createQueryBuilder("m")
      .innerJoin(Sessions.options.name, "s", "s.email = m.email")
      .select("m.email", "email").addSelect("m.role", "role")
      .where("s.hash = :key AND s.revokedAt IS NULL AND s.expiresAt > CURRENT_TIMESTAMP AND NOT m.disabled", { key })
      .getRawOne<Identity>();
    return member ? { ...member, sessionHash: key } : null;
  }

  async start(req: Request) {
    const parsed = signInBody.safeParse(await readJson(req, 1024));
    if (!parsed.success) throw new ApiError(422, "invalid_persona", "Select a local demo persona.");
    const email = `${parsed.data.persona}@example.test`;
    const token = randomBytes(32).toString("hex");
    const actor = await this.db.transaction(async (tx) => {
      const member = await tx.findOne(Members, {
        where: { email }, lock: { mode: "pessimistic_read" },
      });
      if (!member || member.disabled) throw new ApiError(401, "unauthorized");
      await tx.insert(Sessions, {
        hash: hash(token), email, expiresAt: addHours(Date.now(), sessionHours), revokedAt: null,
      });
      return identity(member);
    });
    return { actor, cookie: sessionCookie(req, token, sessionSeconds) };
  }

  async end(req: Request) {
    await readJson(req, 1024, true);
    const key = sessionHash(req);
    if (key) await this.db.manager.update(Sessions, { hash: key, revokedAt: IsNull() }, { revokedAt: new Date() });
    return sessionCookie(req, "", 0);
  }

  mutate<T>(actor: Actor, write: (tx: EntityManager) => Promise<T>, memberLock: "pessimistic_read" | "pessimistic_write" = "pessimistic_read") {
    return this.db.transaction(async (tx) => {
      // Membership changes and sign-out conflict with these locks until the write commits.
      const member = await tx.findOne(Members, { where: { email: actor.email }, lock: { mode: memberLock } });
      const session = await tx.findOne(Sessions, {
        where: { hash: actor.sessionHash, email: actor.email }, lock: { mode: "pessimistic_read" },
      });
      if (member?.role !== actor.role || member.disabled || !session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
        throw new ApiError(403, "forbidden");
      }
      return write(tx);
    });
  }
}
