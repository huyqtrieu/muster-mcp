import { z } from "zod";
import { activeActor, actorStatement, type Actor, type Identity } from "./auth.ts";
import { ApiError, readJson } from "./http.ts";

type MemberRow = Identity & { disabled: number };
const patchBody = z.strictObject({ role: z.enum(["member", "maintainer"]), disabled: z.boolean() });
const toMember = ({ email, role, disabled }: MemberRow) => ({ email, role, disabled: disabled === 1 });

function requireAdmin(actor: Actor) {
  if (actor.role !== "admin") throw new ApiError(403, "forbidden");
}

export async function listMembers(db: D1Database, actor: Actor) {
  requireAdmin(actor);
  const { results } = await db.prepare("SELECT email, role, disabled FROM member ORDER BY email").all<MemberRow>();
  return { members: results.map(toMember) };
}

export async function updateMember(request: Request, db: D1Database, actor: Actor, email: string) {
  requireAdmin(actor);
  const parsed = patchBody.safeParse(await readJson(request, 1024));
  if (!parsed.success) throw new ApiError(422, "invalid_membership");
  const { role, disabled } = parsed.data;
  const now = new Date();
  const [updated] = await db.batch<MemberRow>([
    actorStatement(db, actor, `
      UPDATE member SET role = ?5, disabled = ?6
      WHERE email = ?4 AND role != 'admin' AND ${activeActor}
      RETURNING email, role, disabled
    `, email, role, Number(disabled)),
    db.prepare(`
      INSERT INTO audit (ts, actor, action, object, detail)
      SELECT ?, ?, 'member_updated', email, ? FROM member WHERE email = ? AND changes() = 1
    `).bind(now.toISOString(), actor.email, JSON.stringify(parsed.data), email),
    db.prepare(`
      UPDATE dev_session SET revoked_at = ?
      WHERE email = (SELECT email FROM member WHERE email = ?) AND ? = 1 AND revoked_at IS NULL AND changes() = 1
    `).bind(now.getTime(), email, Number(disabled)),
  ]);
  const result = updated?.results[0];
  if (result) return toMember(result);
  const target = await db.prepare("SELECT role FROM member WHERE email = ?").bind(email).first<string>("role");
  if (target === null) throw new ApiError(404, "not_found");
  throw new ApiError(403, "forbidden");
}
