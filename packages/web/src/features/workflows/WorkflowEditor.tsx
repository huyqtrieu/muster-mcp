import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog } from "@base-ui/react/dialog";
import { Menu } from "@base-ui/react/menu";
import { readLegacyInput, type WorkflowItem } from "@std/core";
import { ReactFlowProvider, useReactFlow, type Edge } from "@xyflow/react";
import {
  ArrowLeft, Bot, ClipboardPaste, Command as CommandIcon, Copy, Download, Ellipsis, Info, Keyboard, ListChecks, Map as MapIcon, Maximize, Maximize2,
  Minimize2, Network, Pencil, Redo2, Save, Send, Trash2, Undo2, UserCheck, X, ZoomIn, ZoomOut, type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApiError, canAuthor, isActor, itemPath, request } from "../../shared/api/authoring.ts";
import type { Identity, ItemDetail, SavedDraft } from "../../shared/api/authoring.ts";
import { links, routePath } from "../../app/routes.ts";
import type { RegisterDepartureGuard } from "../../app/use-workspace-navigation.ts";
import { useFullScreen } from "../../app/WorkspaceShell.tsx";
import { useWindowFill } from "../../shared/hooks/use-window-fill.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { Diagnostics, errorDiagnostics } from "../../shared/standards/diagnostics.tsx";
import { kindIcons } from "../../shared/standards/kind-icons.ts";
import { visibleText } from "../../shared/text.ts";
import { Empty, Failure, isNotFound, NotFound } from "../../shared/ui/feedback.tsx";
import { WorkflowSkeleton } from "../../shared/ui/skeletons.tsx";
import { DetailHeading } from "../../shared/ui/page-heading.tsx";
import { Badge, Button, buttonVariants, cn } from "../../shared/ui/primitives.tsx";
import { versionCopy } from "../../shared/standards/version-copy.ts";
import { VersionState } from "../../shared/standards/version-state.tsx";
import { SaveStatus, useSaveStatus } from "../../shared/ui/kokonut/save-status.tsx";
import { DockButton, ToolDock } from "../../shared/ui/kokonut/tool-dock.tsx";
import { useToast } from "../../shared/ui/kokonut/promise-toast.tsx";
import { SubmitDraft } from "../catalog/SubmitDraft.tsx";
import { Canvas, dialogOpen, type CanvasCommands } from "./Canvas.tsx";
import { CommandPalette, type Command } from "./CommandPalette.tsx";
import { DownloadDialog } from "./DownloadConfiguration.tsx";
import {
  autoLayout, COLUMN_STEP, copySteps, edgeId, freeSpot, GRID, newConnection, NODE_SIZE, pasteClip, selectedSteps, snapPoint,
  useGraphHistory, type Clip, type Point,
} from "./graph.ts";
import { clampWidth, drawerWidth, Inspector, type FieldRequest } from "./Inspector.tsx";
import { approvedIds, useApprovedItemsCheck } from "./ItemChoice.tsx";
import { AddStepMenu, newStep, Palette } from "./Palette.tsx";
import { mod, ShortcutSheet } from "./Shortcuts.tsx";
import { stepTypes, type StepNodeType, type StepType } from "./StepNode.tsx";
import { stepIssues, ValidationPanel, workflowDiagnostics, type IssueTarget } from "./ValidationPanel.tsx";
import { centreOn, fitAll, fitWorkflow, motion, panIntoView, viewArea, zoomIn, zoomOut, zoomTo } from "./view.ts";

type EditorProps = { identity: Identity; registerDepartureGuard: RegisterDepartureGuard };

/**
 * Opens a saved workflow by key, or, when the key is null, a new unsaved workflow built from `starter`. A new workflow
 * counts edits against `baseline` (the item as first opened) and can hand its edits back through `onChangeIdentity`
 * when its ID turns out to be taken.
 */
type NewWorkflowProps = { itemKey: null; starter: WorkflowItem; baseline?: WorkflowItem; onChangeIdentity?: (item: WorkflowItem) => void };
export const WorkflowEditor = (props: EditorProps & ({ itemKey: string } | NewWorkflowProps)) => {
  const { identity, registerDepartureGuard } = props;
  return <>
    <div className="workflow-back"><a className="detail-link" href={links.workflows}><ArrowLeft size={15} aria-hidden="true" />Back to workflows</a></div>
    {props.itemKey === null
      ? <EditorWorkspace initial={props.starter} baseline={props.baseline} onChangeIdentity={props.onChangeIdentity}
        identity={identity} registerDepartureGuard={registerDepartureGuard} />
      : <SavedWorkflow itemKey={props.itemKey} identity={identity} registerDepartureGuard={registerDepartureGuard} />}
  </>;
};

const SavedWorkflow = ({ itemKey, ...props }: EditorProps & { itemKey: string }) => {
  const { state, reload } = useResource<ItemDetail>(itemPath(itemKey));
  if ("loading" in state) return <WorkflowSkeleton />;
  if ("error" in state) return isNotFound(state.error)
    ? <NotFound what={<>No workflow has the key <code>{visibleText(itemKey)}</code>.</>}>
      <p><a href={links.workflows}>Browse workflows</a> or check the link you followed.</p>
    </NotFound>
    : <Failure error={state.error} retry={reload} />;
  const item = (state.data.draft ?? state.data.approved)?.item;
  if (item?.kind !== "workflow") return <Empty>This item isn’t a workflow, so it can’t open in the workflow editor.</Empty>;
  return <EditorWorkspace detail={state.data} initial={item} onReload={reload} {...props} />;
};

/**
 * Steps saved before a step could take several inputs carry `input: "x"`; the editor reads it as `inputs: ["x"]`, as the
 * server does. A step that sets both stays as it is, so validation reports the conflict instead of the editor dropping one.
 */
