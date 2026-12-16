import { useEffect, useMemo, useState } from "react";
import { Plus, Send } from "lucide-react";
import { ApiError, isActor, kindNames, request } from "../../shared/api/authoring.ts";
import type { ChangeDetail, Identity, ItemPage, ItemSummary } from "../../shared/api/authoring.ts";
import { Diagnostics, errorDiagnostics } from "../../shared/standards/diagnostics.tsx";
import { changeTitleFromLabel } from "../../shared/standards/change-title.ts";
import { links } from "../../app/routes.ts";
import { visibleText } from "../../shared/text.ts";
import { Badge, Button, buttonVariants } from "../../shared/ui/primitives.tsx";
import { Failure } from "../../shared/ui/feedback.tsx";
import { SubmitDraftsSkeleton } from "../../shared/ui/skeletons.tsx";
import { pageNotes } from "../../shared/page-notes.ts";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { TextField } from "../../shared/ui/fields.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { useToast } from "../../shared/ui/kokonut/promise-toast.tsx";

const changeLimit = 50;
type Loaded = { drafts: ItemSummary[] } | { error: unknown } | { loading: true };

const label = (item: ItemSummary) => item.summary?.trim() || item.id;

/** Every page of the catalog, so a long list still offers all of the caller's drafts. */
const loadDrafts = async (identity: Identity, signal: AbortSignal) => {
  const drafts: ItemSummary[] = [];
  let after: string | null | undefined;
  do {
    const page: ItemPage = await request<ItemPage>(after ? `/items?${new URLSearchParams({ after })}` : "/items", { signal });
    for (const item of page.items) {
      if (item.draftAuthor !== null && isActor(identity, item.draftAuthor) && item.draftVersion !== null &&
        item.draftVersion > (item.approvedVersion ?? 0) && !item.inReview && item.etag !== null) drafts.push(item);
    }
    after = page.next;
  } while (after);
  return drafts;
};

