import { authoredItemSchema, type WorkflowItem } from "@std/core";
import { providers } from "@std/core/providers";
import type { WorkflowClient } from "@std/core/workflow";
import { ArrowLeft, BookOpen, ChevronRight, GitCompareArrows, ListChecks, Plus, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { itemPath, request, type Identity, type ItemDetail } from "../../shared/api/authoring.ts";
import { links } from "../../app/routes.ts";
import type { RegisterDepartureGuard } from "../../app/use-workspace-navigation.ts";
import { visibleText } from "../../shared/text.ts";
import { Empty, Failure, isNotFound, NotFound } from "../../shared/ui/feedback.tsx";
import { WorkflowNameSkeleton } from "../../shared/ui/skeletons.tsx";
import { TextField } from "../../shared/ui/fields.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { Button } from "../../shared/ui/primitives.tsx";
import { browserDraftKey, importBrowserDraft, workflowExamples, type WorkflowExample } from "./examples.ts";
import { WorkflowEditor } from "./WorkflowEditor.tsx";
import "./workflows.css";

const icons: Record<WorkflowExample["id"], LucideIcon> = {
  blank: Plus, "plan-implement-review": ListChecks, "parallel-compare": GitCompareArrows, "research-build-review": BookOpen,
};

/** Where the starting item came from: an example, the format 1 configuration this browser kept, or a workflow being duplicated. */
type Source = WorkflowExample | "browser" | { copyOf: string };
/** `pristine` is the item as the example or import built it; `item` carries any edits made in the editor since. */
type Started = { source: Source; item: WorkflowItem; pristine: WorkflowItem };
type Stage = { stage: "choose"; last?: WorkflowExample["id"] } | { stage: "copying"; error?: unknown }
  | Started & { stage: "name"; taken?: string } | Started & { stage: "edit" };

const exampleOf = (source: Source) => typeof source === "object" && "id" in source ? source : undefined;
const copyName = (name: string) => `${name.slice(0, 113)} (copy)`;
class NotWorkflow extends Error {}

/** A suggested ID: the name in lowercase, with hyphens between words. */
const suggestId = (name: string) => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 80) || "workflow";

const readBrowserDraft = (email: string): WorkflowItem | undefined => {
  try {
    const raw = window.localStorage.getItem(browserDraftKey(email));
    return raw === null ? undefined : importBrowserDraft(raw);
  } catch {
    return undefined;
  }
};

/**
 * Picks an example, then a name and ID, then opens the editor over the unsaved workflow. With `duplicate`, the latest
 * version of that workflow is the starting item instead, named as a copy under the first free ID.
 */
export const NewWorkflow = ({ identity, registerDepartureGuard, importBrowser, duplicate }: {
  identity: Identity; registerDepartureGuard: RegisterDepartureGuard; importBrowser: boolean; duplicate?: string;
}) => {
  const [state, setState] = useState<Stage>(() => {
    if (duplicate) return { stage: "copying" };
    const imported = importBrowser ? readBrowserDraft(identity.email) : undefined;
    return imported ? { stage: "name", source: "browser", item: imported, pristine: imported } : { stage: "choose" };
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!duplicate) return;
    const controller = new AbortController();
    const copy = async () => {
      const detail = await request<ItemDetail>(itemPath(duplicate), { signal: controller.signal });
      const source = (detail.draft ?? detail.approved)?.item;
      if (source?.kind !== "workflow") throw new NotWorkflow();
      const base = `${source.id}-copy`;
      const id = await idTaken(base) ? await freeVariant(base) ?? base : base;
      return { source: { copyOf: source.name }, item: { ...structuredClone(source), id, name: copyName(source.name) } };
    };
    copy().then(
      ({ source, item }) => { if (!controller.signal.aborted) setState({ stage: "name", source, item, pristine: item }); },
      (error: unknown) => { if (!controller.signal.aborted) setState({ stage: "copying", error }); },
    );
    return () => controller.abort();
  }, [duplicate, attempt]);
  // The browser configuration imports once: it is gone from this browser as soon as it is read.
  useEffect(() => {
    if (!importBrowser) return;
    try {
      window.localStorage.removeItem(browserDraftKey(identity.email));
    } catch { /* storage unavailable */ }
  }, [importBrowser, identity.email]);

  if (state.stage === "edit") {
    const { source, pristine } = state;
    // Someone may save the same ID before this workflow's first save; the edits then go back to the name step.
    return <WorkflowEditor itemKey={null} starter={state.item} baseline={pristine} identity={identity}
      registerDepartureGuard={registerDepartureGuard}
      onChangeIdentity={(item) => setState({ stage: "name", source, item, pristine, taken: `workflow:${item.id}` })} />;
  }
  return <div className="flow">
    <div><a className="detail-link" href={links.workflows}><ArrowLeft size={15} aria-hidden="true" />Back to workflows</a></div>
    <PageHeading title="New workflow" />
    {state.stage === "copying" ? state.error === undefined ? <WorkflowNameSkeleton what="workflow to duplicate" />
      : state.error instanceof NotWorkflow ? <Empty>This item isn’t a workflow, so it can’t be duplicated here.</Empty>
      : isNotFound(state.error) ? <NotFound what={<>No workflow has the key <code>{visibleText(duplicate ?? "")}</code>.</>}>
        <p><a href={links.workflows}>Browse workflows</a> or start from an example.</p>
      </NotFound>
      : <Failure error={state.error} fallback="Couldn’t load the workflow to duplicate." retry={() => {
        setState({ stage: "copying" });
        setAttempt((n) => n + 1);
      }} />
    : state.stage === "choose"
      ? <ExamplePicker focus={state.last} onChoose={(example) => {
        const item = example.build(identity.email);
        setState({ stage: "name", source: example, item, pristine: item });
      }} />
      : <NameStep source={state.source} item={state.item} taken={state.taken}
        onBack={() => setState({ stage: "choose", last: exampleOf(state.source)?.id })}
        onOpen={(identifiers) => setState({
          stage: "edit", source: state.source, item: { ...state.item, ...identifiers }, pristine: { ...state.pristine, ...identifiers },
        })} />}
  </div>;
};

