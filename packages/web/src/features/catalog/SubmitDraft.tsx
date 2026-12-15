import { useState } from "react";
import { Send } from "lucide-react";
import { ApiError, itemPath, request } from "../../shared/api/authoring.ts";
import type { ChangeDetail, Draft, ItemDetail, ItemVersion } from "../../shared/api/authoring.ts";
import { Diagnostics, errorDiagnostics } from "../../shared/standards/diagnostics.tsx";
import { links } from "../../app/routes.ts";
import { Button } from "../../shared/ui/primitives.tsx";
import { Failure } from "../../shared/ui/feedback.tsx";
import { TextField } from "../../shared/ui/fields.tsx";
import { useToast } from "../../shared/ui/kokonut/promise-toast.tsx";

export const SubmitDraft = ({ itemKey, draft, suggestedTitle = "", onReviewFound, onApproved }: {
  itemKey: string; draft: Draft; suggestedTitle?: string; onReviewFound: (review: NonNullable<ItemDetail["review"]>) => void;
  onApproved: (approved: ItemVersion) => void;
}) => {
  const [title, setTitle] = useState(suggestedTitle);
  const [titleError, setTitleError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [reviewCheck, setReviewCheck] = useState<"checking" | "failed" | "missing" | "stale">();
  const toast = useToast();
  const checking = reviewCheck === "checking";
  const pending = busy || checking;
  const stale = reviewCheck === "stale";
  const reviewNotice = stale
    ? "This saved draft is no longer current. Copy your unsaved edits before reopening the item to submit the latest draft."
    : checking ? "Checking for an open Change…" : reviewCheck === "missing"
    ? "No open Change was found for this saved draft. You can try submitting again, or copy your edits before reopening the item."
    : "";

  const checkReview = async () => {
    setReviewCheck("checking");
    try {
      const { draft: latest, review, approved } = await request<ItemDetail>(itemPath(itemKey));
      if (latest?.version !== draft.version || latest.etag !== draft.etag) setReviewCheck("stale");
      else if (approved?.version === draft.version) onApproved(approved);
      else if (review?.version === draft.version) onReviewFound(review);
      else setReviewCheck("missing");
    } catch {
      setReviewCheck("failed");
    }
  };
  const submit = async (form?: HTMLFormElement) => {
    if (pending || stale) return;
    if (!title.trim()) {
      setTitleError("Enter a Change title so reviewers know what to look at.");
      form?.querySelector<HTMLInputElement>("input[name=title]")?.focus();
      return;
    }
    setBusy(true);
    setError(undefined);
    setReviewCheck(undefined);
    try {
      const change = await toast.promise(request<ChangeDetail>("/changes", {
        method: "POST", body: { title: title.trim(), items: [{ key: itemKey, etag: draft.etag }] },
      }), {
        loading: "Submitting for review", waiting: title.trim(),
        success: (opened) => ["Submitted for review", opened.title],
        // The form reports a failure in place: an overlapping review, a stale draft or the server's diagnostics.
        error: false,
      });
      window.location.hash = links.change(change.id);
    } catch (error) {
      if (error instanceof ApiError && error.status === 412) {
        setReviewCheck("stale");
      } else if (error instanceof ApiError && error.status === 409 &&
        (error.problem.error === "draft_already_in_review" || error.problem.error === "already_approved")) {
        await checkReview();
      } else {
        setError(error);
      }
    } finally {
      setBusy(false);
    }
  };
  return <form className="panel flow submit-draft" noValidate onSubmit={(event) => { event.preventDefault(); void submit(event.currentTarget); }}>
    <div className="form-section-title">
      <h2 id="submit-heading" tabIndex={-1}>Submit for review</h2>
      <p>Submits saved draft v{draft.version}, not any unsaved edits. Another maintainer or admin must review it.</p>
    </div>
    <div className="submit-draft-row">
      <TextField label="Change title" name="title" value={title} disabled={pending} readOnly={stale} required error={titleError || undefined}
        placeholder="e.g. Clarify pagination edge cases" hint="Reviewers see this title in the Changes list."
        onChange={(next) => { setTitle(next); if (next.trim()) setTitleError(""); }} />
      <Button type="submit" disabled={pending || stale}><Send aria-hidden="true" />
        {busy && !checking ? "Submitting…" : "Submit for review"}
      </Button>
    </div>
    <p className={reviewNotice ? "notice" : "sr-only"} role="status">{reviewNotice}</p>
    {reviewCheck === "failed" && <div className="notice error flow" role="alert">
      <p>Couldn’t check for an open Change. Your unsaved edits are still here.</p>
      <div><Button type="button" variant="outline" disabled={pending} onClick={() => void checkReview()}>Check review again</Button></div>
    </div>}
    {error !== undefined && <>
        <Failure error={error} />
        <Diagnostics entries={errorDiagnostics(error)} title="Submission diagnostics" showItem />
      </>}
  </form>;
};
