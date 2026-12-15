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

/** A count with its noun, joined by a no-break space so the two never split across lines. */
export const plural = (count: number, one: string, many = `${one}s`): string => `${count}\xa0${count === 1 ? one : many}`;

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });


/** A short date for list rows: "Dec 15" this year, "Dec 15, 2025" otherwise. The full timestamp belongs in the title. */
export const listDate = (iso: string, now: Date = new Date(), locale?: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return visibleText(iso);
  const year = date.getFullYear() === now.getFullYear() ? undefined : "numeric";
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year }).format(date);
};

const days = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** A timestamp as a readable date and time; a calendar date ("2099-12-01") as that day, without a time or a time-zone shift. */
export const displayDate = (iso: string): string => {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(iso);
  if (day) {
    const date = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
    return Number.isNaN(date.getTime()) ? visibleText(iso) : days.format(date);
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? visibleText(iso) : dates.format(date);
};
