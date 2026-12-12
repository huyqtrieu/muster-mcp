export const refreshKitMetadata = async (input: unknown) => {
  if (!input || typeof input !== "object" || !("files" in input) || !Array.isArray(input.files)) {
    throw new Error("Use a JSON object with a files array.");
  }
  const files = await Promise.all(input.files.map(async (file: unknown, index) => {
    if (!file || typeof file !== "object" || !("body" in file) || typeof file.body !== "string") {
      throw new Error(`Use a text body for files.${index}.body.`);
    }
    if (/[\uD800-\uDFFF]/u.test(file.body)) throw new Error(`Use well-formed Unicode text in files.${index}.body.`);
    if (!crypto.subtle) throw new Error("File hashing needs a local or HTTPS connection.");
    const bytes = new TextEncoder().encode(file.body);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const sha256 = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return { ...file, bytes: bytes.byteLength, sha256 };
  }));
  return { ...input, files };
};
