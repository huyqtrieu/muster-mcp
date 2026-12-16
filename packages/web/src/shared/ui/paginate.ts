export const pageSize = 10;

export type Paged<T> = { rows: T[]; page: number; pages: number; from: number; to: number; total: number };

/** One page of `rows`. The page is clamped to 1..pages, so a link past the end shows the last page. */
export const paginate = <T,>(rows: readonly T[], page: number, size = pageSize): Paged<T> => {
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
  const start = (current - 1) * size;
  const slice = rows.slice(start, start + size);
  return { rows: slice, page: current, pages, from: total === 0 ? 0 : start + 1, to: start + slice.length, total };
};

/** Page numbers to show: the first and last, the current page and its neighbours, with `null` where numbers are skipped. */
export const pageNumbers = (page: number, pages: number): (number | null)[] => {
  const wanted = [...new Set([1, page - 1, page, page + 1, pages].filter((number) => number >= 1 && number <= pages))].sort((a, b) => a - b);
  return wanted.flatMap((number, index) => index > 0 && number - wanted[index - 1]! > 1 ? [null, number] : [number]);
};
