import { Dialog } from "@base-ui/react/dialog";
import { Boxes, FileText, GitPullRequest, LayoutDashboard, Plug, Plus, Tags, Users, Workflow } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { canAuthor, kindNames, request, type Identity, type ItemPage, type ItemSummary } from "../shared/api/authoring.ts";
import { visibleText } from "../shared/text.ts";
import { ActionSearchBar, type CommandItem } from "../shared/ui/kokonut/action-search-bar.tsx";
import { links } from "./routes.ts";

type Destination = CommandItem & { href: string };
const iconProps = { size: 16, "aria-hidden": true } as const;
const shownResults = 8;

const pages = ({ identity, mcpConnect, classificationEnabled }: {
  identity: Identity; mcpConnect: boolean; classificationEnabled: boolean;
}): Destination[] => {
  const admin = identity.role === "admin";
  const page = (id: string, label: string, href: string, icon: ReactNode, keywords?: string[]): Destination =>
    ({ id: `page:${id}`, label, href, icon, group: "Pages", keywords });
  return [
    page("dashboard", "Dashboard", links.dashboard, <LayoutDashboard {...iconProps} />, ["home"]),
    page("library", "Library", links.library, <Boxes {...iconProps} />, ["standards", "catalog", "rules"]),
    page("changes", "Changes", links.changes, <GitPullRequest {...iconProps} />, ["reviews", "queue"]),
    page("workflows", "Workflows", links.workflows, <Workflow {...iconProps} />),
    ...admin ? [page("members", "Members", links.members, <Users {...iconProps} />, ["people", "roles"])] : [],
    ...admin && classificationEnabled ? [page("classification", "Classification", links.classification, <Tags {...iconProps} />)] : [],
    ...mcpConnect ? [page("connect-mcp", "Connect MCP", links.connectMcp, <Plug {...iconProps} />, ["token", "client"])] : [],
    ...canAuthor(identity) ? [{
      id: "action:new-draft", label: "New draft", href: links.newDraft, icon: <Plus {...iconProps} />, group: "Actions",
      keywords: ["create", "rule", "write"],
    }] : [],
  ];
};

const standard = (item: ItemSummary): Destination => ({
  id: `item:${item.key}`, label: visibleText(item.key), href: links.item(item.key), group: "Approved standards",
  icon: <FileText {...iconProps} />, hint: `${kindNames[item.kind]} · Approved v${item.approvedVersion}`, literal: true, matched: true,
  keywords: [item.id, ...(item.summary ? [visibleText(item.summary)] : [])],
});

/** Approved standards whose key or name matches, found by the catalog API a moment after typing stops. */
const useApprovedSearch = (query: string, enabled: boolean) => {
  const [found, setFound] = useState<{ query: string; items: ItemSummary[]; failed: boolean }>();
  const trimmed = query.trim();
  useEffect(() => {
    if (!enabled || trimmed.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      request<ItemPage>(`/items?${new URLSearchParams({ q: trimmed })}`, { signal: controller.signal }).then(({ items }) => {
        setFound({ query: trimmed, failed: false, items: items.filter(({ approvedVersion }) => approvedVersion !== null).slice(0, shownResults) });
      }, () => {
        if (!controller.signal.aborted) setFound({ query: trimmed, failed: true, items: [] });
      });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, enabled]);
  const current = trimmed.length >= 2 && found?.query === trimmed ? found : undefined;
  return { items: current?.items ?? [], failed: current?.failed ?? false, searching: enabled && trimmed.length >= 2 && !current };
};

/**
 * ⌘K for the whole workspace: jump to a page, start a draft, or open an approved standard by its key or name. It only
 * navigates; it never changes a standard. The workflow editor keeps its own ⌘K palette.
 */
export const WorkspaceSearch = ({ open, onOpenChange, identity, mcpConnect, classificationEnabled }: {
  open: boolean; onOpenChange: (open: boolean) => void; identity: Identity; mcpConnect: boolean; classificationEnabled: boolean;
}) => {
  const [query, setQuery] = useState("");
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const known = useMemo(() => pages({ identity, mcpConnect, classificationEnabled }), [identity, mcpConnect, classificationEnabled]);
  const approved = useApprovedSearch(query, open);
  const found = useMemo(() => approved.items.map(standard), [approved.items]);
  const items = useMemo(() => [...known, ...found], [known, found]);
  const recent = useMemo(() => recentIds.flatMap((id) => known.filter((item) => item.id === id)), [recentIds, known]);

  // Each search starts empty, however the last one closed (Escape, a choice, or ⌘K again).
  useEffect(() => { if (!open) setQuery(""); }, [open]);
  const close = (next: boolean) => onOpenChange(next);
  const go = (item: CommandItem) => {
    const destination = items.find(({ id }) => id === item.id);
    if (!destination) return;
    if (destination.group !== "Approved standards") setRecentIds((ids) => [destination.id, ...ids.filter((id) => id !== destination.id)].slice(0, 3));
    close(false);
    window.location.hash = destination.href;
  };

  return <Dialog.Root open={open} onOpenChange={close}>
    <Dialog.Portal>
      <Dialog.Backdrop className="review-backdrop" />
      <Dialog.Popup className="workspace-search-dialog" data-app-palette="" initialFocus={input}>
        <Dialog.Title className="sr-only">Search the workspace</Dialog.Title>
        <Dialog.Description className="sr-only">Go to a page, start a draft or open an approved standard by its key or name.</Dialog.Description>
        <ActionSearchBar inputRef={input} items={items} recent={query.trim() ? [] : recent} query={query} onQueryChange={setQuery}
          label="Search pages and approved standards" placeholder="Search pages and approved standards…"
          busy={approved.searching} notice={approved.failed ? "Couldn’t search approved standards. Pages are still listed." : undefined}
          onSelect={go} />
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
};
