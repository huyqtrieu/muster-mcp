import { Skeleton } from "../../shared/ui/primitives.tsx";
import { Line } from "../../shared/ui/skeletons.tsx";

/*
 * The Library list's frame, shared by the list, its loading rows and the page skeleton the app shows while the Library's
 * code loads. It has no other dependencies, so the app can draw it before the page itself has arrived.
 */

/** Column headings for the list; the version columns line up with each row's VersionState slots. */
export const CatalogHeading = ({ stacks, sortedBy }: { stacks: boolean; sortedBy?: string }) => (
  <div className="catalog-table-heading" aria-hidden="true">
    <span>Standard{sortedBy && <span className="catalog-sort">{sortedBy}</span>}</span>
    {stacks && <span>Tech stack</span>}
    <span className="catalog-status-heading">
      <span className="catalog-status-wide"><span>Approved</span><span>Draft</span></span>
      <span className="catalog-status-narrow">Versions</span>
    </span>
  </div>
);

/** Placeholder rows in the list's own frame, so the first results replace them without moving the page. */
export const CatalogSkeleton = ({ classification }: { classification: boolean }) => (
  <div className="catalog-records catalog-skeleton" data-classification={classification || undefined} aria-hidden="true" aria-busy="true">
    <CatalogHeading stacks={classification} />
    <ul className="catalog-list">
      {["58%", "44%", "66%", "38%"].map((width) => <li key={width}><span className="catalog-record">
        <span className="catalog-item">
          <Skeleton className="catalog-icon" />
          <span className="catalog-copy">
            <Line as="strong" size={width} />
            <Line as="small" size="6rem" />
          </span>
        </span>
        {classification && <span className="catalog-stack" />}
        <span className="catalog-status"><Skeleton className="skeleton-badge" /></span>
        <span />
      </span></li>)}
    </ul>
  </div>
);
