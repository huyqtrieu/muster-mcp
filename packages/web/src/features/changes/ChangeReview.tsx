import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Check, X } from "lucide-react";
import { useRef, useState } from "react";
import { changePath, request, type ChangeDetail } from "../../shared/api/authoring.ts";
import { Diagnostics, errorDiagnostics } from "../../shared/standards/diagnostics.tsx";
import { Button } from "../../shared/ui/primitives.tsx";
import { TextField } from "../../shared/ui/fields.tsx";
import { Failure } from "../../shared/ui/feedback.tsx";
import { useToast } from "../../shared/ui/kokonut/promise-toast.tsx";

type Decision = "approve" | "reject";

export const ChangeReview = ({ id, title, submittedVersions, mcpConnect, onReviewed, reload }: {
  id: string; title: string; submittedVersions: string; mcpConnect: boolean;
  onReviewed: (change: ChangeDetail) => void; reload: () => void;
}) => {
  const [note, setNote] = useState("");
  const [decision, setDecision] = useState<Decision>("approve");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [noteError, setNoteError] = useState("");
  const noteField = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const toast = useToast();

  const choose = (next: Decision, element: HTMLButtonElement) => {
    if (next === "reject" && !note.trim()) {
      setNoteError("Add a note before rejecting, so the author knows what to change.");
      noteField.current?.querySelector("textarea")?.focus();
      return;
    }
    setNoteError("");
    trigger.current = element;
    setDecision(next);
    setError(undefined);
    setOpen(true);
  };

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const updated = await toast.promise(request<ChangeDetail>(`${changePath(id)}/review`, {
        method: "POST", body: { decision, ...(note.trim() ? { note: note.trim() } : {}) },
      }), {
        loading: decision === "approve" ? "Recording approval" : "Recording rejection", waiting: title,
        success: (reviewed) => [reviewed.status === "approved" ? "Approval recorded" : "Rejection recorded", title],
        // The review panel reports a failure in place, with its diagnostics.
        error: false,
      });
      setOpen(false);
      onReviewed(updated);
    } catch (error) {
      setError(error);
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return <div className="review-actions">
    <p className="muted">Approve the exact versions shown, or reject the change to send it back to the author.</p>
    <div ref={noteField}>
      <TextField label="Review note" rows={3} value={note} disabled={busy} error={noteError || undefined}
        hint="Optional when approving. Required when rejecting: tell the author what to change."
        onChange={(next) => { setNote(next); if (next.trim()) setNoteError(""); }} />
    </div>
    <div className="actions">
      <Button type="button" disabled={busy} onClick={(event) => choose("approve", event.currentTarget)}>
        <Check aria-hidden="true" />Approve
      </Button>
      <Button type="button" variant="danger" disabled={busy} onClick={(event) => choose("reject", event.currentTarget)}>
        <X aria-hidden="true" />Reject
      </Button>
    </div>
    {error !== undefined && <>
      <Failure error={error} />
      <Diagnostics entries={errorDiagnostics(error)} title="Review diagnostics" showItem />
      <div><Button variant="outline" type="button" onClick={reload}>Refresh change status</Button></div>
    </>}
    <AlertDialog.Root open={open} onOpenChange={(next, event) => {
      if (busy) event.cancel();
      else setOpen(next);
    }}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="review-backdrop" />
        <AlertDialog.Popup className="panel flow review-dialog" initialFocus={cancel} finalFocus={trigger}>
          <AlertDialog.Title>{decision === "approve" ? "Approve this change?" : "Reject this change?"}</AlertDialog.Title>
          <AlertDialog.Description className="review-context muted">
            <span><strong>{title}</strong><br /><span>{submittedVersions}</span></span>
            <span>{decision === "approve"
              ? `The submitted versions become the approved standards in this workspace.${mcpConnect
                ? " MCP clients with access can read these versions." : ""} This does not deploy or update agent configuration.`
              : "The change closes without changing any approved version. The author keeps their draft and can submit a revision."}</span>
            {note.trim() && <span className="review-note-preview"><strong>Your note:</strong> {note.trim()}</span>}
          </AlertDialog.Description>
          <div className="actions review-dialog-actions">
            <AlertDialog.Close render={<Button ref={cancel} type="button" variant="outline" disabled={busy} />}>Cancel</AlertDialog.Close>
            <Button type="button" variant={decision === "approve" ? "default" : "danger"} disabled={busy} onClick={() => void confirm()}>
              {busy ? "Recording..." : decision === "approve" ? "Confirm approval" : "Confirm rejection"}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  </div>;
};
