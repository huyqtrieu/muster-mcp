import { z } from "zod";

const databaseUrl = z.url({ protocol: /^postgres(?:ql)?$/ });
const options = z.strictObject({
  databaseUrl,
  demo: z.boolean(),
  mcp: z.boolean().default(false),
  schema: z.string().regex(/^[a-z][a-z0-9_]{0,62}$/).default("public"),
  webDirectory: z.string().optional(),
}).refine(({ demo, mcp }) => !mcp || demo);
export type AppOptions = z.input<typeof options>;
export const APP_OPTIONS = Symbol("AppOptions");

export const appOptions = (value: AppOptions) => {
  const parsed = options.safeParse(value);
  if (!parsed.success) throw new Error("Invalid authoring database or application configuration.");
  return parsed.data;
};

export const runtimeOptions = (env: NodeJS.ProcessEnv) => {
  const parsed = z.object({
    DATABASE_URL: databaseUrl,
    LOCAL_DEMO_AUTH: z.enum(["enabled", "disabled"]).default("disabled"),
    LOCAL_MCP: z.enum(["enabled", "disabled"]).default("disabled"),
    HOST: z.string().default("127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65535).default(8789),
    WEB_DIRECTORY: z.string().optional(),
  }).safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration: ${parsed.error.issues.map(({ path }) => path.join(".")).join(", ")}.`);
  };
  const { DATABASE_URL, LOCAL_DEMO_AUTH, LOCAL_MCP, HOST, PORT, WEB_DIRECTORY } = parsed.data;
  const demo = LOCAL_DEMO_AUTH === "enabled";
  const mcp = LOCAL_MCP === "enabled";
  if (mcp && !demo) throw new Error("Local MCP requires demo authentication.");
  const host = demo && HOST === "localhost" ? "127.0.0.1" : HOST;
  // Compose publishes this exact container listener on the host's loopback interface.
  const composePreview = env.STD_DOCKER_PREVIEW === "nest" && host === "0.0.0.0" && PORT === 8789;
  if (demo && host !== "127.0.0.1" && host !== "::1" && !composePreview) {
    throw new Error("Demo authentication requires a loopback listener or the loopback-published Docker preview.");
  }
  return { databaseUrl: DATABASE_URL, demo, mcp, host, port: PORT, webDirectory: WEB_DIRECTORY };
}
