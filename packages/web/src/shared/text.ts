// Escape invisible controls, including direction overrides, without hiding normal Unicode text.
export const visibleText = (text: string, multiline = false): string => {
  return text.replace(/[\p{Cc}\p{Cf}\p{Variation_Selector}\p{Default_Ignorable_Code_Point}\p{White_Space}]/gu, (character) => {
    if (character === " " || (multiline && character === "\n")) return character;
    return character.split("").map((unit) => `\\u${unit.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`).join("");
  });
};

export const jsonSource = (value: unknown): string => {
  return visibleText(JSON.stringify(value, null, 2) ?? "", true);
};

export const parseJson = (source: string): { value: unknown; error?: string } => {
  try {
    return { value: JSON.parse(source) as unknown };
  } catch (error) {
    return { value: undefined, error: error instanceof SyntaxError ? error.message : "Invalid JSON." };
  }
};

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export const displayDate = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? visibleText(iso) : dates.format(date);
};
