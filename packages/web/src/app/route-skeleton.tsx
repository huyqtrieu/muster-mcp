import { ArrowLeft } from "lucide-react";
import { useContext, type ReactNode } from "react";
import { classificationFacets } from "@std/core/classification";
import { CatalogSkeleton } from "../features/catalog/catalog-records.tsx";
import { ClassificationEnabled, facetNames } from "../features/classification/classification.ts";
import { RoleGuide } from "../features/members/role-guide.tsx";
import { canAuthor, type Identity } from "../shared/api/authoring.ts";
import { pageNotes } from "../shared/page-notes.ts";
import { PageHeading } from "../shared/ui/page-heading.tsx";
import { Skeleton } from "../shared/ui/primitives.tsx";
import {
  ButtonSkeleton, ChangeSkeleton, ChangesTableSkeleton, ClassificationTableSkeleton, ConnectMcpSkeleton, DashboardSkeleton,
  FieldSkeleton, HeadingSkeleton, ItemSkeleton, LibraryToolbarSkeleton, Line, LoadingStatus, MembersSkeleton, PreviewSkeleton,
  SkeletonRegion, SubmitDraftsSkeleton, TraySkeleton, VersionSkeleton, WorkflowListSkeleton, WorkflowNameSkeleton,
  WorkflowSkeleton,
} from "../shared/ui/skeletons.tsx";
import type { Route } from "./routes.ts";

/**
 * The skeleton of a route's own page, shown in the content area while the page's code loads. It is the shape the page
 * itself shows while its data loads, with the same heading and intro, so a first visit shows one loading state rather
 * than a loader and then a skeleton. All of it is a picture: hidden from assistive tech, with nothing to focus, and one
 * status line says the page is loading. The page's real heading arrives with the page.
 */
export const routeSkeleton = (route: Route, identity?: Identity): ReactNode => <>
  <LoadingStatus what="page" />
  <div className="workspace-view" data-skeleton="route" aria-hidden="true" aria-busy="true">
    <RouteSkeleton route={route} identity={identity} />
  </div>
</>;

const groupNames = classificationFacets.map((facet) => facetNames[facet]);
const reviewer = (identity?: Identity) => identity?.role === "maintainer" || identity?.role === "admin";
const author = (identity?: Identity) => identity === undefined || canAuthor(identity);

/** The Library list column: its toolbar and four rows; the detail column's panel title when an item is open beside it. */
const LibraryBrowser = ({ classification, detail }: { classification: boolean; detail: boolean }) => (
  <section className="catalog-browser" aria-label="Library catalog">
    {detail && <div className="catalog-panel-heading"><p className="catalog-panel-title">Library</p></div>}
    <LibraryToolbarSkeleton classification={classification} />
    <div className="catalog-results"><CatalogSkeleton classification={classification} /></div>
  </section>
);

/** The back link's look, without the link: the skeleton has nothing to focus. */
const BackLink = ({ children }: { children: ReactNode }) => (
  <div><span className="detail-link"><ArrowLeft size={15} aria-hidden="true" />{children}</span></div>
);

