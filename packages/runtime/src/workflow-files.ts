import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { dirname, join, parse, resolve, sep } from "node:path";
import { z } from "zod";
import { isRelativePath } from "../../core/src/path.ts";
import { errorCode } from "./fs.ts";

export const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
export const digest = z.string().regex(/^[0-9a-f]{64}$/u);
export const pathInRoot = z.string().refine((p) => isRelativePath(p) && !/[\uD800-\uDFFF]/u.test(p), "unsafe relative path");
export const text = z.string().refine((value) => value.trim().length > 0, "expected non-blank text");
export const artifact = z.strictObject({ path: pathInRoot, sha256: digest });
export type Artifact = z.infer<typeof artifact>;

export function localPath(path: string): string {
  if (!path.trim() || path.split(/[\\/]/u).includes("..") || /[\u0000-\u001f\u007f]/u.test(path)) {
    throw new Error(`Unsafe local path: ${JSON.stringify(path)}.`);
  }
  return resolve(path);
}

async function requireKind(path: string, directory: boolean, label: string) {
  const info = await lstat(path).catch((error: unknown) => {
    if (errorCode(error) === "ENOENT") throw new Error(`${label}: missing ${JSON.stringify(path)}.`);
    throw error;
  });
  if (!(directory ? info.isDirectory() : info.isFile())) {
    throw new Error(`${label}: expected a ${directory ? "directory" : "regular file"}, not a symlink or special entry: ${JSON.stringify(path)}.`);
  }
}

export async function directory(path: string, label: string) {
  const { root } = parse(path);
  let current = root;
  for (const part of path.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, part);
    await requireKind(current, true, label);
  }
}

export async function readLocalFile(path: string, label: string): Promise<Buffer> {
  await directory(dirname(path), label);
  await requireKind(path, false, label);
  return readFile(path);
}

export async function readArtifact(root: string, ref: Artifact): Promise<Buffer> {
  const bytes = await readLocalFile(join(root, pathInRoot.parse(ref.path)), ref.path);
  if (sha256(bytes) !== ref.sha256) throw new Error(`${ref.path}: digest mismatch; restore or regenerate the artifact.`);
  return bytes;
}

export function fromJson<T>(bytes: Buffer, schema: z.ZodType<T>, label: string): T {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new Error(`${label}: expected UTF-8 JSON.`);
  }
  const result = schema.safeParse(value);
  if (!result.success) {
    const { path, code } = result.error.issues[0]!;
    throw new Error(`${label}: invalid ${path.join(".") || "record"} (${code}).`);
  }
  return result.data;
}

export const toJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
