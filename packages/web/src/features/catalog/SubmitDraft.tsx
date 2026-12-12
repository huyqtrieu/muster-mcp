import { useState } from "react";
import { Send } from "lucide-react";
import { ApiError, request } from "../../shared/api/authoring.ts";
import type { ChangeDetail, Draft } from "../../shared/api/authoring.ts";
import { Diagnostics, errorDiagnostics } from "../../shared/standards/diagnostics.tsx";
import { links } from "../../app/routes.ts";
import { Button } from "../../shared/ui/primitives.tsx";
import { Failure } from "../../shared/ui/feedback.tsx";

export const SubmitDraft = ({ itemKey, draft }: { itemKey: string; draft: Draft }) => {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const submit = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const change = await request<ChangeDetail>("/changes", {
        method: "POST", body: { title: title.trim(), items: [{ key: itemKey, etag: draft.etag }] },
      });
      window.location.hash = links.change(change.id);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  };
  return <form className="panel flow" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <h2 id="submit-heading" tabIndex={-1}>Send to review</h2>
    <p className="muted">Submits saved draft v{draft.version}, not any unsaved edits. Another maintainer or admin must review it.</p>
    <label className="field"><span>Change title</span>
      <input value={title} onChange={(event) => setTitle(event.target.value)} disabled={busy} required />
    </label>
    {error instanceof ApiError && error.status === 412 ?
      <p className="notice error" role="alert">This draft has changed. Copy any unsaved edits, then reopen the item to submit the latest saved version.</p>
      : error !== undefined && <>
        <Failure error={error} />
        <Diagnostics entries={errorDiagnostics(error)} title="Submission diagnostics" showItem />
      </>}
    <div><Button type="submit" variant="outline" disabled={busy || !title.trim()}><Send aria-hidden="true" />
      {busy ? "Submitting…" : "Submit for review"}
    </Button></div>
  </form>;
};
