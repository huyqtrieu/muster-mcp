import { ChevronRight, History } from "lucide-react";
import { links, type CatalogFilters } from "../../app/routes.ts";
import type { VersionInfo } from "../../shared/api/authoring.ts";
import { displayDate, visibleText } from "../../shared/text.ts";
import { Badge } from "../../shared/ui/primitives.tsx";

export const VersionHistory = ({ itemKey, filters, versions, approved, pending }: {
  itemKey: string; filters: CatalogFilters; versions: VersionInfo[]; approved?: number; pending?: number;
}) => (
  <section className="flow version-history" aria-labelledby="history-heading">
    <div className="form-section-title">
      <h2 id="history-heading" className="section-heading"><History size={17} aria-hidden="true" />Version history</h2>
      <p>Open a saved version to inspect it without changing your draft.</p>
    </div>
    {versions.length === 0 ? <p className="muted">No versions have been saved.</p> :
      <ul className="revision-list">
        {versions.map((entry) => <li key={entry.version}>
          <a className="revision-row" href={links.version(itemKey, entry.version, filters)} aria-label={`Version ${entry.version}`}>
            <div className="revision-copy">
              <strong>Version {entry.version}</strong>
              <div><time dateTime={entry.createdAt}>{displayDate(entry.createdAt)}</time><span>{visibleText(entry.author)}</span></div>
            </div>
            <div className="revision-status">
              {approved === entry.version && <Badge variant="approved">Approved</Badge>}
              {pending === entry.version && <Badge variant="draft">Draft</Badge>}
            </div>
            <ChevronRight className="revision-arrow" size={16} aria-hidden="true" />
          </a>
        </li>)}
      </ul>}
  </section>
);
