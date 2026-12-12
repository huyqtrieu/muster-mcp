import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter, type LoggerService } from "@nestjs/common";
import { ApiError } from "@std/core/authoring";
import type { NextFunction, Request, Response } from "express";

export const requestOrigin = (request: Request) => {
  const host = request.headers.host;
  if (!host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/iu.test(host)) return undefined;
  return URL.parse(`${request.protocol}://${host}`)?.origin;
};

export const checkMutation = (request: Request) => {
  const origin = requestOrigin(request);
  if (!origin || request.headers.origin !== origin) throw new ApiError(403, "invalid_origin");
  if (request.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    throw new ApiError(415, "unsupported_media_type", "Send application/json.");
  }
};

export const readJson = async (request: Request, limit: number, allowEmpty = false): Promise<unknown> => {
  const tooLarge = () => new ApiError(413, "body_too_large", `Limit the request to ${limit} bytes.`);
  if (Number(request.headers["content-length"]) > limit) throw tooLarge();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const chunks: string[] = [];
  let bytes = 0;
  try {
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      if (!Buffer.isBuffer(chunk)) throw new Error("Expected raw request bytes.");
      bytes += chunk.length;
      if (bytes > limit) throw tooLarge();
      chunks.push(decoder.decode(chunk, { stream: true }));
    }
    if (allowEmpty && bytes === 0) return undefined;
    chunks.push(decoder.decode());
    return JSON.parse(chunks.join(""));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "invalid_json");
  }
};

export const requestLog = (logger: LoggerService) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const requestId = randomUUID();
    const started = performance.now();
    res.setHeader("X-Request-Id", requestId);
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.path === "/api" || req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
    res.once("finish", () => {
      const path: unknown = req.route?.path;
      const entry = {
        event: "http.request", requestId, method: req.method,
        route: typeof path === "string" ? path : "unmatched",
        status: res.statusCode, durationMs: Math.round(performance.now() - started),
      };
      if (res.statusCode >= 500) logger.error(entry);
      else logger.log(entry);
    });
    next();
  };
};

export class Unauthorized extends ApiError {
  constructor(readonly devSignIn: boolean) {
    super(401, "unauthorized");
  }
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) return;
    if (error instanceof ApiError) {
      response.status(error.status).json({
        error: error.code, detail: error.detail, diagnostics: error.diagnostics,
        ...(error instanceof Unauthorized ? { devSignIn: error.devSignIn } : {}),
      });
      return;
    }
    const status = error instanceof HttpException ? error.getStatus() : 500;
    const code = status === 404 ? "not_found" : status < 500 ? "bad_request" : "internal_error";
    response.status(status).json({ error: code });
  }
}
