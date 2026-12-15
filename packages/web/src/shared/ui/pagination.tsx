import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { pageNumbers } from "./paginate.ts";

/**
 * Previous, numbered pages and Next, with the range shown. Pages are links when `hrefFor` is given (the page lives in the
 * address) and buttons when `onPage` is. `compact` swaps the numbers for "Page 2 of 5" so it fits a narrow column.
 */
export const Pagination = ({ page, pages, from, to, total, hrefFor, onPage, compact = false }: {
  page: number; pages: number; from: number; to: number; total: number;
  hrefFor?: (page: number) => string; onPage?: (page: number) => void; compact?: boolean;
}) => {
  const control = (target: number, content: ReactNode, { label, enabled = true, current = false, edge }: {
    label?: string; enabled?: boolean; current?: boolean; edge?: "previous" | "next";
  } = {}) => {
    const props = { className: "pagination-control", "data-edge": edge, "aria-label": label,
      "aria-current": current ? "page" as const : undefined };
    // The end controls stay in place, focusable but inert, so focus isn't lost when Next or Previous reaches the end.
    if (!enabled) return hrefFor
      ? <a {...props} role="link" aria-disabled="true" tabIndex={0} onClick={(event) => event.preventDefault()}>{content}</a>
      : <button {...props} type="button" aria-disabled="true">{content}</button>;
    return hrefFor
      ? <a {...props} href={hrefFor(target)}>{content}</a>
      : <button {...props} type="button" onClick={() => onPage?.(target)}>{content}</button>;
  };
  return <nav className="pagination" aria-label="Pagination" data-compact={compact || undefined}>
    <p className="pagination-range">{from}–{to} of {total}</p>
    <ul className="pagination-pages">
      <li>{control(page - 1, <><ChevronLeft aria-hidden="true" size={16} /><span>Previous</span></>,
        { enabled: page > 1, edge: "previous" })}</li>
      {compact
        ? <li className="pagination-position">Page {page} of {pages}</li>
        : pageNumbers(page, pages).map((number, index) => number === null
          ? <li key={`gap-${index}`} className="pagination-gap" aria-hidden="true">…</li>
          : <li key={number}>{control(number, number, { label: `Page ${number}`, current: number === page })}</li>)}
      <li>{control(page + 1, <><span>Next</span><ChevronRight aria-hidden="true" size={16} /></>,
        { enabled: page < pages, edge: "next" })}</li>
    </ul>
  </nav>;
};
