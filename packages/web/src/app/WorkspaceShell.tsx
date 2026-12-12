import { useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { BookOpen, Boxes, ChevronRight, FolderKanban, GitPullRequest, LogOut,
  PanelLeft, Plug, ShieldCheck, Tags, Users, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { kindNames } from "../shared/api/authoring.ts";
import type { Identity } from "../shared/api/authoring.ts";
import { Badge, Button, Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "../shared/ui/primitives.tsx";
import { links } from "./routes.ts";
import type { Route } from "./routes.ts";
import { visibleText } from "../shared/text.ts";
import { ClassificationEnabled } from "../features/classification/classification.ts";
import musterLink from "../assets/muster-link.svg?no-inline";

type NavigationProps = {
  route: Route; identity: Identity; demo: boolean; mcpConnect: boolean; ending: boolean; onSignOut: () => void;
};

const Brand = () => {
  return <div className="workspace-brand">
    <img className="workspace-logo" src={musterLink} width={64} height={64} alt="" />
    <div><strong>Muster</strong><small>Standards workspace</small></div>
  </div>;
};

const NavigationLink = ({ icon: Icon, href, current, onNavigate, children }: {
  icon: LucideIcon; href: string; current: boolean; onNavigate?: () => void; children: ReactNode;
}) => {
  return <a className="workspace-link" href={href} aria-current={current ? "page" : undefined} onClick={onNavigate}>
    <Icon size={16} aria-hidden="true" />{children}
  </a>;
};

const Navigation = ({ route, identity, demo, mcpConnect, ending, onSignOut, onNavigate }: NavigationProps & {
  onNavigate?: () => void;
}) => {
  const catalog = "filters" in route || route.view === "new-draft";
  const kind = "filters" in route ? route.filters.kind : "";
  const classificationEnabled = useContext(ClassificationEnabled);
  return <>
    <Brand />
    <nav className="workspace-links" aria-label="Workspace">
      <div className="workspace-link-group">
        <p>Catalog</p>
        <NavigationLink icon={Boxes} href={links.standards} current={catalog && !kind} onNavigate={onNavigate}>Standards</NavigationLink>
        <NavigationLink icon={BookOpen} href={links.catalog({ kind: "rule", query: "" })}
          current={catalog && kind === "rule"} onNavigate={onNavigate}>Rules</NavigationLink>
        <NavigationLink icon={FolderKanban} href={links.catalog({ kind: "project", query: "" })}
          current={catalog && kind === "project"} onNavigate={onNavigate}>Projects</NavigationLink>
        <NavigationLink icon={ShieldCheck} href={links.catalog({ kind: "agent", query: "" })}
          current={catalog && kind === "agent"} onNavigate={onNavigate}>Agent Profiles</NavigationLink>
      </div>
      <div className="workspace-link-group">
        <p>Team</p>
        <NavigationLink icon={GitPullRequest} href={links.changes}
          current={route.view === "changes" || route.view === "change"} onNavigate={onNavigate}>Changes</NavigationLink>
        {mcpConnect && <NavigationLink icon={Plug} href={links.connectMcp} current={route.view === "connect-mcp"}
          onNavigate={onNavigate}>Connect MCP</NavigationLink>}
        {identity.role === "admin" && <NavigationLink icon={Users} href={links.members}
          current={route.view === "members"} onNavigate={onNavigate}>Members</NavigationLink>}
        {identity.role === "admin" && classificationEnabled &&
          <NavigationLink icon={Tags} href={links.classification} current={route.view === "classification"}
            onNavigate={onNavigate}>Classification</NavigationLink>}
      </div>
    </nav>
    <div className="workspace-account">
      <div className="workspace-avatar" aria-hidden="true">{identity.email.slice(0, 1).toUpperCase()}</div>
      <div className="workspace-account-text">
        <strong title={visibleText(identity.email)}>{visibleText(identity.email)}</strong>
        <small>{identity.role}</small>
      </div>
      {demo && <Button variant="ghost" size="icon" aria-label="End demo session" title="End demo session"
        disabled={ending} onClick={onSignOut}><LogOut aria-hidden="true" /></Button>}
    </div>
  </>;
};

const locationLabel = (route: Route) => {
  if (route.view === "changes" || route.view === "change") return "Changes";
  if (route.view === "members") return "Members";
  if (route.view === "classification") return "Classification";
  if (route.view === "connect-mcp") return "Connect MCP";
  return "Standards";
};

export const WorkspaceShell = ({ children, ...navigation }: NavigationProps & { children: ReactNode }) => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 64rem)");
    const closeOnDesktop = (event: MediaQueryListEvent) => { if (event.matches) setOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const kind = "filters" in navigation.route ? navigation.route.filters.kind : "";
  return <div className="workspace-frame">
    <aside data-slot="sidebar" className="workspace-sidebar"><Navigation {...navigation} /></aside>
    <div data-slot="sidebar-inset" className="workspace-body">
      <header className="workspace-topbar">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger render={<Button className="lg:hidden" variant="outline" size="icon" />}
            aria-label="Open workspace menu"><PanelLeft aria-hidden="true" /></SheetTrigger>
          <SheetContent className="workspace-sheet">
            <SheetTitle className="sr-only">Workspace navigation</SheetTitle>
            <SheetDescription className="sr-only">Navigate standards, reviews and team settings.</SheetDescription>
            <SheetClose render={<Button className="absolute top-3 right-3" variant="ghost" size="icon" />}
              aria-label="Close workspace menu"><X aria-hidden="true" /></SheetClose>
            <Navigation {...navigation} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        <nav className="workspace-crumb" aria-label="Breadcrumb">
          <span>Workspace</span><ChevronRight size={14} aria-hidden="true" />
          <strong>{locationLabel(navigation.route)}</strong>
          {kind && <><ChevronRight size={14} aria-hidden="true" /><span>{kindNames[kind]}</span></>}
        </nav>
        {navigation.demo && <Badge variant="outline" className="workspace-context"><span aria-hidden="true" />Local demo</Badge>}
      </header>
      <main id="content" className="main" tabIndex={-1}>{children}</main>
    </div>
  </div>;
};

export { Brand };
