import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { All, Controller, Inject, Req, Res, type LoggerService, type OnModuleDestroy } from "@nestjs/common";
import { ApiError } from "@std/core/authoring";
import type { Request, Response } from "express";
import { ApprovedStandardsService } from "../catalog/approved-standards.service.ts";
import { readJson, requestOrigin } from "../common/http.ts";
import { McpTokensService } from "./mcp-tokens.service.ts";
import { createStandardsServer } from "./standards-tools.ts";

export const MCP_LOGGER = Symbol("McpLogger");

@Controller("mcp")
export class McpController implements OnModuleDestroy {
  private readonly mcpHandler;
  private readonly handleMcp;

  constructor(
    approved: ApprovedStandardsService,
    private readonly tokens: McpTokensService,
    @Inject(MCP_LOGGER) logger: LoggerService,
  ) {
    this.mcpHandler = createMcpHandler(() => createStandardsServer(approved, logger));
    this.handleMcp = toNodeHandler({
      fetch: async (request, options) => {
        const { body, headers, status, statusText } = await this.mcpHandler.fetch(request, options);
        // Override the SDK's cache policy after it picks a transport, without consuming the stream.
        const responseHeaders = new Headers(headers);
        responseHeaders.set("Cache-Control", "no-store");
        return new globalThis.Response(body, { headers: responseHeaders, status, statusText });
      },
    });
  }

  onModuleDestroy() {
    return this.mcpHandler.close();
  }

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
    await this.handleMcp(req, res, body);
  }
}