export const SubmitDrafts = ({ identity }: { identity: Identity }) => {
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ loading: true });
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [edited, setEdited] = useState(false);
  const [titleError, setTitleError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [changed, setChanged] = useState<string[]>();
  const toast = useToast();

  useEffect(() => {
    const controller = new AbortController();
    loadDrafts(identity, controller.signal).then(
      (drafts) => { if (!controller.signal.aborted) setLoaded({ drafts }); },
      (failure: unknown) => { if (!controller.signal.aborted) setLoaded({ error: failure }); },
    );
    return () => controller.abort();
  }, [identity, revision]);

  const drafts = "drafts" in loaded ? loaded.drafts : [];
  const chosen = useMemo(() => drafts.filter((item) => selected.includes(item.key)), [drafts, selected]);
  const suggestion = chosen.length === 1 && chosen[0] ? changeTitleFromLabel(label(chosen[0]), chosen[0].approvedVersion !== null) : "";
  const shownTitle = edited ? title : suggestion;
  const atLimit = chosen.length >= changeLimit;
  const allSelected = drafts.length > 0 && chosen.length === Math.min(drafts.length, changeLimit);

  const toggle = (key: string, on: boolean) => {
    setSelected((current) => on ? [...current.filter((entry) => entry !== key), key] : current.filter((entry) => entry !== key));
    setTitleError("");
  };
  const submit = async (form: HTMLFormElement) => {
    if (busy) return;
    if (chosen.length === 0) return;
    if (!shownTitle.trim()) {
      setTitleError("Enter a Change title so reviewers know what to look at.");
      form.querySelector<HTMLInputElement>("input[name=title]")?.focus();
      return;
    }
    setBusy(true);
    setError(undefined);
    setChanged(undefined);
    const sent = chosen;
    try {
      const change = await toast.promise(request<ChangeDetail>("/changes", {
        method: "POST", body: { title: shownTitle.trim(), items: sent.map((item) => ({ key: item.key, etag: item.etag })) },
      }), {
        loading: "Submitting for review", waiting: shownTitle.trim(),
        success: (opened) => ["Submitted for review", opened.title],
        error: false,
      });
      window.location.hash = links.change(change.id);
    } catch (failure) {
      if (failure instanceof ApiError && (failure.status === 412 ||
        (failure.status === 409 && (failure.problem.error === "draft_already_in_review" || failure.problem.error === "already_approved")))) {
        // The server doesn't say which draft moved, so compare the list again to name it.
        try {
          const fresh = await loadDrafts(identity, new AbortController().signal);
          const names = sent.filter((item) => fresh.find((entry) => entry.key === item.key)?.etag !== item.etag).map(label);
          setChanged(names);
          setLoaded({ drafts: fresh });
          setSelected((current) => current.filter((key) => fresh.some((entry) => entry.key === key)));
        } catch (reloadFailure) {
          setError(reloadFailure);
        }
      } else {
        setError(failure);
      }
    } finally {
      setBusy(false);
    }
  };

  return <>
    <PageHeading title="Submit drafts" />
    <p className="page-note">{pageNotes.submitDrafts}</p>
    {"loading" in loaded ? <SubmitDraftsSkeleton /> : "error" in loaded ? <Failure error={loaded.error} retry={() => { setLoaded({ loading: true }); setRevision((n) => n + 1); }} /> :
      drafts.length === 0 && !changed ? <EmptyState title="No drafts ready to submit."
        description="Drafts already in review or approved aren’t listed."
        action={<a className={buttonVariants()} href={links.newDraft}><Plus aria-hidden="true" />New draft</a>} /> :
      <form className="panel flow submit-drafts" noValidate onSubmit={(event) => { event.preventDefault(); void submit(event.currentTarget); }}>
        {changed && <div className="notice warning flow" role="alert">
          <p>{changed.length ? `${changed.map((name) => visibleText(name)).join(", ")} changed before you submitted.` : "A draft changed before you submitted."}
            {" "}The list is up to date. Check your selection, then submit again.</p>
        </div>}
        <fieldset className="submit-drafts-list">
          <legend>Your drafts newer than approved{drafts.length > changeLimit ? `, up to ${changeLimit} per Change` : ""}</legend>
          <label className="checkbox"><input type="checkbox" checked={allSelected} disabled={busy}
            onChange={(event) => { setSelected(event.target.checked ? drafts.slice(0, changeLimit).map((item) => item.key) : []); setTitleError(""); }} />
            <span>Select all</span></label>
          <ul>{drafts.map((item) => {
            const on = selected.includes(item.key);
            return <li key={item.key}>
              <label className="checkbox"><input type="checkbox" checked={on} disabled={busy || (!on && atLimit)}
                onChange={(event) => toggle(item.key, event.target.checked)} />
                <span>{visibleText(label(item))}</span></label>
              <span className="muted">{kindNames[item.kind]} · <code>{visibleText(item.key)}</code></span>
              {item.approvedVersion === null ? <Badge variant="outline">New</Badge>
                : <span className="muted">Edits approved v{item.approvedVersion}</span>}
              <a className="detail-link" href={links.item(item.key)}>Open draft <span className="sr-only">{visibleText(label(item))}</span></a>
            </li>;
          })}</ul>
        </fieldset>
        <div className="submit-bar">
          <span className="submit-count" aria-live="polite">{chosen.length} selected</span>
          <TextField label="Change title" name="title" value={shownTitle} disabled={busy} required error={titleError || undefined}
            placeholder="Clarify pagination edge cases" hint="Reviewers see this title in the Changes list."
            onChange={(next) => { setTitle(next); setEdited(true); if (next.trim()) setTitleError(""); }} />
          <Button type="submit" disabled={busy || chosen.length === 0}><Send aria-hidden="true" />{busy ? "Submitting…" : chosen.length === 0
            ? "Select drafts to submit" : `Submit ${chosen.length} ${chosen.length === 1 ? "draft" : "drafts"} for review`}</Button>
        </div>
        {error !== undefined && <>
          <Failure error={error} />
          <Diagnostics entries={errorDiagnostics(error)} title="Submission diagnostics" showItem />
        </>}
      </form>}
  </>;
};