const RouteSkeleton = ({ route, identity }: { route: Route; identity?: Identity }) => {
  const classification = useContext(ClassificationEnabled);
  switch (route.view) {
    case "dashboard": return <>
      <PageHeading title="Dashboard" action={<div className="actions" aria-hidden="true">
        {reviewer(identity) && <Skeleton className="dashboard-action-skeleton" />}
        {author(identity) && <ButtonSkeleton size="7.5rem" />}
      </div>} />
      <DashboardSkeleton reviewer={reviewer(identity)} author={author(identity)} />
    </>;
    case "library": return <SkeletonRegion name="library" what="standards">
      <PageHeading title="Library" />
      <div className="catalog-layout"><LibraryBrowser classification={classification} detail={false} /></div>
    </SkeletonRegion>;
    case "item":
    case "version":
      if (route.key.startsWith("workflow:")) return <><BackLink>Back to workflows</BackLink><WorkflowSkeleton /></>;
      return <div className="catalog-layout" data-detail="">
        <LibraryBrowser classification={classification} detail />
        <section className="catalog-detail" aria-label="Item detail">
          {route.view === "item" ? <ItemSkeleton /> : <><HeadingSkeleton meta="9rem" /><VersionSkeleton /></>}
        </section>
      </div>;
    case "new-draft": return <>
      <PageHeading title="New draft" />
      <SkeletonRegion name="new-draft" what="the editor">
        <div className="panel flow" aria-hidden="true">
          <TraySkeleton size="min(28rem, 100%)" />
          <FieldSkeleton />
          <FieldSkeleton rows={4} />
        </div>
      </SkeletonRegion>
    </>;
    case "submit-drafts": return <>
      <PageHeading title="Submit drafts" />
      <p className="page-note">{pageNotes.submitDrafts}</p>
      <SubmitDraftsSkeleton />
    </>;
    case "changes": return <>
      <PageHeading title="Changes" />
      <TraySkeleton size="min(26rem, 100%)" />
      <ChangesTableSkeleton queue={route.queueStatus === "open"}
        statusColumn={route.queueStatus === "" || route.queueStatus === "all" || route.queueStatus === "yours"} />
    </>;
    case "change": return <>
      <BackLink>Back to changes</BackLink>
      <ChangeSkeleton />
    </>;
    case "preview": return <>
      <PageHeading title="Preview a Brief" />
      <p className="page-note">{pageNotes.preview}</p>
      <PreviewSkeleton />
    </>;
    case "workflows": return <>
      <PageHeading title="Workflows" />
      <p className="page-note">{pageNotes.workflows}</p>
      <SkeletonRegion name="workflows" what="workflows">
        <div className="workflow-toolbar" aria-hidden="true">
          <Skeleton className="skeleton-control" />
          <div className="workflow-selects"><ButtonSkeleton size="12rem" /><ButtonSkeleton size="7.5rem" /></div>
          <p className="catalog-result-status" />
          <div className="catalog-filter-row"><TraySkeleton size="min(18rem, 100%)" /></div>
        </div>
        <WorkflowListSkeleton />
      </SkeletonRegion>
    </>;
    // The editor's back link, heading, toolbar and a canvas well to the window's bottom, where the editor lands.
    case "workflow": return <><BackLink>Back to workflows</BackLink><WorkflowSkeleton /></>;
    case "new-workflow": return <div className="flow">
      <BackLink>Back to workflows</BackLink>
      <PageHeading title="New workflow" />
      {route.duplicate || route.importBrowser ? <WorkflowNameSkeleton what={route.duplicate ? "workflow to duplicate" : "the workflow"} />
        : <SkeletonRegion name="workflow-examples" what="examples">
          <section className="flow" aria-hidden="true">
            <h2>Choose an example</h2>
            <ul className="workflow-examples">{["14rem", "11rem", "16rem", "12rem"].map((width) => <li key={width}>
              <span className="workflow-example">
                <Skeleton className="catalog-icon" />
                <span className="workflow-example-copy"><Line as="strong" size={width} /><Line size="min(28rem, 100%)" /></span>
                <span />
              </span>
            </li>)}</ul>
          </section>
        </SkeletonRegion>}
    </div>;
    case "members": return <>
      <PageHeading title="Members" />
      <div className="members-layout">
        <MembersSkeleton />
        <RoleGuide />
      </div>
    </>;
    case "classification": return <>
      <PageHeading title="Classification" />
      <p className="page-note">{pageNotes.classification}</p>
      <section className="panel classification-manager" aria-label="Manage shared labels">
        <div className="classification-side">
          <div className="classification-form" aria-hidden="true">
            <FieldSkeleton label="6rem" />
            <FieldSkeleton label="3rem" />
            <ButtonSkeleton size="7rem" />
          </div>
        </div>
        <div className="classification-main"><ClassificationTableSkeleton groups={groupNames} /></div>
      </section>
    </>;
    case "connect-mcp": return <>
      <PageHeading title="Connect MCP" />
      <ConnectMcpSkeleton admin={identity?.role === "admin"} />
    </>;
    default: return null;
  }
};