const withInputs = (item: WorkflowItem): WorkflowItem => ({
  ...item,
  steps: item.steps.map((step) => {
    const read = readLegacyInput(step);
    return read.both ? step : read.step;
  }),
});

/** Steps without a saved position get one from auto-layout, so the canvas never stacks them at the origin. */
const withLayout = (item: WorkflowItem): WorkflowItem => {
  const layout = item.layout ?? {};
  return item.steps.every((step) => layout[step.id]) ? item : { ...item, layout: { ...autoLayout(item), ...layout } };
};


/** Positions don't change what validation finds, so a drag doesn't re-run it: this keeps the last item whose content matched. */
const useContent = (item: WorkflowItem): WorkflowItem => {
  const last = useRef(item);
  const { layout: _layout, ...content } = item;
  const { layout: _before, ...before } = last.current;
  const keys = Object.keys(content) as (keyof typeof content)[];
  const same = keys.length === Object.keys(before).length && keys.every((key) => content[key] === before[key as keyof typeof before]);
  if (!same) last.current = item;
  return last.current;
};

/** Steps copied with ⌘C or Copy stay available to paste into any workflow opened in this tab. */
let clipboard: Clip | undefined;

const conditionText = { approved: "approved", changes_requested: "changes are requested", passed: "it passes", failed: "it fails" } as const;
const typeIcons: Record<StepType, LucideIcon> = { agent: Bot, gate: UserCheck, check: ListChecks };
/** The details drawer's width in pixels. The key once held whether the old side column was hidden; that value now reads as the default. */
const drawerKey = "muster.workflow-inspector";
const minimapKey = "muster.workflow-minimap";
const stored = (key: string) => {
  try { return window.localStorage.getItem(key); } catch { return null; }
};
const store = (key: string, value: string | null) => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch { /* Storage can be unavailable; the choice then lasts for this page only. */ }
};

/** `onReload` replaces the editor with the latest saved draft, discarding edits. */
type WorkspaceProps = EditorProps & {
  detail?: ItemDetail; initial: WorkflowItem; baseline?: WorkflowItem; onReload?: () => void; onChangeIdentity?: (item: WorkflowItem) => void;
};

const EditorWorkspace = (props: WorkspaceProps) => (
  <ReactFlowProvider><EditorBody {...props} /></ReactFlowProvider>
);

/**
 * What the details drawer edits. Selecting on the canvas never changes it: only an explicit "Edit details" (the step's
 * menu, Enter on a step, the command palette) or a validation finding does, so the editing target never switches
 * silently. Undefined means the workflow's own details.
 */
type Inspected = { step: string } | { edgeIndex: number } | undefined;

