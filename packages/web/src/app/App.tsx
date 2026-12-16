import { lazy, Suspense, useContext, useEffect, useLayoutEffect, useRef } from "react";
import { ClassificationEnabled } from "../features/classification/classification.ts";
import { canAuthor, type Identity } from "../shared/api/authoring.ts";
import { Members } from "../features/members/Members.tsx";
import { useWorkspaceNavigation, type RegisterDepartureGuard } from "./use-workspace-navigation.ts";
import { legacyLibraryHash, links, readRoute, routePath } from "./routes.ts";
import type { Route } from "./routes.ts";
import { Empty, Failure } from "../shared/ui/feedback.tsx";
import { PageHeading } from "../shared/ui/page-heading.tsx";
import { Brand, locationLabel, ShellSkeleton, WorkspaceShell } from "./WorkspaceShell.tsx";
import { routeSkeleton } from "./route-skeleton.tsx";
import { SignIn } from "./SignIn.tsx";
import { useSession } from "./use-session.ts";

const StandardsWorkspace = lazy(() => import("../features/catalog/Standards.tsx").then(({ StandardsWorkspace }) => ({ default: StandardsWorkspace })));
const Dashboard = lazy(() => import("../features/dashboard/Dashboard.tsx").then(({ Dashboard }) => ({ default: Dashboard })));
const NewDraft = lazy(() => import("../features/catalog/NewDraft.tsx").then(({ NewDraft }) => ({ default: NewDraft })));
const Changes = lazy(() => import("../features/changes/Changes.tsx").then(({ Changes }) => ({ default: Changes })));
const Change = lazy(() => import("../features/changes/Changes.tsx").then(({ Change }) => ({ default: Change })));
const SubmitDrafts = lazy(() => import("../features/changes/SubmitDrafts.tsx").then(({ SubmitDrafts }) => ({ default: SubmitDrafts })));
const ConnectMcp = lazy(() => import("../features/mcp/ConnectMcp.tsx").then(({ ConnectMcp }) => ({ default: ConnectMcp })));
const BriefPreview = lazy(() => import("../features/preview/BriefPreview.tsx").then(({ BriefPreview }) => ({ default: BriefPreview })));
const WorkflowList = lazy(() => import("../features/workflows/WorkflowList.tsx").then(({ WorkflowList }) => ({ default: WorkflowList })));
const WorkflowEditor = lazy(() => import("../features/workflows/WorkflowEditor.tsx").then(({ WorkflowEditor }) => ({ default: WorkflowEditor })));
const NewWorkflow = lazy(() => import("../features/workflows/NewWorkflow.tsx").then(({ NewWorkflow }) => ({ default: NewWorkflow })));
const ClassificationAdmin = lazy(() => import("../features/classification/ClassificationAdmin.tsx")
  .then(({ ClassificationAdmin }) => ({ default: ClassificationAdmin })));

export const App = () => {
  const { session, checkSession, ending, signOutError, endDemo } = useSession();
  const { hash, registerDepartureGuard, confirmDeparture } = useWorkspaceNavigation();
  const path = routePath(legacyLibraryHash(hash) ?? hash);
  const previousPath = useRef(path);
  const previousSession = useRef(session.state);
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (previousPath.current !== path || (previousSession.current === "ready" && session.state !== "ready")) {
      window.scrollTo(0, 0);
      refocus.current = true;
    }
    if (refocus.current) {
      document.getElementById("content")?.focus({ preventScroll: true });
      // The session skeleton's main holds focus only until the page that replaces it brings its own.
      refocus.current = session.state === "loading";
    }
    previousPath.current = path;
    previousSession.current = session.state;
  }, [path, session.state]);
  // An old #/standards address is rewritten before it renders, so it never shows as not found.
  const legacy = legacyLibraryHash(hash);
  useLayoutEffect(() => { if (legacy) window.location.replace(legacy); }, [legacy]);
  const route = readRoute(legacy ?? hash);
  const pageLabel = session.state === "ready" ? locationLabel(route) : "Sign in";
  useEffect(() => {
    document.title = `${pageLabel} | Muster`;
  }, [pageLabel]);
  const signOut = () => {
    const leave = () => { void endDemo(); };
    if (!confirmDeparture({ kind: "sign-out" }, leave)) leave();
  };

  return <>
    <a className="skip" href="#content" onClick={(event) => {
      event.preventDefault();
      document.getElementById("content")?.focus();
    }}>Skip to content</a>
    {session.state === "ready" ? <ClassificationEnabled value={session.classificationEnabled}>
      <WorkspaceShell route={route} identity={session.identity} demo={session.demo} mcpConnect={session.mcpConnect}
        ending={ending} onSignOut={signOut}>
        {signOutError !== undefined && <Failure error={signOutError} />}
        {/* While a page's code loads, its own skeleton stands in the content area, as the page would show it. */}
        <Suspense fallback={routeSkeleton(route, session.identity)}>
          <div className="workspace-view" key={"filters" in route ? "catalog" : route.view}>
            <Workspace route={route} identity={session.identity} mcpConnect={session.mcpConnect}
              registerDepartureGuard={registerDepartureGuard} />
          </div>
        </Suspense>
      </WorkspaceShell>
    </ClassificationEnabled> : session.state === "loading" ? <ShellSkeleton /> : <main id="content" className="sign-in-frame" tabIndex={-1}>
      <Brand />
      {session.state === "error" && <Failure error={session.error} retry={checkSession} />}
      {session.state === "signed-out" && <SignIn devSignIn={session.devSignIn} checkSession={checkSession} />}
    </main>}
  </>;
};

