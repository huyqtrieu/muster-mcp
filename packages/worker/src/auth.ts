import { z } from "zod";
import { hex, sha256 } from "./hash.ts";
import { ApiError, readJson } from "./http.ts";

const roles = z.enum(["member", "maintainer", "admin"]);
type AuthRole = z.infer<typeof roles>;
export type Identity = { email: string; role: AuthRole };
export type Actor = Identity & { sessionHash: string };
const signInBody = z.strictObject({ persona: roles });
const sessionName = "std_authoring_dev";
const sessionSeconds = 8 * 60 * 60;

export function demoAvailable(request: Request, env: Env) {
  if (env.LOCAL_DEMO_AUTH !== "enabled") return false;
  const { hostname } = new URL(request.url);
  const header = request.headers.get("Host");
  // Wrangler's local proxy may supply a different loopback port in Host.
  return (header === null || /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/iu.test(header))
    && (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]");
}

async function getSessionHash(request: Request) {
  const cookies = request.headers.get("Cookie")?.split(";").map((pair) => pair.trim()) ?? [];
  const matches = cookies.filter((pair) => pair.startsWith(`${sessionName}=`));
  const token = matches[0]?.slice(sessionName.length + 1);
  if (matches.length !== 1 || !token || !/^[a-f0-9]{64}$/u.test(token)) return null;
  return sha256(new TextEncoder().encode(token));
}

export async function authenticate(request: Request, env: Env): Promise<Actor | null> {
  if (!demoAvailable(request, env)) return null;
  const sessionHash = await getSessionHash(request);
  if (sessionHash === null) return null;
  const identity = await env.DB.prepare(`
    SELECT member.email, member.role
    FROM dev_session JOIN member USING (email)
    WHERE hash = ? AND revoked_at IS NULL AND expires_at > ? AND disabled = 0
  `).bind(sessionHash, Date.now()).first<Identity>();
  return identity && { ...identity, sessionHash };
}

export function publicIdentity({ email, role }: Identity): Identity {
  return { email, role };
}

// Mutations recheck the authenticated session and permission inside the write,
// so another request cannot revoke them between an auth read and a commit.
export const activeActor = `EXISTS (
  SELECT 1 FROM dev_session s JOIN member m USING (email)
  WHERE s.hash = ?1 AND m.email = ?2 AND m.role = ?3 AND m.disabled = 0
    AND s.revoked_at IS NULL AND s.expires_at > unixepoch('subsec') * 1000
)`;

export function actorStatement(db: D1Database, actor: Actor, sql: string, ...args: (string | number | null)[]) {
  return db.prepare(sql).bind(actor.sessionHash, actor.email, actor.role, ...args);
}

export async function startSession(request: Request, db: D1Database) {
  const parsed = signInBody.safeParse(await readJson(request, 1024));
  if (!parsed.success) throw new ApiError(422, "invalid_persona", "Select a local demo persona.");
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const sessionHash = await sha256(new TextEncoder().encode(token));
  const email = `${parsed.data.persona}@example.test`;
  const identity = await db.prepare(`
    INSERT INTO dev_session (hash, email, expires_at)
    SELECT ?1, email, ?2 FROM member WHERE email = ?3 AND disabled = 0
    RETURNING email, (SELECT role FROM member WHERE email = ?3) AS role
  `).bind(sessionHash, Date.now() + sessionSeconds * 1000, email).first<Identity>();
  if (!identity) throw new ApiError(401, "unauthorized");
  return Response.json(identity, { headers: { "Set-Cookie": sessionCookie(request, token, sessionSeconds) } });
}

export async function endSession(request: Request, db: D1Database) {
  await readJson(request, 1024, { allowEmpty: true });
  const hash = await getSessionHash(request);
  if (hash !== null) {
    await db.prepare("UPDATE dev_session SET revoked_at = ? WHERE hash = ? AND revoked_at IS NULL")
      .bind(Date.now(), hash).run();
  }
  return new Response(null, { status: 204, headers: { "Set-Cookie": sessionCookie(request, "", 0) } });
}

function sessionCookie(request: Request, token: string, maxAge: number) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${sessionName}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
