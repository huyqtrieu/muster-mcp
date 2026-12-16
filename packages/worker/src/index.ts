import { Hono } from "hono";
import { authenticate, demoAvailable, endSession, publicIdentity, startSession, type Actor } from "./auth.ts";
import { getChange, listChanges, reviewChange, submitChange } from "./changes.ts";
import { exportApproved } from "./approved.ts";
import { ApiError, checkMutation } from "./http.ts";
import { getItem, getItemVersion, getUsedBy, listItems, saveDraft } from "./items.ts";
import { listMembers, updateMember } from "./members.ts";

export type App = { Bindings: Env; Variables: { actor: Actor } };
const app = new Hono<App>();

app.onError((error, c) => {
  if (error instanceof ApiError) {
    return c.json({ error: error.code, detail: error.detail, diagnostics: error.diagnostics }, error.status);
  }
  // Neither request bodies nor binding exceptions are safe to echo.
  return c.json({ error: "internal_error" }, 500);
});
app.notFound((c) => c.json({ error: "not_found" }, 404));
app.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
});

app.use("/api/dev/session", (c, next) => {
  if (!demoAvailable(c.req.raw, c.env)) throw new ApiError(404, "not_found");
  checkMutation(c.req.raw);
  return next();
});
app.post("/api/dev/session", (c) => startSession(c.req.raw, c.env.DB));
app.delete("/api/dev/session", (c) => endSession(c.req.raw, c.env.DB));

app.use("/api/*", async (c, next) => {
  const actor = await authenticate(c.req.raw, c.env);
  if (!actor) {
    return c.json({ error: "unauthorized", devSignIn: demoAvailable(c.req.raw, c.env) }, 401);
  }
  if (c.req.method !== "GET" && c.req.method !== "HEAD") checkMutation(c.req.raw);
  c.set("actor", actor);
  return next();
});

app.get("/api/me", (c) => c.json({ ...publicIdentity(c.get("actor")), demo: true }));
app.get("/api/members", async (c) => c.json(await listMembers(c.env.DB, c.get("actor"))));
app.patch("/api/members/:email", async (c) => c.json(
  await updateMember(c.req.raw, c.env.DB, c.get("actor"), c.req.param("email")),
));
app.get("/api/items", async (c) => c.json(await listItems(c.env.DB, new URL(c.req.url).searchParams)));
app.get("/api/items/:key", async (c) => c.json(await getItem(c.env.DB, c.req.param("key").normalize("NFC"))));
app.get("/api/items/:key/used-by", async (c) => c.json(await getUsedBy(c.env.DB, c.req.param("key").normalize("NFC"))));
app.get("/api/items/:key/versions/:version", async (c) => c.json(
  await getItemVersion(c.env.DB, c.req.param("key").normalize("NFC"), c.req.param("version")),
));
app.put("/api/items/:key/draft", async (c) => c.json(
  await saveDraft(c.req.raw, c.env.DB, c.get("actor"), c.req.param("key").normalize("NFC")),
));
app.get("/api/standards/approved", async (c) => c.json(
  await exportApproved(c.env.DB, c.req.query("after")?.normalize("NFC") || undefined),
));
app.get("/api/changes", async (c) => c.json(await listChanges(c.env.DB, c.get("actor"), new URL(c.req.url).searchParams)));
app.get("/api/changes/:id", async (c) => c.json(await getChange(c.env.DB, c.req.param("id"))));
app.post("/api/changes", async (c) => {
  const { change, created } = await submitChange(c.req.raw, c.env.DB, c.get("actor"));
  return c.json(change, created ? 201 : 200);
});
app.post("/api/changes/:id/review", async (c) => c.json(
  await reviewChange(c.req.raw, c.env.DB, c.get("actor"), c.req.param("id")),
));

export default app;