const providerNames = (item: WorkflowItem) => [...new Set(item.steps.flatMap((step) => step.agent ? [step.agent.provider] : []))]
  .map((id) => Object.hasOwn(providers, id) ? providers[id as WorkflowClient].label : id);

const ExamplePicker = ({ focus, onChoose }: { focus?: WorkflowExample["id"]; onChoose: (example: WorkflowExample) => void }) => {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (focus) list.current?.querySelector<HTMLButtonElement>(`[data-example="${focus}"]`)?.focus();
  }, [focus]);
  return <section className="flow" aria-labelledby={`${id}-heading`}>
    <h2 id={`${id}-heading`}>Choose an example</h2>
    <ul ref={list} className="workflow-examples" aria-label="Examples">
      {workflowExamples.map((example) => {
        const Icon = icons[example.id];
        const item = example.build("");
        const steps = item.steps.length;
        return <li key={example.id}>
          <button type="button" className="workflow-example" data-example={example.id} aria-label={example.label}
            aria-describedby={`${id}-${example.id}`} onClick={() => onChoose(example)}>
            <span className="catalog-icon"><Icon size={17} aria-hidden="true" /></span>
            <span className="workflow-example-copy">
              <strong>{example.label}</strong>
              <span id={`${id}-${example.id}`} className="workflow-example-description">
                {example.description} <span className="workflow-example-meta">
                  {steps} {steps === 1 ? "step" : "steps"}: {providerNames(item).join(", ")}.
                </span>
              </span>
            </span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </li>;
      })}
    </ul>
  </section>;
};

const idError = (item: WorkflowItem, id: string) => {
  if (!id) return "Enter an ID.";
  const issues = authoredItemSchema.safeParse({ ...item, id }).error?.issues ?? [];
  return issues.some((issue) => issue.path[0] === "id")
    ? "Use a path such as team/release-train. Parts can’t be empty or end in a dot or space, and backslashes and colons aren’t allowed."
    : undefined;
};