const EditorBody = ({ detail, initial, baseline, identity, registerDepartureGuard, onReload, onChangeIdentity }: WorkspaceProps) => {
  const [start] = useState(() => withLayout(withInputs(initial)));
  const [base] = useState(() => baseline ? withLayout(withInputs(baseline)) : start);
  const { state, dispatch, undo, redo, canUndo, canRedo, dirty } = useGraphHistory(start, base);
  const { item, selected } = state;
  const flow = useReactFlow<StepNodeType, Edge>();
  const { screenToFlowPosition } = flow;
  const canvasRef = useRef<HTMLDivElement>(null);
  // The canvas runs from wherever the toolbar leaves it to the window's bottom, whatever shows above it.
  const editorRef = useRef<HTMLDivElement>(null);
  useWindowFill(editorRef, ".workflow-canvas");
  const { fullScreen, setFullScreen } = useFullScreen();
  const toggleFullScreen = () => setFullScreen(!fullScreen);
  // Full screen belongs to this editor: leaving it (another page, another workflow) brings the shell back.
  useEffect(() => () => setFullScreen(false), [setFullScreen]);
  // In full screen the toolbar floats over the canvas, and the palette and the drawer sit below it.
  useEffect(() => {
    const editor = editorRef.current;
    const bar = editor?.querySelector<HTMLElement>(".workflow-bar");
    if (!editor || !bar) return;
    const observer = new ResizeObserver(() => editor.style.setProperty("--workflow-bar-height", `${bar.offsetHeight}px`));
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  /** Whether the validation findings list shows under the toolbar. */
  const [findingsOpen, setFindingsOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [focusStep, setFocusStep] = useState<string>();
  const [viewRequest, setViewRequest] = useState<{ fit: "start" | "all" }>();
  const [departure, setDeparture] = useState<{ leave: () => void; stay: () => void }>();
  const leaving = useRef(false);
  const stayButton = useRef<HTMLButtonElement>(null);
  const refocusCanvas = useRef(false);
  const [renaming, setRenaming] = useState<string>();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [minimap, setMinimap] = useState(() => stored(minimapKey) === "shown");
  const [width, setWidth] = useState(() => {
    const saved = Number.parseInt(stored(drawerKey) ?? "", 10);
    return Number.isFinite(saved) ? clampWidth(saved) : drawerWidth.initial;
  });
  const pastes = useRef(0);

  const [saved, setSaved] = useState<SavedDraft>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [review, setReview] = useState(detail?.review ?? null);
  const [approved, setApproved] = useState(detail?.approved ?? null);
  const key = detail?.key ?? `workflow:${item.id}`;
  const draft = saved?.draft ?? detail?.draft ?? null;
  const pending = draft !== null && draft.version !== approved?.version ? draft : null;
  const activeReview = pending && review?.version === pending.version ? review : null;
  const canSubmit = canAuthor(identity) && pending !== null && isActor(identity, pending.author) && !activeReview;
  const content = useContent(item);
  // Re-validate reloads the approved Skills and Templates the draft is checked against, then checks it again.
  const [recheck, setRecheck] = useState(0);
  const skillCheck = useApprovedItemsCheck("skill", recheck);
  const templateCheck = useApprovedItemsCheck("template", recheck);
  const skills = skillCheck.items;
  const templates = templateCheck.items;
  const validating = recheck > 0 && (skillCheck.revision !== recheck || templateCheck.revision !== recheck);
  const catalog = useMemo(() => ({ skills: approvedIds(skills), templates: approvedIds(templates) }), [skills, templates]);
  const diagnostics = useMemo(() => workflowDiagnostics(content, catalog), [content, catalog]);
  const issues = useMemo(() => stepIssues(diagnostics), [diagnostics]);
  const blocked = diagnostics.some(({ severity }) => severity === "error");
  const blockedHint = useId();
  const stale = error instanceof ApiError && error.status === 412;
  const [downloading, setDownloading] = useState(false);
  const [inspected, setInspected] = useState<Inspected>();
  /** The drawer opens only after an explicit action, and keeps its target while closed so it can slide out unchanged. */
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** The step field the last chosen finding names, which the drawer brings into view (opening its fold) and focuses. */
  const [fieldRequest, setFieldRequest] = useState<FieldRequest>();
  /** What had focus when the drawer opened on the workflow's details, to return to when it closes. */
  const opener = useRef<HTMLElement | null>(null);
  const hasSelection = selected.step !== undefined || selected.edge !== undefined || selected.steps !== undefined;
  /** The More actions menu's button, where focus returns when the download dialog it opened closes. */
  const moreButton = useRef<HTMLButtonElement>(null);
  const saveState = useSaveStatus({ dirty, saving: busy, edits: item });
  const toast = useToast();
  const labelOf = (id: string) => visibleText(item.steps.find((step) => step.id === id)?.label ?? id);
  const announce = setAnnouncement;
  const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

  const nodeElement = (id: string) => canvasRef.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`) ?? null;
  /** Below 40rem the drawer covers the canvas's whole width. */
  const fullWidth = () => window.matchMedia("(max-width: 40rem)").matches;

  /**
   * Pans (and if it must, scrolls the page) so a step sits in the part of the canvas the details drawer leaves uncovered.
   * The page scrolls only when too little of the canvas is on screen to show the step at all.
   */
  const keepVisible = (id: string) => {
    const canvas = canvasRef.current;
    const node = nodeElement(id);
    if (!canvas || !node) return;
    const topbar = document.querySelector(".workspace-topbar")?.getBoundingClientRect().bottom ?? 0;
    const margin = GRID;
    const box = canvas.getBoundingClientRect();
    if (Math.min(box.bottom, window.innerHeight) - Math.max(box.top, topbar) < node.getBoundingClientRect().height + margin * 2) {
      window.scrollBy({ top: box.top - topbar - margin, behavior: "instant" });
    }
    const area = viewArea(canvas, margin);
    panIntoView(flow, id, { ...area, top: Math.max(area.top, topbar + margin), bottom: Math.min(area.bottom, window.innerHeight - margin) });
  };

  /** Opens a step in the details drawer with its label field focused, panning the step clear of the drawer. */
  const edit = (id: string) => {
    // A finding's field request is spent once shown; left in place, reopening its step would reopen the fold and scroll to it.
    setFieldRequest(undefined);
    dispatch({ type: "select", step: id });
    setInspected({ step: id });
    setDrawerOpen(true);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      keepVisible(id);
      // The drawer stays mounted from step to step, so it starts again at the top, where Label is.
      document.querySelector(".workflow-drawer .workflow-drawer-body")?.scrollTo({ top: 0 });
      document.querySelector<HTMLInputElement>(".workflow-drawer .workflow-step-fields input")?.focus({ preventScroll: true });
    }));
  };

  const showDetails = () => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setFieldRequest(undefined);
    setInspected(undefined);
    setDrawerOpen(true);
    // Focus lands on the heading, so the drawer is announced without a ring on its first field.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".workflow-drawer-head h2")?.focus({ preventScroll: true }));
  };

  /** Closes the drawer and returns focus to what it showed: the step or connection on the canvas, or what opened it. */
  const closeDetails = () => {
    setDrawerOpen(false);
    setFieldRequest(undefined);
    const step = inspected && "step" in inspected ? inspected.step : undefined;
    const edge = inspected && "edgeIndex" in inspected ? item.edges[inspected.edgeIndex] : undefined;
    if (step !== undefined && item.steps.some((entry) => entry.id === step)) return setFocusStep(step);
    const target = edge ? canvasRef.current?.querySelector<SVGElement>(`.react-flow__edge[data-id="${CSS.escape(edgeId(edge))}"]`)
      : opener.current?.isConnected ? opener.current : null;
    (target ?? canvasRef.current)?.focus({ preventScroll: true });
  };
  const resize = (next: number) => {
    setWidth(next);
    store(drawerKey, String(next));
  };

  /** Where a step added without a point lands: right of the selected step, or the middle of the view, clear of others. */
  const placeFor = (from?: string): Point => {
    const after = from !== undefined ? item.layout?.[from] : undefined;
    if (after) return freeSpot(item, { x: after.x + COLUMN_STEP, y: after.y });
    const box = canvasRef.current?.getBoundingClientRect();
    const centre = box ? screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 }) : { x: 0, y: 0 };
    return freeSpot(item, { x: centre.x - NODE_SIZE.width / 2, y: centre.y - NODE_SIZE.height / 2 });
  };

  const addStep = (type: StepType, at?: Point, from?: string) => {
    const step = newStep(item, type);
    const point = at ? snapPoint(at) : placeFor(from);
    const link = from !== undefined && item.steps.some((entry) => entry.id === from)
      ? { id: from, ...newConnection({ ...item, steps: [...item.steps, step] }, from, step.id) } : undefined;
    dispatch({ type: "add-step", step, at: point, ...(link ? { from: link } : {}) });
    if (!at || link) setFocusStep(step.id);
    announce(link
      ? `Added ${visibleText(step.label)} after ${labelOf(link.id)}.${link.when ? ` It runs when ${conditionText[link.when]}.` : ""}`
      : `Added ${visibleText(step.label)}.`);
  };

  const connect = (from: string, to: string) => {
    const extra = newConnection(item, from, to);
    if (item.edges.some((edge) => edgeId(edge) === edgeId({ from, to, ...extra }))) {
      announce(`${labelOf(from)} already connects to ${labelOf(to)}.`);
      return;
    }
    dispatch({ type: "connect", from, to, ...extra });
    announce([
      `Connected ${labelOf(from)} to ${labelOf(to)}.`,
      extra.when && `It runs when ${conditionText[extra.when]}.`,
      extra.max_rounds && `It loops back at most ${extra.max_rounds} times.`,
    ].filter(Boolean).join(" "));
  };

  const remove = (ids: { steps: string[]; edges: string[] }) => {
    const removedEdges = item.edges.filter((edge) => ids.edges.includes(edgeId(edge)));
    const names = [...ids.steps.map(labelOf), ...removedEdges.map((edge) => `the connection from ${labelOf(edge.from)} to ${labelOf(edge.to)}`)];
    if (!names.length) return;
    refocusCanvas.current = true;
    dispatch({ type: "remove", ids });
    announce(`Removed ${names.join(", ")}.`);
  };

  const rename = (id: string, label: string | null) => {
    setRenaming(undefined);
    setFocusStep(id);
    const step = item.steps.find((entry) => entry.id === id);
    if (label === null || !step) return;
    const next = label.trim();
    if (!next || next === step.label) return;
    dispatch({ type: "update-step", id, patch: { label: next } });
    announce(`Renamed ${visibleText(step.label)} to ${visibleText(next)}.`);
  };

  const insert = (clip: Clip | undefined, place: Parameters<typeof pasteClip>[2], verb: string) => {
    if (!clip) return;
    const action = pasteClip(item, clip, place);
    dispatch(action);
    const first = action.steps[0];
    if (first) setFocusStep(first.id);
    announce(`${verb} ${action.steps.length === 1 && first ? visibleText(first.label) : count(action.steps.length, "step")}.`);
  };
  const copy = (ids: string[]) => {
    clipboard = copySteps(item, ids);
    pastes.current = 0;
    if (clipboard) announce(`Copied ${count(clipboard.steps.length, "step")}.`);
  };
  const paste = (at?: Point) => {
    pastes.current += 1;
    const shift = GRID * 2 * pastes.current;
    insert(clipboard, at ? { at } : { offset: { x: shift, y: shift } }, "Pasted");
  };
  const duplicate = (ids: string[]) => insert(copySteps(item, ids), { offset: { x: GRID * 2, y: GRID * 2 } }, "Duplicated");
  const selectAll = () => {
    const ids = item.steps.map((step) => step.id);
    dispatch(ids.length === 1 ? { type: "select", step: ids[0] } : { type: "select", steps: ids });
    if (ids.length) announce(`Selected ${count(ids.length, "step")}.`);
  };
  const layOut = () => {
    dispatch({ type: "auto-layout" });
    setViewRequest({ fit: "start" });
    announce("Laid out the steps from left to right.");
  };
  const goTo = (id: string) => {
    dispatch({ type: "select", step: id });
    centreOn(flow, [id]);
    setFocusStep(id);
  };
  /**
   * The opening view, Fit view and the view after auto-layout: the whole workflow at 85% to 100%. One too wide for that
   * opens from its first step, and the minimap shows (for this visit, not as the saved preference) so the rest can be found.
   * Either way the steps are placed clear of the minimap.
   */
  const fitView = (animate = true) => {
    if (!fitWorkflow(flow, canvasRef.current, animate, minimap)) setMinimap(true);
  };
  // Entering or leaving full screen resizes the canvas, so the view is fitted again once the new size is laid out.
  const fittedScreen = useRef(fullScreen);
  useEffect(() => {
    if (fittedScreen.current === fullScreen) return;
    fittedScreen.current = fullScreen;
    const frame = requestAnimationFrame(() => fitView());
    return () => cancelAnimationFrame(frame);
  });
  const toggleMinimap = () => setMinimap((shown) => {
    store(minimapKey, shown ? null : "shown");
    return !shown;
  });

  /** Selects a step or connection a finding points at, brings it into view and focuses it. */
  const reveal = (target: IssueTarget, field?: string) => {
    dispatch({ type: "select", ...target });
    // A connection is followed by its position, since setting its condition changes its ID.
    setInspected("step" in target ? target : { edgeIndex: item.edges.findIndex((entry) => edgeId(entry) === target.edge) });
    // A full-width drawer would hide the finding it opens on, so on a phone the details wait for Edit details.
    const opensDrawer = !fullWidth();
    if (opensDrawer) setDrawerOpen(true);
    // A finding about a step field hands focus on to that field once the drawer shows it; otherwise the canvas keeps it.
    setFieldRequest(opensDrawer && "step" in target && field !== undefined ? { step: target.step, field, at: Date.now() } : undefined);
    const edge = "edge" in target ? item.edges.find((entry) => edgeId(entry) === target.edge) : undefined;
    const ids = "step" in target ? [target.step] : edge ? [edge.from, edge.to] : [];
    // Centred on the whole canvas first, then moved clear of the drawer if it lands under it.
    void centreOn(flow, ids).then(() => ids[0] !== undefined && keepVisible(ids[0]));
    const selector = "step" in target ? `.react-flow__node[data-id="${CSS.escape(target.step)}"]`
      : `.react-flow__edge[data-id="${CSS.escape(target.edge)}"]`;
    canvasRef.current?.querySelector<HTMLElement | SVGElement>(selector)?.focus({ preventScroll: true });
    // On a window too short for the whole canvas the page scrolls, so bring the canvas back on screen.
    canvasRef.current?.scrollIntoView({ block: "nearest", behavior: motion() ? "smooth" : "auto" });
  };

  const save = async () => {
    if (busy) return;
    if (blocked) {
      // Saving from the keyboard while errors block it opens the findings and moves to the first one instead.
      setFindingsOpen(true);
      requestAnimationFrame(() =>
        (document.querySelector<HTMLElement>("button.workflow-validation-row") ?? document.querySelector<HTMLElement>(".workflow-validation"))?.focus());
      return;
    }
    const sent = item;
    setBusy(true);
    setError(undefined);
    try {
      const result = await toast.promise(request<SavedDraft>(`${itemPath(key)}/draft`, {
        method: "PUT", ifMatch: draft?.etag ?? "*", body: sent,
      }), {
        loading: "Saving draft", waiting: visibleText(key),
        success: (saved) => [`Draft v${saved.draft.version} saved`, visibleText(saved.key)],
        // The editor reports a failure in place, with the server's diagnostics.
        error: false,
      });
      dispatch({ type: "mark-saved", item: sent });
      // A new workflow now has a key; reopen it there so the address and the review controls match the saved draft.
      if (!detail) {
        leaving.current = true;
        window.location.replace(links.workflow(result.key));
      }
      else setSaved(result);
    } catch (error) {
      setError(error);
      // What went wrong is reported above the toolbar, which full screen hides.
      setFullScreen(false);
    } finally {
      setBusy(false);
    }
  };

  // The latest of everything the canvas and step cards call, behind functions that never change, so a step card only
  // re-renders when its own step does.
  const latest = useRef({ addStep, connect, remove, rename, copy, paste, duplicate, selectAll, layOut, edit, item });
  latest.current = { addStep, connect, remove, rename, copy, paste, duplicate, selectAll, layOut, edit, item };
  const commands = useMemo<CanvasCommands>(() => ({
    addStep: (type, at, from) => latest.current.addStep(type, at, from),
    connect: (from, to) => latest.current.connect(from, to),
    targetsFor: (id) => {
      const { item: now } = latest.current;
      const linked = new Set(now.edges.filter((edge) => edge.from === id).map((edge) => edge.to));
      return now.steps.filter((other) => other.id !== id && !linked.has(other.id)).map(({ id: other, label }) => ({ id: other, label }));
    },
    remove: (id) => latest.current.remove({ steps: [id], edges: [] }),
    removeIds: (ids) => latest.current.remove(ids),
    edit: (id) => latest.current.edit(id),
    startRename: (id) => {
      dispatch({ type: "select", step: id });
      setRenaming(id);
    },
    rename: (id, label) => latest.current.rename(id, label),
    duplicate: (id) => latest.current.duplicate([id]),
    duplicateSteps: (ids) => latest.current.duplicate(ids),
    addAfter: (id, type) => latest.current.addStep(type, undefined, id),
    copy: (ids) => latest.current.copy(ids),
    paste: (at) => latest.current.paste(at),
    canPaste: () => clipboard !== undefined,
    selectAll: () => latest.current.selectAll(),
    autoLayout: () => latest.current.layOut(),
  }), [dispatch]);

  // Editor keys work from anywhere on the page, except while typing in a field (save and zoom work there too), and never
  // behind an open dialog, where they would change the workflow out of sight.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const command = (event.metaKey || event.ctrlKey) && !event.altKey;
      const target = event.target instanceof Element ? event.target : null;
      const typing = target?.closest("input, textarea, select, [contenteditable]");
      const inPopup = target?.closest('[role="menu"], [role="listbox"]');
      if (dialogOpen()) {
        // Saving waits for the dialog to close, and the browser's own undo would still reach a field behind the dialog,
        // so both stop here (the dialog's own fields keep their undo).
        if (command && (key === "s" || (!typing && (key === "z" || key === "y")))) event.preventDefault();
        return;
      }
      if (command) {
        const run = (action: () => void) => {
          event.preventDefault();
          action();
        };
        if (key === "s") return run(() => void save());
        if (key === "k") return run(() => setPaletteOpen(true));
        if (key === "=" || key === "+") return run(() => zoomIn(flow));
        if (key === "-" || key === "_") return run(() => zoomOut(flow));
        if (key === "0") return run(() => fitView());
        if (key === "1") return run(() => zoomTo(flow, 1));
        if (typing || inPopup) return;
        if (key === "z" || (key === "y" && event.ctrlKey)) return run(() => (key === "y" || event.shiftKey ? redo() : undo()));
        const steps = selectedSteps(selected);
        if (key === "a") return run(selectAll);
        if (key === "d" && steps.length) return run(() => duplicate(steps));
        // Copy leaves text the reader selected on the page to the browser.
        if (key === "c" && steps.length && (window.getSelection()?.isCollapsed ?? true)) return run(() => copy(steps));
        if (key === "v" && clipboard) return run(() => paste());
        return;
      }
      if (event.key === "Escape" && !event.defaultPrevented && !inPopup && !renaming) {
        // Escape inside the drawer closes it; on the canvas it clears the selection and leaves the drawer open. In full
        // screen it closes the findings or the drawer first, then leaves full screen.
        if (target?.closest(".workflow-drawer")) return closeDetails();
        if (typing) return;
        if (findingsOpen) return setFindingsOpen(false);
        if (fullScreen) return drawerOpen ? closeDetails() : setFullScreen(false);
        if (hasSelection) dispatch({ type: "select" });
        return;
      }
      if (typing || inPopup) return;
      if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen(true);
      }
      // F switches full screen, but not from the drawer, whose choices and checkboxes may take a letter.
      if (key === "f" && !event.altKey && !target?.closest(".workflow-drawer, [role='combobox']")) {
        event.preventDefault();
        toggleFullScreen();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  // A step added or renamed from the keyboard takes focus once React Flow has measured and shown it.
  useEffect(() => {
    if (focusStep === undefined) return;
    let frame = 0;
    let tries = 0;
    const attempt = () => {
      const node = nodeElement(focusStep);
      if (node && getComputedStyle(node).visibility !== "hidden") {
        node.focus();
        setFocusStep(undefined);
      } else if (++tries < 30) frame = requestAnimationFrame(attempt);
    };
    frame = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(frame);
  }, [focusStep]);

  // A drawer whose step or connection is removed (or undone away) has nothing left to edit, so it closes.
  useEffect(() => {
    if (!drawerOpen || !inspected) return;
    const gone = "step" in inspected ? !item.steps.some((step) => step.id === inspected.step) : item.edges[inspected.edgeIndex] === undefined;
    if (gone) setDrawerOpen(false);
  }, [drawerOpen, inspected, item]);

  // Removing the focused step would drop focus to the page, so it returns to the canvas.
  useEffect(() => {
    if (!refocusCanvas.current) return;
    refocusCanvas.current = false;
    let frame = 0;
    let tries = 0;
    // React Flow drops the removed node from the page a frame or more later, so keep checking while focus is still on a node.
    const check = () => {
      const active = document.activeElement;
      if (!active || active === document.body) canvasRef.current?.focus();
      else if (active.closest(".react-flow__node") && ++tries < 30) frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [item]);

  useEffect(() => {
    if (!viewRequest) return;
    // "all" shows every step, zooming out if it must; after auto-layout the workflow is fitted at a readable size.
    if (viewRequest.fit === "all") fitAll(flow);
    else if (!fitWorkflow(flow, canvasRef.current, true)) setMinimap(true);
  }, [viewRequest, flow]);

  // Unsaved edits hold the page: leaving through a link, the navigation or sign-out asks first, and closing the tab warns.
  useLayoutEffect(() => {
    if (!dirty) return;
    const here = routePath(window.location.hash);
    const unregister = registerDepartureGuard({
      blocks: (destination) => !leaving.current && (destination.kind === "sign-out" || routePath(destination.hash) !== here),
      confirm: setDeparture,
    });
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      unregister();
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty, registerDepartureGuard]);

  const group = selectedSteps(selected);
  const single = selected.step !== undefined ? item.steps.find((step) => step.id === selected.step) : undefined;
  const paletteCommands = (): Command[] => {
    const icon = (Icon: LucideIcon) => <Icon size={16} aria-hidden="true" />;
    const m = mod();
    const singleLabel = single ? visibleText(single.label) : "";
    const targets = single ? commands.targetsFor(single.id) : [];
    return [
      ...(["agent", "gate", "check"] as const).map((type): Command => ({
        id: `add-${type}`, group: "Add", icon: icon(typeIcons[type]),
        label: single ? `Add ${stepTypes[type].name.toLowerCase()} after ${singleLabel}` : `Add ${stepTypes[type].name.toLowerCase()}`,
        keywords: "new step create", run: () => addStep(type, undefined, single?.id),
      })),
      ...(single ? [
        {
          id: "connect", group: "Selected step", label: `Connect ${singleLabel} to…`, keywords: "link edge arrow", disabled: targets.length === 0,
          page: {
            title: `Connect ${singleLabel} to…`,
            commands: targets.map((target): Command => ({
              id: `connect-${target.id}`, group: "Steps", label: visibleText(target.label), keywords: target.id,
              run: () => connect(single.id, target.id),
            })),
          },
        },
        { id: "edit", group: "Selected step", label: `Edit details of ${singleLabel}`, shortcut: "Enter", icon: icon(Pencil), run: () => edit(single.id) },
        { id: "rename", group: "Selected step", label: `Rename ${singleLabel}`, shortcut: "F2", run: () => commands.startRename(single.id) },
      ] satisfies Command[] : []),
      ...(group.length ? [
        { id: "duplicate", group: "Selected step", label: group.length > 1 ? `Duplicate ${group.length} steps` : `Duplicate ${singleLabel}`, shortcut: `${m}D`, icon: icon(Copy), run: () => duplicate(group) },
        { id: "copy", group: "Selected step", label: group.length > 1 ? `Copy ${group.length} steps` : `Copy ${singleLabel}`, shortcut: `${m}C`, run: () => copy(group) },
        { id: "delete", group: "Selected step", label: group.length > 1 ? `Delete ${group.length} steps` : `Delete ${singleLabel}`, shortcut: "Delete", icon: icon(Trash2), run: () => remove({ steps: group, edges: [] }) },
      ] satisfies Command[] : []),
      ...item.steps.map((step): Command => ({
        id: `go-${step.id}`, group: "Go to step", label: visibleText(step.label), keywords: `${step.id} ${stepTypes[step.type].name} go find`,
        icon: icon(typeIcons[step.type]), run: () => goTo(step.id),
      })),
      { id: "layout", group: "View", label: "Auto-layout", keywords: "arrange tidy", icon: icon(Network), run: layOut },
      { id: "fit", group: "View", label: "Fit view", keywords: "zoom all", shortcut: `${m}0`, icon: icon(Maximize), run: () => fitView() },
      { id: "zoom-100", group: "View", label: "Zoom to 100%", keywords: "actual size reset", shortcut: `${m}1`, run: () => zoomTo(flow, 1) },
      { id: "zoom-in", group: "View", label: "Zoom in", shortcut: `${m}=`, icon: icon(ZoomIn), run: () => zoomIn(flow) },
      { id: "zoom-out", group: "View", label: "Zoom out", shortcut: `${m}−`, icon: icon(ZoomOut), run: () => zoomOut(flow) },
      { id: "minimap", group: "View", label: minimap ? "Hide minimap" : "Show minimap", icon: icon(MapIcon), run: toggleMinimap },
      { id: "full-screen", group: "View", label: fullScreen ? "Exit full screen" : "Full screen", keywords: "maximize window focus", shortcut: "F",
        icon: icon(fullScreen ? Minimize2 : Maximize2), run: toggleFullScreen },
      { id: "undo", group: "Edit", label: "Undo", shortcut: `${m}Z`, icon: icon(Undo2), disabled: !canUndo, run: undo },
      { id: "redo", group: "Edit", label: "Redo", shortcut: m === "⌘" ? "⇧⌘Z" : "Ctrl+Y", icon: icon(Redo2), disabled: !canRedo, run: redo },
      { id: "select-all", group: "Edit", label: "Select all steps", shortcut: `${m}A`, disabled: !item.steps.length, run: selectAll },
      { id: "paste", group: "Edit", label: "Paste steps", shortcut: `${m}V`, icon: icon(ClipboardPaste), disabled: !clipboard, run: () => paste() },
      { id: "save", group: "Workflow", label: "Save draft", shortcut: `${m}S`, icon: icon(Save), disabled: busy || blocked, run: () => void save() },
      ...(canSubmit && pending ? [{ id: "submit", group: "Workflow", label: "Submit for review", icon: icon(Send), run: () => setSubmitOpen(true) }] : []),
      ...(detail ? [{ id: "download", group: "Workflow", label: "Download configuration", icon: icon(Download), run: () => setDownloading(true) }] : []),
      { id: "details", group: "Workflow", label: "Workflow details", keywords: "name description role", icon: icon(Info), run: showDetails },
      { id: "shortcuts", group: "Help", label: "Show keyboard shortcuts", shortcut: "?", icon: icon(Keyboard), run: () => setShortcutsOpen(true) },
    ];
  };

  return <div ref={editorRef} className="workflow-editor">
    <DetailHeading title={visibleText(item.name)} icon={kindIcons.workflow}
      identity={visibleText(key)} badges={detail
        ? <VersionState approvedVersion={approved?.version} draftVersion={pending?.version} inReview={!!activeReview} />
        : <Badge variant="secondary">Not saved</Badge>}
      meta={<span>{!approved ? versionCopy.agentsGetNothing
        : activeReview && pending ? versionCopy.agentsGetWhileReview(approved.version, pending.version)
        : versionCopy.agentsGet(approved.version)}</span>} />
    {activeReview && pending && <div className="notice warning" role="note">
      Draft v{pending.version} is in review. <a href={links.change(activeReview.changeId)}>Open the Change</a>.
      {" "}Saving edits here creates v{pending.version + 1}, which isn’t part of that review.
    </div>}
    {saved && <p className="notice" role="status">Draft v{saved.draft.version} saved.</p>}
    {saved && <Diagnostics entries={saved.warnings} title="Save warnings" />}
    {stale ? <div className="notice error flow" role="alert">
      {detail ? <>
        <p>This draft changed since you opened it. Your edits are still here.</p>
        <p>Copy anything you want to keep before replacing this editor with the latest saved draft.</p>
        <div><Button type="button" variant="outline" onClick={onReload}>Discard edits and load latest draft</Button></div>
      </> : <>
        <p>
          <code>{visibleText(key)}</code> already exists, so this workflow can’t be saved under that ID. Your steps are still here.
          {onChangeIdentity ? " Change the name and ID to save it as a new workflow, or open the existing one from " : " Open the existing workflow from "}
          <a href={links.workflows}>Workflows</a>.
        </p>
        {onChangeIdentity && <div><Button type="button" variant="outline" onClick={() => onChangeIdentity(item)}>Change name and ID</Button></div>}
      </>}
    </div> : error !== undefined && <>
      <Failure error={error} />
      <Diagnostics entries={errorDiagnostics(error)} title="Server diagnostics" />
    </>}
    <div className="workflow-bar"><ToolDock className="workflow-actions" aria-label="Workflow actions">
      <div className="workflow-actions-group workflow-actions-edit">
        <AddStepMenu onAdd={(type) => addStep(type)} />
        <DockButton type="button" size="icon" aria-label="Undo" tip="Undo" shortcut={[mod(), "Z"]}
          aria-keyshortcuts="Meta+Z Control+Z" disabled={!canUndo} onClick={undo}><Undo2 aria-hidden="true" /></DockButton>
        <DockButton type="button" size="icon" aria-label="Redo" tip="Redo" shortcut={mod() === "⌘" ? ["⇧", "⌘", "Z"] : ["Ctrl", "Y"]}
          aria-keyshortcuts="Meta+Shift+Z Control+Y" disabled={!canRedo} onClick={redo}><Redo2 aria-hidden="true" /></DockButton>
        <DockButton type="button" tip="Workflow details" aria-expanded={drawerOpen && inspected === undefined} onClick={showDetails}>
          <Info aria-hidden="true" /><span className="workflow-action-label workflow-details-label" data-early="">Workflow details</span>
        </DockButton>
        {/* The rare actions; each is in the command palette too. */}
        <Menu.Root modal={false}>
          <Menu.Trigger ref={moreButton} className={buttonVariants({ variant: "ghost", size: "icon" })} data-dock-item="" data-dock-tip="More actions"
            aria-label="More actions"><Ellipsis aria-hidden="true" /></Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner className="choice-positioner" positionMethod="fixed" align="start" side="bottom" sideOffset={6} collisionPadding={8}>
              <Menu.Popup className="choice-popup">
                <Menu.Item className="choice-option workflow-menu-item" onClick={layOut}><Network size={15} aria-hidden="true" />Auto-layout</Menu.Item>
                {detail && <Menu.Item className="choice-option workflow-menu-item" onClick={() => setDownloading(true)}>
                  <Download size={15} aria-hidden="true" />Download configuration
                </Menu.Item>}
                <Menu.Item className="choice-option workflow-menu-item" onClick={() => setShortcutsOpen(true)}>
                  <Keyboard size={15} aria-hidden="true" />Keyboard shortcuts<kbd className="workflow-menu-key" aria-hidden="true">?</kbd>
                </Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
        <DockButton type="button" size="icon" aria-label={fullScreen ? "Exit full screen" : "Full screen"} aria-pressed={fullScreen}
          tip={fullScreen ? "Exit full screen" : "Full screen"} shortcut={["F"]} aria-keyshortcuts="F" onClick={toggleFullScreen}>
          {fullScreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        </DockButton>
      </div>
      <ValidationPanel diagnostics={diagnostics} hintId={blockedHint} onReveal={reveal} validating={validating}
        onRevalidate={() => setRecheck((n) => n + 1)} open={findingsOpen} onOpenChange={setFindingsOpen} />
      <div className="workflow-actions-group workflow-actions-save">
        <SaveStatus state={saveState} />
        {canSubmit && pending && <Dialog.Root open={submitOpen} onOpenChange={setSubmitOpen}>
          <Dialog.Trigger render={<DockButton type="button" variant="outline" tip="Submit for review" data-submit="" />}>
            <Send aria-hidden="true" /><span className="workflow-action-label" data-early="">Submit for review</span>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Backdrop className="review-backdrop" />
            <Dialog.Popup className="review-dialog workflow-submit-dialog" aria-labelledby="submit-heading">
              <SubmitDraft itemKey={key} draft={pending}
                onReviewFound={(found) => setReview((current) => current && current.version > found.version ? current : found)}
                onApproved={(found) => setApproved((current) => current && current.version > found.version ? current : found)} />
              <Dialog.Close className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "workflow-submit-close")} aria-label="Close">
                <X aria-hidden="true" />
              </Dialog.Close>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>}
        <DockButton type="button" className="workflow-commands-button" tip="Command palette" shortcut={[mod(), "K"]}
          aria-keyshortcuts="Meta+K Control+K" onClick={() => setPaletteOpen(true)}>
          <CommandIcon aria-hidden="true" /><span className="workflow-action-label" data-early="">Commands</span>
          <kbd className="workflow-key-hint" aria-hidden="true">{mod() === "⌘" ? "⌘K" : "Ctrl+K"}</kbd>
        </DockButton>
        <DockButton type="button" variant={dirty || !detail ? "default" : "outline"} disabled={busy || blocked} aria-keyshortcuts="Meta+S Control+S"
          tip="Save draft" shortcut={[mod(), "S"]} aria-describedby={blocked ? blockedHint : undefined}
          onClick={() => void save()}><Save aria-hidden="true" /><span className="workflow-action-label">{busy ? "Saving…" : "Save draft"}</span></DockButton>
      </div>
    </ToolDock></div>
    <p className="sr-only" role="status">{announcement}</p>
    <div className="workflow-workbench">
      <Palette onAdd={(type) => addStep(type)} />
      <Canvas state={state} dispatch={dispatch} issues={issues} canvasRef={canvasRef} commands={commands} renaming={renaming}
        editing={drawerOpen && inspected && "step" in inspected ? inspected.step : undefined}
        minimap={minimap} onToggleMinimap={toggleMinimap} onFit={fitView} onEdit={edit} />
      <Inspector item={item} target={inspected} dispatch={dispatch} open={drawerOpen} onClose={closeDetails} width={width} onResize={resize}
        approved={{ skill: skills, template: templates }} fieldRequest={fieldRequest} />
    </div>
    {detail && <DownloadDialog open={downloading} onOpenChange={setDownloading} unsaved={dirty} finalFocus={moreButton}
      source={{ key, approved, draft }} />}
    <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} commands={paletteOpen ? paletteCommands() : []} />
    <ShortcutSheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    <AlertDialog.Root open={departure !== undefined} onOpenChange={(open) => {
      if (open) return;
      departure?.stay();
      setDeparture(undefined);
    }}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="review-backdrop" />
        <AlertDialog.Popup className="panel flow review-dialog" initialFocus={stayButton}>
          <AlertDialog.Title>Leave unsaved changes?</AlertDialog.Title>
          <AlertDialog.Description className="muted">
            Your edits to this workflow aren’t saved. Leaving discards them. Stay to save a draft first.
          </AlertDialog.Description>
          <div className="actions review-dialog-actions">
            <AlertDialog.Close render={<Button ref={stayButton} type="button" variant="outline" />}>Stay and edit</AlertDialog.Close>
            <Button type="button" variant="danger" onClick={() => {
              const decision = departure;
              setDeparture(undefined);
              decision?.leave();
            }}>Leave without saving</Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  </div>;
};
