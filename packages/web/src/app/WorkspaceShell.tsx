import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { LayoutGroup, m } from "motion/react";
import {
  Boxes, ChevronRight, GitPullRequest, LayoutDashboard, PanelLeft, PanelLeftClose, PanelLeftOpen, Plug, ScanSearch, Search, Tags, Users,
  Workflow, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { isActor, request } from "../shared/api/authoring.ts";
import type { ChangeSummary, Identity } from "../shared/api/authoring.ts";
import {
  applyTheme, followSystemTheme, readThemePreference, resolveTheme, writeThemePreference, type Theme, type ThemePreference,
} from "./theme.ts";
import {
  Badge, Button, Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger, Skeleton, Tip, TipProvider,
} from "../shared/ui/primitives.tsx";
import { AccountMenu } from "../shared/ui/kokonut/profile-dropdown.tsx";
import { CommandButton } from "../shared/ui/kokonut/command-button.tsx";
import { ToastProvider } from "../shared/ui/kokonut/promise-toast.tsx";
import { SwitchButton } from "../shared/ui/kokonut/switch-button.tsx";
import { WorkspaceSearch } from "./WorkspaceSearch.tsx";
import { links } from "./routes.ts";
import type { Route } from "./routes.ts";
import { ClassificationEnabled } from "../features/classification/classification.ts";
import { startViewTransition } from "./view-transition.ts";
import { slide } from "../shared/ui/motion.tsx";

type NavigationProps = {
  route: Route; identity: Identity; demo: boolean; mcpConnect: boolean; ending: boolean; onSignOut: () => void;
};

const Brand = () => {
  return <div className="workspace-brand">
    <svg className="workspace-logo" viewBox="0 0 64 64" width={64} height={64} aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="15" fill="var(--accent)" />
      <path d="M17 44V20L32 35L47 20V44" fill="none" stroke="var(--on-accent)" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="35" r="4.25" fill="var(--on-accent)" />
    </svg>
    <div className="workspace-brand-text"><strong>Muster</strong></div>
  </div>;
};

const NavigationLink = ({ icon: Icon, href, current, onNavigate, count, countLabel, rail, children }: {
  icon: LucideIcon; href: string; current: boolean; onNavigate?: () => void; count?: number; countLabel?: string;
  rail: boolean; children: string;
}) => {
  const countId = useId();
  const shown = count !== undefined && count > 0;
  // The current page's tint is one shared marker that slides to the link you choose.
  return <div className="workspace-link-slot">
    {current && <m.span layoutId="current-page" className="workspace-link-marker" aria-hidden="true" transition={slide()} />}
    <Tip label={children} side="right" disabled={!rail}>
      <a className="workspace-link" href={href} aria-current={current ? "page" : undefined} onClick={onNavigate}
        aria-describedby={shown ? countId : undefined}>
        <Icon size={16} aria-hidden="true" /><span className="workspace-link-label">{children}</span>
        {shown && <><span className="workspace-link-count" aria-hidden="true">{count}</span>
          <span id={countId} className="sr-only">{countLabel}</span></>}
      </a>
    </Tip>
  </div>;
};

const NavigationGroup = ({ label, children }: { label: string; children: ReactNode }) => {
  const id = useId();
  return <div className="workspace-link-group" role="group" aria-labelledby={id}>
    <p id={id} className="workspace-group-label">{label}</p>
    {children}
  </div>;
};

const Navigation = ({ route, identity, mcpConnect, onNavigate, reviewCount, rail = false }:
  Pick<NavigationProps, "route" | "identity" | "mcpConnect"> & { reviewCount: number; onNavigate?: () => void; rail?: boolean }) => {
  // Every catalog route is the one Library page; its kind is an on-page filter, not a destination.
  const catalog = "filters" in route || route.view === "new-draft";
  const changes = route.view === "changes" || route.view === "change" || route.view === "submit-drafts";
  const workflows = route.view === "workflows" || route.view === "workflow" || route.view === "new-workflow";
  const classificationEnabled = useContext(ClassificationEnabled);
  const admin = identity.role === "admin";
  const link = { onNavigate, rail };
  const group = useId();
  const connect = mcpConnect && <NavigationLink icon={Plug} href={links.connectMcp} current={route.view === "connect-mcp"}
    {...link}>Connect MCP</NavigationLink>;
  return <LayoutGroup id={group}><nav className="workspace-links" aria-label="Workspace">
    <div className="workspace-link-group">
      <NavigationLink icon={LayoutDashboard} href={links.dashboard} current={route.view === "dashboard"} {...link}>Dashboard</NavigationLink>
      <NavigationLink icon={Boxes} href={links.library} current={catalog} {...link}>Library</NavigationLink>
      <NavigationLink icon={GitPullRequest} href={changes && "queueStatus" in route ? links.changeList(route.queueStatus, route.page) : links.changes}
        current={changes} count={reviewCount} {...link}
        countLabel={`${reviewCount} open ${reviewCount === 1 ? "change" : "changes"} to review`}>Changes</NavigationLink>
      <NavigationLink icon={Workflow} href={links.workflows} current={workflows} {...link}>Workflows</NavigationLink>
      <NavigationLink icon={ScanSearch} href={links.preview()} current={route.view === "preview"} {...link}>Preview</NavigationLink>
    </div>
    {/* Admins issue MCP tokens on the Connect MCP page, so it sits with the other administration pages for them. */}
    {!admin && connect && <NavigationGroup label="Setup">{connect}</NavigationGroup>}
    {admin && <NavigationGroup label="Administration">
      <NavigationLink icon={Users} href={links.members} current={route.view === "members"} {...link}>Members</NavigationLink>
      {classificationEnabled && <NavigationLink icon={Tags} href={links.classification}
        current={route.view === "classification"} {...link}>Classification</NavigationLink>}
      {connect}
    </NavigationGroup>}
  </nav></LayoutGroup>;
};

export const locationLabel = (route: Route) => {
  if (route.view === "dashboard") return "Dashboard";
  if (route.view === "workflows" || route.view === "workflow" || route.view === "new-workflow") return "Workflows";
  if (route.view === "changes" || route.view === "change" || route.view === "submit-drafts") return "Changes";
  if (route.view === "preview") return "Preview";
  if (route.view === "members") return "Members";
  if (route.view === "classification") return "Classification";
  if (route.view === "connect-mcp") return "Connect MCP";
  if (route.view === "not-found") return "Page not found";
  if (route.view === "new-draft") return "New draft";
  return "Library";
};

/** Open Changes this person may review; reviewers can't review their own submissions. */
const useReviewCount = (identity: Identity, view: Route["view"]) => {
  const [count, setCount] = useState(0);
  const [revision, setRevision] = useState(0);
  const reviewer = identity.role === "maintainer" || identity.role === "admin";
  useEffect(() => {
    if (!reviewer) return;
    const controller = new AbortController();
    request<{ changes: ChangeSummary[] }>("/changes", { signal: controller.signal })
      .then(({ changes }) => setCount(changes.filter((change) => change.status === "open" && !isActor(identity, change.author)).length))
      .catch(() => { /* The count is a convenience; the Changes page reports real errors. */ });
    return () => controller.abort();
  }, [reviewer, identity, view, revision]);
  // One function for the shell's life, so the context doesn't re-render its consumers with every shell render.
  const refresh = useCallback(() => setRevision((current) => current + 1), []);
  return { count: reviewer ? count : 0, refresh };
};

const RefreshReviewCount = createContext<() => void>(() => undefined);
/** Asks the shell to count the open Changes again, such as once a decision is recorded; the nav count follows the server's answer. */
export const useRefreshReviewCount = () => useContext(RefreshReviewCount);

/** The chosen theme preference and the theme it resolves to, following the system while "system" is chosen. */
const useTheme = () => {
  const [preference, setPreference] = useState<ThemePreference>(readThemePreference);
  const [theme, setTheme] = useState<Theme>(() => resolveTheme(preference));
  useEffect(() => {
    if (preference !== "system") return;
    return followSystemTheme((next) => {
      applyTheme(next);
      setTheme(next);
    });
  }, [preference]);
  /** `origin` spreads the new theme from that point (the top bar's switch) instead of cross-fading the page. */
  const choose = (next: ThemePreference, origin?: { x: number; y: number }) => {
    if (next === preference) return;
    startViewTransition(() => {
      writeThemePreference(next);
      setPreference(next);
      setTheme(resolveTheme(next));
    }, "theme", origin);
  };
  return { preference, theme, choose };
};

const sidebarKey = "muster.sidebar";
const readCollapsed = () => {
  try {
    return window.localStorage.getItem(sidebarKey) === "collapsed";
  } catch {
    return false;
  }
};
/** The desktop sidebar can fold to an icon rail; the choice is remembered in this browser. */
const useCollapsedSidebar = () => {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = () => setCollapsed((current) => {
    try {
      if (current) window.localStorage.removeItem(sidebarKey);
      else window.localStorage.setItem(sidebarKey, "collapsed");
    } catch { /* The choice still applies for this page. */ }
    return !current;
  });
  return { collapsed, toggle };
};

/**
 * The workflow editor's full screen: the shell's sidebar and top bar step aside (`data-full-screen` on the frame) so a
 * page can take the whole window. It is in-app rather than the browser's Fullscreen API, so dialogs, menus and toasts
 * keep working and no permission is asked. The page that turns it on turns it off when it unmounts.
 */
const FullScreen = createContext<{ fullScreen: boolean; setFullScreen: (on: boolean) => void }>({
  fullScreen: false, setFullScreen: () => undefined,
});
export const useFullScreen = () => useContext(FullScreen);

/** Another dialog (the navigation sheet, a confirmation, the workflow editor's palette) keeps ⌘K to itself. */
const otherDialogOpen = () => document.querySelector('[role="dialog"]:not([data-app-palette]), [role="alertdialog"]') !== null;

export const WorkspaceShell = ({ children, ...navigation }: NavigationProps & { children: ReactNode }) => {
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const { preference, theme, choose } = useTheme();
  const { collapsed, toggle } = useCollapsedSidebar();
  const { count: reviewCount, refresh: refreshReviewCount } = useReviewCount(navigation.identity, navigation.route.view);
  const [fullScreen, setFullScreen] = useState(false);
  const fullScreenValue = useMemo(() => ({ fullScreen, setFullScreen }), [fullScreen]);
  const classificationEnabled = useContext(ClassificationEnabled);
  const shared = { route: navigation.route, identity: navigation.identity, mcpConnect: navigation.mcpConnect, reviewCount };
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 64rem)");
    const closeOnDesktop = (event: MediaQueryListEvent) => { if (event.matches) setOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  const sidebarLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";
  // The workflow editor has its own ⌘K palette; there the shell leaves the shortcut alone.
  const editorOpen = navigation.route.view === "workflow";

  return <TipProvider><ToastProvider>
    <div className="workspace-frame" data-sidebar={collapsed ? "collapsed" : undefined} data-full-screen={fullScreen ? "" : undefined}>
      <aside data-slot="sidebar" id="workspace-sidebar" className="workspace-sidebar">
        <Brand /><Navigation {...shared} rail={collapsed} />
      </aside>
      <div data-slot="sidebar-inset" className="workspace-body">
        <header className="workspace-topbar">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger render={<Button className="lg:hidden" variant="outline" size="icon" />}
              aria-label="Open workspace menu"><PanelLeft aria-hidden="true" /></SheetTrigger>
            <SheetContent className="workspace-sheet">
              <SheetTitle className="sr-only">Workspace navigation</SheetTitle>
              <SheetDescription className="sr-only">Navigate the library, reviews and team settings.</SheetDescription>
              <SheetClose render={<Button className="absolute top-2 right-2" variant="ghost" size="icon" />}
                aria-label="Close workspace menu"><X aria-hidden="true" /></SheetClose>
              <Brand />
              <Navigation {...shared} onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <Tip label={sidebarLabel}>
            <Button className="workspace-collapse hidden lg:inline-flex" variant="ghost" size="icon" aria-label={sidebarLabel}
              aria-expanded={!collapsed} aria-controls="workspace-sidebar" onClick={toggle}>
              {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
            </Button>
          </Tip>
          <div className="workspace-tools">
            <CommandButton className="workspace-search" aria-label="Search workspace" active={!editorOpen} onClick={() => setSearching(true)}
              claims={() => searching || !otherDialogOpen()} onShortcut={() => setSearching((current) => !current)}>
              <Search size={16} aria-hidden="true" /><span className="command-button-label">Search</span>
            </CommandButton>
            {navigation.demo && <Badge variant="outline" className="workspace-context"><span aria-hidden="true" />Local demo</Badge>}
            <Tip label="Dark theme">
              <SwitchButton theme={theme} onThemeChange={(next, origin) => choose(next, origin)} />
            </Tip>
            <AccountMenu email={navigation.identity.email} role={navigation.identity.role} demo={navigation.demo}
              ending={navigation.ending} onSignOut={() => { setOpen(false); navigation.onSignOut(); }}
              preference={preference} onPreference={choose} />
          </div>
        </header>
        <main id="content" className="main" tabIndex={-1}>
          <RefreshReviewCount value={refreshReviewCount}><FullScreen value={fullScreenValue}>{children}</FullScreen></RefreshReviewCount>
        </main>
      </div>
    </div>
    <WorkspaceSearch open={searching} onOpenChange={setSearching} identity={navigation.identity} mcpConnect={navigation.mcpConnect}
      classificationEnabled={classificationEnabled} />
  </ToastProvider></TipProvider>;
};

/**
 * The shell's frame while the session loads: the sidebar card with the brand and the shape of its links, and the top bar
 * with the search pill's shape; the content area stays empty. It appears after 200ms, so a quick session check draws
 * nothing, and it folds to the rail as the shell will, so the sidebar doesn't move when the session arrives.
 */
export const ShellSkeleton = () => {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(true), 200);
    return () => window.clearTimeout(timer);
  }, []);
  return <div className="workspace-frame" data-sidebar={readCollapsed() ? "collapsed" : undefined}>
    {shown && <aside className="workspace-sidebar" aria-hidden="true">
      <Brand />
      <div className="workspace-links"><div className="workspace-link-group">
        {[0, 1, 2, 3, 4].map((link) => <div key={link} className="workspace-link">
          <span className="skeleton-line"><Skeleton style={{ inlineSize: "7rem" }} /></span>
        </div>)}
      </div></div>
    </aside>}
    <div className="workspace-body">
      {shown && <div className="workspace-topbar" aria-hidden="true">
        <div className="workspace-tools"><Skeleton className="skeleton-search rounded-(--radius-pill)" /></div>
      </div>}
      <main id="content" className="main" tabIndex={-1}><p className="sr-only" role="status">Loading your session…</p></main>
    </div>
  </div>;
};

export { Brand };
