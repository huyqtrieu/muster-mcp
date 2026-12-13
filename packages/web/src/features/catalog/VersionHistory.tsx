import { ChevronRight, History } from "lucide-react";
import { useId } from "react";
import { links, type CatalogFilters } from "../../app/routes.ts";
import type { VersionInfo } from "../../shared/api/authoring.ts";
import { displayDate, visibleText } from "../../shared/text.ts";
import { Badge } from "../../shared/ui/primitives.tsx";

export const VersionHistory = ({ itemKey, filters, versions, approved, pending }: {
  itemKey: string; filters: CatalogFilters; versions: VersionInfo[]; approved?: number; pending?: number;
}) => {
  const historyId = useId();
  return <section className="flow version-history" aria-labelledby={historyId}>
    <div className="form-section-title">
      <h2 id={historyId} className="section-heading"><History size={17} aria-hidden="true" />Version history</h2>
      <p>Open a saved version to inspect it without changing your draft.</p>
    </div>
    {versions.length === 0 ? <p className="muted">No versions have been saved.</p> :
      <ul className="revision-list">
        {versions.map((entry) => {
          const id = `${historyId}-v${entry.version}`;
          return <li key={entry.version}>
            <a className="revision-row" href={links.version(itemKey, entry.version, filters)}
              aria-labelledby={`${id}-number ${id}-status`} aria-describedby={`${id}-meta`}>
              <div className="revision-copy">
                <strong id={`${id}-number`}>Version {entry.version}</strong>
                <div id={`${id}-meta`}>
                  <time dateTime={entry.createdAt}>{displayDate(entry.createdAt)}</time>
                  <span>{visibleText(entry.author)}</span>
                </div>
              </div>
              <div id={`${id}-status`} className="revision-status">
                {approved === entry.version && <Badge variant="approved">Approved</Badge>}
                {pending === entry.version && <Badge variant="draft">Draft</Badge>}
              </div>
              <ChevronRight className="revision-arrow" size={16} aria-hidden="true" />
            </a>
          </li>;
        })}
      </ul>}
  </section>;
};
