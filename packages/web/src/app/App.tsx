import { lazy, Suspense, useContext, useEffect, useState } from "react";
import { ClassificationEnabled } from "../features/classification/classification.ts";
import { canAuthor, type Identity } from "../shared/api/authoring.ts";
import { Members } from "../features/members/Members.tsx";
import { links, readRoute, routePath } from "./routes.ts";
import type { Route } from "./routes.ts";
import { Empty, Failure, Loading } from "../shared/ui/feedback.tsx";
import { PageHeading } from "../shared/ui/page-heading.tsx";
import { Brand, WorkspaceShell } from "./WorkspaceShell.tsx";
import { SignIn } from "./SignIn.tsx";
import { useSession } from "./use-session.ts";

const StandardsWorkspace = lazy(() => import("../features/catalog/Standards.tsx").then(({ StandardsWorkspace }) => ({ default: StandardsWorkspace })));
const NewDraft = lazy(() => import("../features/catalog/NewDraft.tsx").then(({ NewDraft }) => ({ default: NewDraft })));
const Changes = lazy(() => import("../features/changes/Changes.tsx").then(({ Changes }) => ({ default: Changes })));
const Change = lazy(() => import("../features/changes/Changes.tsx").then(({ Change }) => ({ default: Change })));
const ConnectMcp = lazy(() => import("../features/mcp/ConnectMcp.tsx").then(({ ConnectMcp }) => ({ default: ConnectMcp })));
const ClassificationAdmin = lazy(() => import("../features/classification/ClassificationAdmin.tsx")
  .then(({ ClassificationAdmin }) => ({ default: ClassificationAdmin })));

export const App = () => {
  const { session, checkSession, ending, signOutError, endDemo } = useSession();
  const [hash, setHash] = useState(window.location.hash);
  const route = readRoute(hash);
  useEffect(() => {
    const change = (event: HashChangeEvent) => {
      const next = new URL(event.newURL).hash;
      setHash(next);
      if (routePath(new URL(event.oldURL).hash) !== routePath(next)) {
        window.scrollTo(0, 0);
        document.getElementById("content")?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);

  return <>
    <a className="skip" href="#content" onClick={(event) => {
      event.preventDefault();
      document.getElementById("content")?.focus();
    }}>Skip to content</a>
    {session.state === "ready" ? <ClassificationEnabled value={session.classificationEnabled}>
      <WorkspaceShell route={route} identity={session.identity} demo={session.demo} mcpConnect={session.mcpConnect}
        ending={ending} onSignOut={() => void endDemo()}>
        {signOutError !== undefined && <Failure error={signOutError} />}
        <Suspense fallback={<Loading what="workspace" />}>
          <div className="workspace-view" key={"filters" in route ? "catalog" : route.view}>
            <Workspace route={route} identity={session.identity} mcpConnect={session.mcpConnect} />
          </div>
        </Suspense>
      </WorkspaceShell>
    </ClassificationEnabled> : <main id="content" className="sign-in-frame" tabIndex={-1}>
      <Brand />
      {session.state === "loading" && <Loading what="your session" />}
      {session.state === "error" && <Failure error={session.error} retry={checkSession} />}
      {session.state === "signed-out" && <SignIn devSignIn={session.devSignIn} checkSession={checkSession} />}
    </main>}
  </>;
};

const Workspace = ({ route, identity, mcpConnect }: { route: Route; identity: Identity; mcpConnect: boolean }) => {
  const classificationEnabled = useContext(ClassificationEnabled);
  switch (route.view) {
    case "standards":
    case "item":
    case "version": return <StandardsWorkspace identity={identity} route={route} />;
    case "new-draft": return canAuthor(identity) ? <NewDraft identity={identity} /> : <>
      <PageHeading title="Access restricted" /><Empty>Only team members can author a draft.</Empty>
    </>;
    case "changes": return <Changes />;
    case "change": return <Change key={route.id} id={route.id} identity={identity} />;
    case "members": return identity.role === "admin" ? <Members /> : <>
      <PageHeading title="Access restricted" /><Empty>Only admins can manage membership.</Empty>
    </>;
    case "classification": return classificationEnabled && identity.role === "admin" ? <ClassificationAdmin /> : <>
      <PageHeading title="Classification unavailable" /><Empty>Only admins can manage labels on a supported server.</Empty>
    </>;
    case "connect-mcp": return mcpConnect ? <ConnectMcp identity={identity} /> : <>
      <PageHeading title="MCP unavailable" /><Empty>This preview does not accept MCP connections.</Empty>
    </>;
    default: return <>
      <PageHeading title="Page not found" />
      <div><a href={links.standards}>Go to standards</a></div>
    </>;
  }
};