/** True when a workflow (draft or approved) already has this ID; a 404 means it is free. */
const idTaken = async (id: string) => {
  try {
    await request<ItemDetail>(itemPath(`workflow:${id}`));
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
};

/** The first of `<id>-2` … `<id>-20` no workflow has yet. */
const freeVariant = async (id: string) => {
  for (let n = 2; n <= 20; n++) if (!await idTaken(`${id}-${n}`)) return `${id}-${n}`;
  return undefined;
};

/** The ID itself when no workflow has it yet, else its first free variant; null when `<id>-2` … `<id>-20` are all taken too. */
const firstFree = async (id: string) => await idTaken(id) ? await freeVariant(id) ?? null : id;

/**
 * `taken` is the key a first save found already in use; the name and ID then start as they were, with the ID shown.
 * Otherwise the ID follows the name: the name's slug, or its first free variant when another workflow has the slug.
 */
const NameStep = ({ source, item, taken, onBack, onOpen }: {
  source: Source; item: WorkflowItem; taken?: string; onBack: () => void; onOpen: (identifiers: { name: string; id: string }) => void;
}) => {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(item.name);
  const example = exampleOf(source);
  const copyOf = typeof source === "object" && "copyOf" in source ? source.copyOf : undefined;
  const copying = copyOf !== undefined;
  // A copy keeps its source's folder, so a derived ID stays beside the original.
  const folder = copying ? item.id.slice(0, item.id.lastIndexOf("/") + 1) : "";
  // A copy starts on the free ID found for it; after a rename the ID comes from the new name.
  const automatic = copying && name === item.name ? item.id : `${folder}${suggestId(name.trim())}`;
  /** The ID the author typed or picked; undefined while it still follows the name. */
  const [custom, setCustom] = useState<string | undefined>(taken === undefined ? undefined : item.id);
  const [showId, setShowId] = useState(taken !== undefined);
  /** The free ID found for `automatic`, once the check for it is back. */
  const [free, setFree] = useState<{ base: string; id: string | null }>();
  const [errors, setErrors] = useState<{ name?: string; id?: string }>({});
  const [suggestion, setSuggestion] = useState<string>();
  const [checking, setChecking] = useState(false);
  const following = custom === undefined;
  const derived = free?.base === automatic && free.id !== null ? free.id : automatic;
  const workflowId = custom ?? (name.trim() ? derived : "");
  const focusField = (field: "name" | "id") => form.current?.querySelector<HTMLInputElement>(`input[name="${field}"]`)?.focus();
  useEffect(() => {
    focusField(taken ? "id" : "name");
  }, [taken]);
  // Look for a free variant shortly after typing stops; opening the editor checks again in case this is stale.
  useEffect(() => {
    if (!following || !name.trim()) return;
    let live = true;
    const timer = window.setTimeout(() => {
      firstFree(automatic).then((found) => { if (live) setFree({ base: automatic, id: found }); }, () => { /* checked again on open */ });
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [automatic, following, name]);
  useEffect(() => {
    if (showId) focusField("id");
  }, [showId]);

  const fail = (message: string, keep?: string) => {
    if (keep !== undefined) setCustom(keep);
    setErrors({ id: message });
    setShowId(true);
    focusField("id");
  };

  return <section className="panel flow workflow-name-step" aria-labelledby={`${id}-heading`}>
    <h2 id={`${id}-heading`}>Name your workflow</h2>
    <div className="workflow-name-source">
      <p>{source === "browser"
        ? <>Imported from the configuration this browser kept, as a <strong>Plan, implement, review</strong> workflow with its clients and Role.</>
        : example ? <>Example: <strong>{example.label}</strong></>
        : <>Copy of <strong>{visibleText(copyOf ?? "")}</strong>, with its steps, connections and default Role.</>}</p>
      <Button type="button" variant="ghost" onClick={onBack}>{example ? "Change example" : "Choose an example instead"}</Button>
    </div>
    {taken && <p className="notice warning" role="status">
      <code>{visibleText(taken)}</code> was saved by someone else before this workflow’s first save. Choose another ID. Your steps are kept.
    </p>}
    <form ref={form} className="flow" noValidate onSubmit={async (event) => {
      event.preventDefault();
      if (checking) return;
      const trimmed = name.trim();
      const nameError = !trimmed ? "Enter a name." : trimmed.length > 120 ? "Use 120 characters or fewer." : undefined;
      const chosen = (custom ?? automatic).trim();
      const idProblem = following && nameError ? undefined : idError(item, chosen);
      setErrors({ name: nameError, id: idProblem });
      setSuggestion(undefined);
      if (nameError) {
        focusField("name");
        return;
      }
      if (idProblem) {
        fail(idProblem, chosen);
        return;
      }
      // The ID can't change after the first save, so a taken one is caught here rather than when saving.
      setChecking(true);
      try {
        if (following) {
          const found = await firstFree(chosen);
          setFree({ base: automatic, id: found });
          if (found === null) {
            fail(`workflow:${chosen} and its numbered variants already exist. Choose another ID.`, chosen);
            return;
          }
          onOpen({ name: trimmed, id: found });
          return;
        }
        if (await idTaken(chosen)) {
          const variant = await freeVariant(chosen);
          setErrors({ id: `workflow:${chosen} already exists. Choose another ID${variant ? `, such as ${variant}` : ""}.` });
          setSuggestion(variant);
          focusField("id");
          return;
        }
      } catch {
        fail("Couldn’t check whether this ID is free. Check your connection and try again.");
        return;
      } finally {
        setChecking(false);
      }
      onOpen({ name: trimmed, id: chosen });
    }}>
      <TextField label="Name" name="name" required value={name} error={errors.name} onChange={setName} />
      {showId
        ? <TextField label="ID" name="id" required value={workflowId} error={errors.id}
          hint={`A path, such as team/release-train. The key is workflow:${visibleText(workflowId.trim() || "…")} and can’t change after the first save.`}
          onChange={setCustom} />
        : <p className="workflow-name-id">
          <span>Saved as <code>workflow:{visibleText(workflowId || "…")}</code></span>
          <Button type="button" variant="ghost" onClick={() => setShowId(true)}>Edit ID</Button>
        </p>}
      {suggestion && <div><Button type="button" variant="outline" onClick={() => {
        setCustom(suggestion);
        setSuggestion(undefined);
        setErrors({});
        focusField("id");
      }}>Use {suggestion}</Button></div>}
      <p className="muted">Nothing is saved until you save a draft.</p>
      <div className="actions"><Button type="submit" aria-disabled={checking || undefined}>{checking ? "Checking the ID…" : "Open in editor"}</Button></div>
    </form>
  </section>;
};
