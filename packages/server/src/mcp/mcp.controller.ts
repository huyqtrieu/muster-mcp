import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { All, Controller, Inject, Req, Res, type LoggerService } from "@nestjs/common";
import { classificationFields } from "@std/core";
import { ApiError, itemKey, itemKinds } from "@std/core/authoring";
import type { Request, Response } from "express";
import { ApprovedStandardsService } from "../catalog/approved-standards.service.ts";
import { readJson, requestOrigin } from "../common/http.ts";
import { McpTokensService } from "./mcp-tokens.service.ts";

const annotations = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };
export const MCP_LOGGER = Symbol("McpLogger");

const result = (data: Record<string, unknown>) => {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data };
};

@Controller("mcp")
export class McpController {
  constructor(
    private readonly approved: ApprovedStandardsService,
    private readonly tokens: McpTokensService,
    @Inject(MCP_LOGGER) private readonly logger: LoggerService,
  ) {}

  @All()
  async handle(@Req() req: Request, @Res() res: Response) {
    res.setHeader("Cache-Control", "no-store");
    const origin = requestOrigin(req);
    if (!origin || (req.headers.origin !== undefined && req.headers.origin !== origin)) {
      throw new ApiError(403, "invalid_origin");
    }
    if (!await this.tokens.authorize(req.headers.authorization)) {
      res.setHeader("WWW-Authenticate", "Bearer");
      throw new ApiError(401, "unauthorized");
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      res.status(405).end();
      return;
    }
    if (req.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
      throw new ApiError(415, "unsupported_media_type", "Send application/json.");
    }
    const body = await readJson(req, 32 * 1024);
    const server = this.standardsServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } finally {
      await server.close();
    }
  }

  private async readTool(tool: "list_standards" | "get_standard", read: () => Promise<CallToolResult>): Promise<CallToolResult> {
    try {
      return await read();
    } catch {
      this.logger.error({ event: "mcp.tool_failed", tool });
      return { content: [{ type: "text", text: "Approved Standards could not be read." }], isError: true };
    }
  }

  private standardsServer() {
    const server = new McpServer({ name: "muster", version: "1.0.0" });
    server.registerTool("list_standards", {
      description: "Search approved Standards by kind, stacks, roles, or tags. Any value within a group matches, and every supplied group must match. These are discovery labels, not Rule applicability. Use next as after with the same filters.",
      inputSchema: { kind: itemKinds.optional(), after: itemKey.optional(), ...classificationFields },
      annotations,
    }, ({ kind, after, ...filters }) => this.readTool("list_standards", async () => result(await this.approved.list(kind, after, filters))));
    server.registerTool("get_standard", {
      description: "Read the current approved version of one Standard by its exact kind:id key.",
      inputSchema: { key: itemKey },
      annotations,
    }, ({ key }) => this.readTool("get_standard", async () => {
      const standard = await this.approved.get(key);
      if (!standard) return { content: [{ type: "text", text: "No approved Standard matches that key." }], isError: true };
      return result(standard);
    }));
    return server;
  }
}
