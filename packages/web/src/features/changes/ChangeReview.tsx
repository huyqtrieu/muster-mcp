import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Check, ShieldCheck, X } from "lucide-react";
import { useRef, useState } from "react";
import { changePath, request, type ChangeDetail } from "../../shared/api/authoring.ts";
import { Diagnostics, errorDiagnostics } from "../../shared/standards/diagnostics.tsx";
import { Button } from "../../shared/ui/primitives.tsx";
import { TextField } from "../../shared/ui/fields.tsx";
import { Failure } from "../../shared/ui/feedback.tsx";

type Decision = "approve" | "reject";

export const ChangeReview = ({ id, onReviewed, reload }: {
  id: string; onReviewed: (change: ChangeDetail) => void; reload: () => void;
}) => {
  const [note, setNote] = useState("");
  const [decision, setDecision] = useState<Decision>("approve");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  const choose = (next: Decision, element: HTMLButtonElement) => {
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
      const updated = await request<ChangeDetail>(`${changePath(id)}/review`, {
        method: "POST", body: { decision, ...(note.trim() ? { note: note.trim() } : {}) },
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

  return <section className="panel flow review-actions" aria-labelledby="review-heading">
    <h2 id="review-heading" tabIndex={-1} className="section-heading"><ShieldCheck size={17} aria-hidden="true" />Record a review</h2>
    <p className="muted">Approve the exact versions shown above, or reject the change to send it back to the author.</p>
    <TextField label="Review note (optional)" rows={3} value={note} onChange={setNote} disabled={busy} />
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
          <AlertDialog.Description className="muted">
            {decision === "approve"
              ? "The submitted versions become the approved standards. This does not deploy or update agent configuration."
              : "The change closes without changing any approved version."}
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
  </section>;
};
