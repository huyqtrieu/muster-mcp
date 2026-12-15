import { lintWorkflow, type WorkflowItem } from "@std/core";
import { Check, ChevronDown, RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { AlertList, CheckGlyph, InlineAlert } from "../../shared/ui/kokonut/inline-alert.tsx";
import { Button } from "../../shared/ui/primitives.tsx";
import { checkItem, type Diagnostic } from "../../shared/standards/diagnostics.tsx";
import { visibleText } from "../../shared/text.ts";
import { edgeId } from "./graph.ts";
import type { StepIssues } from "./StepNode.tsx";

/** What a finding points at on the canvas: a step by ID or a connection by edge ID. */
export type IssueTarget = { step: string } | { edge: string };
export type WorkflowDiagnostic = Diagnostic & {
  target?: IssueTarget;
  /** The step label, the connection's ends, or "Workflow" when the finding isn't about one step or connection. */
  where: string;
  /** The field the finding is about, relative to its step or connection. */
  detail?: string;
};

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
export const issueCount = (errors: number, warnings: number) =>
  [errors && count(errors, "error"), warnings && count(warnings, "warning")].filter(Boolean).join(", ");

/** Reads a diagnostic's path (steps.N… or edges.N…) to find the step or connection it is about. */
const locate = (item: WorkflowItem, field: string | undefined): Pick<WorkflowDiagnostic, "target" | "where" | "detail"> => {
  const match = /^(steps|edges)\.(\d+)(?:\.(.+))?$/u.exec(field ?? "");
  const labelOf = (id: string) => item.steps.find((step) => step.id === id)?.label;
  if (match?.[1] === "steps") {
    const step = item.steps[Number(match[2])];
    if (step) return { target: { step: step.id }, where: visibleText(step.label || step.id), detail: match[3] };
  } else if (match?.[1] === "edges") {
    const edge = item.edges[Number(match[2])];
    const from = edge && labelOf(edge.from);
    const to = edge && labelOf(edge.to);
    // A connection to a missing step isn't drawn, so there is nothing on the canvas to select.
    if (edge && from !== undefined && to !== undefined) {
      return { target: { edge: edgeId(edge) }, where: `${visibleText(from)} → ${visibleText(to)}`, detail: match[3] };
    }
  }
  // A finding about the steps or connections as a whole says which in its message.
  return { where: "Workflow", detail: field === "steps" || field === "edges" ? undefined : field };
};

/** The approved Skill and Template IDs a workflow's steps may name; null while unknown, which skips that check. */
export type StepItemCatalog = { skills: ReadonlySet<string> | null; templates: ReadonlySet<string> | null };
const unknownReference = new Set(["workflow_unknown_skill", "workflow_unknown_template"]);

/**
 * Everything that would stop the workflow saving or that the author should know: schema errors (such as instructions
 * over 2000 characters) and the workflow lint, errors first. With `catalog`, a step naming a Skill or Template that
 * isn't approved is an error too.
 */
export const workflowDiagnostics = (item: WorkflowItem, catalog: StepItemCatalog = { skills: null, templates: null }): WorkflowDiagnostic[] => {
  const check = checkItem(item);
  const workflow = lintWorkflow(item, { agentProfiles: null, ...catalog });
  // A valid item gets the full lint, which includes the workflow lint without a catalog, so only the reference checks
  // are added; an invalid one still gets the graph checks.
  const found: Diagnostic[] = check.item
    ? [...check.diagnostics, ...workflow.filter(({ code }) => unknownReference.has(code))]
    : [...check.diagnostics, ...workflow];
  const located = found.map((diagnostic) => ({ ...diagnostic, ...locate(item, diagnostic.field) }));
  return [...located.filter(({ severity }) => severity === "error"), ...located.filter(({ severity }) => severity !== "error")];
};

/** Groups findings by the step they point at, for the markers on each node. */
export const stepIssues = (diagnostics: readonly WorkflowDiagnostic[]) => {
  const found = new Map<string, StepIssues>();
  for (const { target, severity, message } of diagnostics) {
    if (!target || !("step" in target)) continue;
    const entry = found.get(target.step) ?? { errors: 0, warnings: 0, messages: [] };
    if (severity === "error") entry.errors++;
    else entry.warnings++;
    entry.messages.push(message);
    found.set(target.step, entry);
  }
  return found;
};

/** Shows a re-run for at least this long (ms), so a quick one still reads as having happened. */
const minimumCheck = 450;
const useShownBusy = (busy: boolean) => {
  const [shown, setShown] = useState(busy);
  const since = useRef(0);
  useEffect(() => {
    if (busy) {
      since.current = Date.now();
      setShown(true);
      return;
    }
    const timer = window.setTimeout(() => setShown(false), Math.max(0, minimumCheck - (Date.now() - since.current)));
    return () => window.clearTimeout(timer);
  }, [busy]);
  return busy || shown;
};

/**
 * The findings as an inline alert: its tone says whether anything blocks saving, the list folds away, and Re-validate
 * checks the draft again (reloading the approved Skills and Templates it is checked against). A finding about a step or
 * connection selects and focuses it on the canvas, or the field it names when that field is folded away in the drawer.
 */
export const ValidationPanel = ({ diagnostics, hintId, onReveal, validating = false, onRevalidate }: {
  diagnostics: readonly WorkflowDiagnostic[];
  /** The ID of the line saying errors block saving, which the Save button points to. */
  hintId: string;
  /** `field` is the finding's field relative to its step or connection, such as agent.produces. */
  onReveal: (target: IssueTarget, field?: string) => void;
  /** True while a re-validation runs. */
  validating?: boolean;
  onRevalidate?: () => void;
}) => {
  const headingId = useId();
  const listId = useId();
  const [open, setOpen] = useState(true);
  const busy = useShownBusy(validating);
  const errors = diagnostics.filter(({ severity }) => severity === "error").length;
  const warnings = diagnostics.length - errors;
  const tone = errors ? "error" : warnings ? "warning" : "ok";
  const status = busy ? "Checking the draft again…" : errors ? "Saving is blocked." : warnings ? "Nothing blocks saving." : "No problems found.";
  // Nothing found is one quiet line on the page ground; only findings get the alert, in their own tone.
  if (diagnostics.length === 0) return <section className="workflow-validation-clean" aria-labelledby={headingId} tabIndex={-1}
    aria-busy={busy || undefined}>
    <h2 id={headingId} className="sr-only">Validation</h2>
    {busy ? <RefreshCw className="workflow-validation-busy" aria-hidden="true" /> : <Check aria-hidden="true" />}
    <p aria-live="polite">{status}</p>
    {onRevalidate && <Button type="button" variant="ghost" disabled={busy} onClick={onRevalidate}>Re-validate</Button>}
  </section>;
  return <InlineAlert className="workflow-validation panel" aria-labelledby={headingId} tabIndex={-1} tone={tone} busy={busy}
    heading={<>
      <h2 id={headingId}>Validation</h2>
      <span className="workflow-validation-count" aria-live="polite">{issueCount(errors, warnings)}</span>
    </>}
    status={status}
    actions={<>
      {onRevalidate && <Button type="button" variant="outline" disabled={busy} onClick={onRevalidate}>
        <RefreshCw aria-hidden="true" />Re-validate
      </Button>}
      {diagnostics.length > 0 && <Button type="button" variant="ghost" aria-expanded={open} aria-controls={open ? listId : undefined}
        onClick={() => setOpen(!open)}>
        {open ? "Hide findings" : "Show findings"}<ChevronDown aria-hidden="true" className="inline-alert-chevron" data-open={open || undefined} />
      </Button>}
    </>}>
    {diagnostics.length > 0 && <AlertList open={open} id={listId}>
      <ul className="workflow-validation-list">
        {diagnostics.map((diagnostic, index) => {
          const { severity, message, target, where, detail } = diagnostic;
          const content = <>
            <CheckGlyph severity={severity === "error" ? "error" : "warning"} />
            <span className="workflow-validation-text">
              <strong className={severity}>{severity === "error" ? "Error" : "Warning"}</strong>
              {" "}<span className="workflow-validation-where">{where}</span>
              {detail && <>{" "}<code>{visibleText(detail)}</code></>}
              {" "}<span className="workflow-validation-message">{visibleText(message)}</span>
            </span>
          </>;
          return <li key={`${diagnostic.code ?? ""}:${diagnostic.field ?? ""}:${index}`}>
            {target ? <button type="button" className="workflow-validation-row" onClick={() => onReveal(target, detail)}>{content}</button>
              : <div className="workflow-validation-row">{content}</div>}
          </li>;
        })}
      </ul>
    </AlertList>}
    {errors > 0 && <p id={hintId} className="workflow-validation-hint">Fix the errors above to save.</p>}
  </InlineAlert>;
};
