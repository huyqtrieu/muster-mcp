import { ApiError } from "@std/core/authoring";

export { ApiError };

export function checkMutation(request: Request) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) {
    throw new ApiError(403, "invalid_origin");
  }
  const mediaType = request.headers.get("Content-Type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") {
    throw new ApiError(415, "unsupported_media_type", "Send application/json.");
  }
}

export async function readJson(request: Request, limit: number, { allowEmpty = false } = {}): Promise<unknown> {
  const tooLarge = () => new ApiError(413, "body_too_large", `Limit the request to ${limit} bytes.`);
  if (Number(request.headers.get("Content-Length")) > limit) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) {
    if (allowEmpty) return undefined;
    throw new ApiError(400, "invalid_json");
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw tooLarge();
      chunks.push(decoder.decode(value, { stream: true }));
    }
    if (bytes === 0 && allowEmpty) return undefined;
    chunks.push(decoder.decode());
    return JSON.parse(chunks.join(""));
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "invalid_json");
  } finally {
    reader.releaseLock();
  }
}
