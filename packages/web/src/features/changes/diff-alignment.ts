export function alignSequence<T>(
  before: readonly T[], after: readonly T[], skipOnTie: "before" | "after",
): [number, number][] | undefined {
  if (!before.length || !after.length) return [];
  if (before.length * after.length > 40_000) return undefined;

  const stride = after.length + 1;
  const lengths = new Uint16Array((before.length + 1) * stride);
  const length = (i: number, j: number) => lengths[i * stride + j]!;
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      lengths[i * stride + j] = before[i] === after[j]
        ? 1 + length(i + 1, j + 1)
        : Math.max(length(i + 1, j), length(i, j + 1));
    }
  }

  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < before.length && j < after.length;) {
    if (before[i] === after[j]) {
      pairs.push([i++, j++]);
    } else {
      const skipBefore = length(i + 1, j);
      const skipAfter = length(i, j + 1);
      if (skipBefore > skipAfter || (skipBefore === skipAfter && skipOnTie === "before")) i++;
      else j++;
    }
  }
  return pairs;
}