const Redirect = ({ to }: { to: string }) => {
  useLayoutEffect(() => { window.location.replace(to); }, [to]);
  return null;
};

const Workspace = ({ route, identity, mcpConnect, registerDepartureGuard }: {
  route: Route; identity: Identity; mcpConnect: boolean; registerDepartureGuard: RegisterDepartureGuard;
}) => {
  const classificationEnabled = useContext(ClassificationEnabled);
  switch (route.view) {
    case "dashboard": return <Dashboard identity={identity} />;
    case "item":
      // Workflows are edited on their own screen; an old standards link to one moves there.
      if (route.key.startsWith("workflow:")) return <Redirect to={links.workflow(route.key)} />;
    // falls through
    case "library":
    case "version": return <StandardsWorkspace identity={identity} mcpConnect={mcpConnect} route={route} />;
    case "new-draft": return canAuthor(identity) ? <NewDraft identity={identity} /> : <>
      <PageHeading title="Access restricted" /><Empty>Only team members can author a draft.</Empty>
    </>;
    case "submit-drafts": return canAuthor(identity) ? <SubmitDrafts identity={identity} /> : <>
      <PageHeading title="Access restricted" /><Empty>Only team members can submit drafts.</Empty>
    </>;
    case "changes": return <Changes queueStatus={route.queueStatus} page={route.page} identity={identity} />;
    case "preview": return <BriefPreview key={route.params.with} params={route.params} />;
    case "workflows": return <WorkflowList key={identity.email} identity={identity} page={route.page} status={route.status} />;
    case "workflow": return <WorkflowEditor key={route.key} itemKey={route.key} identity={identity}
      registerDepartureGuard={registerDepartureGuard} />;
    case "new-workflow": return canAuthor(identity) ? <NewWorkflow key={`${route.importBrowser}:${route.duplicate ?? ""}`}
      importBrowser={route.importBrowser} duplicate={route.duplicate}
      identity={identity} registerDepartureGuard={registerDepartureGuard} /> : <>
      <PageHeading title="Access restricted" /><Empty>Only team members can start a workflow.</Empty>
    </>;
    case "change": return <Change key={route.id} id={route.id} queueStatus={route.queueStatus} page={route.page} identity={identity} mcpConnect={mcpConnect} />;
    case "members": return identity.role === "admin" ? <Members /> : <>
      <PageHeading title="Access restricted" /><Empty>Only admins can manage membership.</Empty>
    </>;
    case "classification": return classificationEnabled && identity.role === "admin" ? <ClassificationAdmin /> : <>
      <PageHeading title="Classification unavailable" /><Empty>{identity.role !== "admin"
        ? "Only admins can manage classification labels."
        : "This server doesn’t support classification labels."}</Empty>
    </>;
    case "connect-mcp": return mcpConnect ? <ConnectMcp identity={identity} registerDepartureGuard={registerDepartureGuard} /> : <>
      <PageHeading title="MCP unavailable" /><Empty>This preview does not accept MCP connections.</Empty>
    </>;
    default: return <>
      <PageHeading title="Page not found" />
      <div><a href={links.library}>Go to the Library</a></div>
    </>;
  }
};

