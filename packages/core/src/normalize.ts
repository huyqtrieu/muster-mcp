export function normalizeText(value: string): string {
  return value.normalize("NFC").replace(/\r\n?/gu, "\n").split("\n")
    // Trim Unicode whitespace, not format characters such as BOM that lint must see.
    .map((line) => {
      let end = line.length;
      while (end > 0 && /\p{White_Space}/u.test(line[end - 1]!)) end--;
      return line.slice(0, end);
    }).join("\n");
}

export function normalizeKeyword(value: string): string {
  return normalizeText(value).toLowerCase().normalize("NFC");
}
