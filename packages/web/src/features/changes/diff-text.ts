import { alignSequence } from "./diff-alignment.ts";

type Span = { text: string; changed: boolean };

// Keep each word's trailing space with it so shared spaces don't align otherwise unrelated words.
const tokens = (text: string) => text.match(/\S+[ \t]*|\s+/gu) ?? [];

export const compareText = (previous: string, proposed: string) => {
  const left = tokens(previous);
  const right = tokens(proposed);
  const limit = Math.min(left.length, right.length);
  let head = 0;
  while (head < limit && left[head] === right[head]) head++;
  let tail = 0;
  while (tail < limit - head && left[left.length - 1 - tail] === right[right.length - 1 - tail]) tail++;
  const before = left.slice(head, left.length - tail);
  const after = right.slice(head, right.length - tail);
  const spans = { before: [] as Span[], after: [] as Span[] };

  const append = (side: Span[], text: string, changed: boolean) => {
    if (!text) return;
    const last = side.at(-1);
    if (last?.changed === changed) last.text += text;
    else side.push({ text, changed });
  };
  const common = (text: string) => {
    append(spans.before, text, false);
    append(spans.after, text, false);
  };
  common(left.slice(0, head).join(""));

  let i = 0;
  let j = 0;
  // When bounded alignment is skipped, leave the entire changed middle visible.
  for (const [nextBefore, nextAfter] of alignSequence(before, after, "before") ?? []) {
    append(spans.before, before.slice(i, nextBefore).join(""), true);
    append(spans.after, after.slice(j, nextAfter).join(""), true);
    common(before[nextBefore]!);
    i = nextBefore + 1;
    j = nextAfter + 1;
  }
  append(spans.before, before.slice(i).join(""), true);
  append(spans.after, after.slice(j).join(""), true);
  if (tail) common(left.slice(-tail).join(""));
  return spans;
};
