import { Client, SdkHttpError, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { z } from "zod";
import { authoredItemSchema } from "../../core/src/index.ts";

const approvedEntry = z.object({
  key: z.string(), version: z.int().positive(), digest: z.string().regex(/^[0-9a-f]{12}$/u), item: authoredItemSchema,
});
const exportPage = z.object({
  items: z.array(approvedEntry), next: z.string().nullable(), catalog: z.string().regex(/^[0-9a-f]{64}$/u),
});
const attempts = 3;

/** One approved item as export_standards returns it. */
export type ApprovedEntry = z.infer<typeof approvedEntry>;

export interface Catalog {
  /** Every approved item from one catalog state, restarting when approvals move between pages. */
  exportAll(): Promise<{ items: ApprovedEntry[]; catalog: string }>;
  close(): Promise<void>;
}

/**
 * Connects to a Muster server's read-only MCP endpoint with a bearer token. SDK errors are replaced by plain messages
 * that name the server, never the token or the request.
 */
export async function openCatalog(server: URL, token: string): Promise<Catalog> {
  const { origin } = server;
  const refused = () => new Error("The Muster server refused MUSTER_MCP_TOKEN; issue a new token in Connect MCP.");
  const unexpected = (tool: string) => new Error(`${origin} sent an unexpected ${tool} response; pull needs a matching Muster server.`);
  const denied = (error: unknown) => error instanceof SdkHttpError && (error.status === 401 || error.status === 403);
  const client = new Client({ name: "std", version: "1.0.0" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", origin), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }));
  } catch (error) {
    await client.close().catch(() => {});
    if (denied(error)) throw refused();
    throw new Error(`${origin} has no Muster MCP endpoint; pull needs the Nest server (the Worker preview has no MCP).`);
  }

  async function call(tool: string, args: Record<string, string>) {
    try {
      return await client.callTool({ name: tool, arguments: args });
    } catch (error) {
      if (denied(error)) throw refused();
      throw new Error(`${origin} stopped answering ${tool}; try again.`);
    }
  }
  function read<T>(result: Awaited<ReturnType<typeof call>>, schema: z.ZodType<T>, tool: string): T {
    if (result.isError === true) throw new Error(`${origin} could not read approved Standards; try again.`);
    const parsed = schema.safeParse(result.structuredContent);
    if (!parsed.success) throw unexpected(tool);
    return parsed.data;
  }

  return {
    async exportAll() {
      for (let attempt = 0; attempt < attempts; attempt++) {
        const items: ApprovedEntry[] = [];
        let catalog: string | undefined;
        let after: string | undefined;
        for (;;) {
          const page = read(await call("export_standards", after === undefined ? {} : { after }), exportPage, "export_standards");
          catalog ??= page.catalog;
          if (page.catalog !== catalog) break;
          items.push(...page.items);
          if (page.next === null) return { items, catalog };
          // Keys page in order, so a cursor that does not move forward would never end.
          if (after !== undefined && page.next <= after) throw unexpected("export_standards");
          after = page.next;
        }
      }
      throw new Error("Approvals kept changing while pulling; try again.");
    },
    close: () => client.close(),
  };
}
