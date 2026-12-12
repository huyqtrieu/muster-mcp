import type { Snapshot } from "./schema.ts";

function tokens(text: string): string[] {
  return text.normalize("NFC").toLowerCase().match(/[\p{L}\p{Nd}_]+/gu) ?? [];
}

export function matchTask(task: string, vocabulary: Snapshot["settings"]["tasks"], fallback?: string) {
  let length = 0;
  let end = 0;
  for (const point of task) {
    end += point.length;
    if (++length === 8000) break;
  }
  const words = tokens(task.slice(0, end));
  const positions = new Map<string, number[]>();
  for (const [index, word] of words.entries()) {
    const offsets = positions.get(word);
    if (offsets) offsets.push(index);
    else positions.set(word, [index]);
  }
  const matches = (keyword: string) => {
    const phrase = tokens(keyword);
    const offsets = positions.get(phrase[0] ?? "");
    return offsets !== undefined && (phrase.length === 1 ||
      offsets.some((start) => phrase.every((word, index) => words[start + index] === word)));
  };
  const tags = Object.keys(vocabulary).filter((tag) => vocabulary[tag]!.some(matches)).sort();
  if (!tags.length && fallback !== undefined) tags.push(fallback);
  return { tags, matches };
}
