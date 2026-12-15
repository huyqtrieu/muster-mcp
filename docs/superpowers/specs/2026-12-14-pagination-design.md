# Numbered pagination for Standards, Workflows and Changes

Date: 2026-12-14
Status: approved (the user chose "numbered pages for all three" on 2026-12-14)

## Intent

Lists should page like a table people know: Previous, page numbers, Next, and "1–25 of 120", with the page kept in the URL
so a link opens the same page. Today Standards and Workflows append 50 rows per "Load more", and Changes loads every
Change at once.

## Goals

1. One shared `Pagination` component used by all three lists: Previous, numbered pages (first, last, current ±1, with an
   ellipsis between gaps), Next, and a range line "1–25 of 120" (en dash). Page size 25.
2. The page lives in the URL as `page=N` (1-based; absent means 1), alongside the existing filters. Changing a filter,
   search or kind resets to page 1. An out-of-range page shows the last page. Back/forward restore the page.
3. Standards and Workflows keep the cursor API: the console reads every page of `/api/items` for the current filters (up to
   40 pages = 2,000 rows; beyond that it says "Showing the first 2,000. Refine the search to see the rest.") and pages
   them locally. "Load more" is removed.
4. Changes pages on the server: `GET /api/changes` accepts optional `limit` (1–100) and `offset` (≥0) and an optional
   `status` filter, and returns `{ changes, total, counts: { all, open, approved, rejected } }`. Without `limit` it returns
   every Change as today (the dashboard keeps working). Both backends, same ordering as today, except that a paged
   request without `status` lists open Changes first (newest first inside each group), because they need action. `offset`
   without `limit` is rejected with 422.
5. In the master-detail Standards view (narrow list column beside an item), the control shows Previous / "Page 2 of 5" /
   Next instead of every number, so it fits 18rem. The selected row's page stays shown when opening an item.

## Non-goals

- Changing the item list API to offset pagination; infinite scroll; page-size picker.

## Constraints

- AGENTS.md rules: both backends with shared tests (`packages/worker/test/authoring.test.mjs`), accessibility floor
  (the control is a `nav` named "Pagination", buttons have accessible names like "Page 3", the current page has
  `aria-current="page"`, focus visible, 320px without horizontal scroll), Atelier tokens (DESIGN.md), sentence case.
- Copy: "Previous", "Next", "Page N of M", range "A–B of N". Keyboard: page buttons are links or buttons reachable by Tab.

## Approaches

- **Client-side pages over the cursor API for items, server pages for Changes (chosen).** Items search filters in
  application code in chunks, so a server total for a search is expensive to add on both backends; pilot catalogs are
  small. Changes have a simple query and status tabs that need counts, so the server returns totals cheaply.
- Server offset pages for items too: true totals at any size, but both backends would need count queries that respect the
  chunked search.
- Client-side for Changes too: no API change, but every Change still loads at once.

## Left to the builder

Component structure, how the URL param threads through the existing route parsing, and the SQL for counts.
