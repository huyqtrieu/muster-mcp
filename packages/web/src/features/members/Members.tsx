import { Users, UserX } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { request } from "../../shared/api/authoring.ts";
import type { TeamRole } from "../../shared/api/authoring.ts";
import { Badge, Button, ChoiceSelect } from "../../shared/ui/primitives.tsx";
import { visibleText } from "../../shared/text.ts";
import { Failure, Loading } from "../../shared/ui/feedback.tsx";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { HoldButton } from "../../shared/ui/kokonut/hold-button.tsx";
import { useToast } from "../../shared/ui/kokonut/promise-toast.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";

type Member = { email: string; role: TeamRole; disabled: boolean };
type EditableRole = Exclude<TeamRole, "admin">;
type Patch = { role: EditableRole; disabled: boolean };

const editableRoles = [{ value: "member", label: "Member" }, { value: "maintainer", label: "Maintainer" }] as const;
const AccessBadge = ({ disabled }: { disabled: boolean }) => (
  <Badge variant={disabled ? "rejected" : "approved"}>{disabled ? "Disabled" : "Active"}</Badge>
);

export const Members = () => {
  const { state, reload } = useResource<{ members: Member[] }>("/members");
  return <>
    <PageHeading title="Members" />
    {"loading" in state ? <Loading what="members" /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
      state.data.members.length === 0 ? <EmptyState icon={Users} title="No members to manage."
        description="People appear here once they sign in to this workspace." /> :
        <div className="panel table-scroll" role="region" aria-label="Member permissions" tabIndex={0}>
          <table className="data-table members-table" role="table" aria-label="Workspace members">
            <thead role="rowgroup"><tr role="row">
              <th scope="col">Member</th><th scope="col">Role</th><th scope="col">Access</th><th scope="col">Actions</th>
            </tr></thead>
            <tbody role="rowgroup">{state.data.members.map(({ email, role, disabled }) => role === "admin"
              ? <tr role="row" key={email}>
                <th role="rowheader" scope="row">{visibleText(email)}</th>
                <td role="cell"><Badge variant="outline">Admin</Badge></td>
                <td role="cell"><AccessBadge disabled={disabled} /></td>
                <td role="cell"><small className="muted">Admin permissions are managed outside this page.</small></td>
              </tr>
              : <EditableMemberRow key={email} email={email} initial={{ role, disabled }} />)}</tbody>
          </table>
        </div>}
  </>;
};

const EditableMemberRow = ({ email, initial }: { email: string; initial: Patch }) => {
  const formId = useId();
  const narrowRoleId = useId();
  const warningId = useId();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [committed, setCommitted] = useState(initial);
  const [patch, setPatch] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  // A completed hold replaces its button with Save permissions, which then takes focus so it isn't lost.
  const saveButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    saveButton.current?.focus();
  }, [committed]);
  const memberName = visibleText(email);
  const changed = patch.role !== committed.role || patch.disabled !== committed.disabled;
  const disabling = patch.disabled && !committed.disabled;

  const update = (patch: Patch) => {
    setPatch(patch);
    setError(undefined);
  };

  // Disabling access is confirmed by holding its button, so submitting the form (Enter in a field) never does it.
  const save = async (confirmed = false) => {
    if (!changed || busy || (disabling && !confirmed)) return;
    setBusy(true);
    setError(undefined);
    try {
      await toast.promise(request<unknown>(`/members/${encodeURIComponent(email)}`, { method: "PATCH", body: patch }), {
        loading: "Saving permissions", waiting: memberName, success: ["Permissions saved", memberName],
        // The row reports a failure in place.
        error: false,
      });
      refocus.current = confirmed;
      setCommitted(patch);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  };

  const roleControl = (id?: string) => <ChoiceSelect id={id} label="Role" value={patch.role}
    options={editableRoles} disabled={busy} onValueChange={(role) => update({ ...patch, role })} />;
  const accessControl = (form?: string) => <label className="checkbox">
    <input form={form} type="checkbox" checked={patch.disabled} disabled={busy}
      onChange={(event) => update({ ...patch, disabled: event.target.checked })} /> Disable access
  </label>;

  return <tr role="row">
    <th role="rowheader" scope="row">{memberName}</th>
    <td role="cell">
      <div className="member-wide">{roleControl()}</div>
      <div className="member-compact"><Badge variant="outline">
        {committed.role === "maintainer" ? "Maintainer" : "Member"}
      </Badge></div>
    </td>
    <td role="cell">
      <div className="member-access">
        <AccessBadge disabled={committed.disabled} />
        <div className="member-wide">{accessControl(formId)}</div>
      </div>
    </td>
    <td role="cell">
      <div className="member-compact">
        <Button type="button" variant="outline" aria-label={`Edit permissions for ${memberName}`}
          aria-expanded={editing} aria-controls={formId} onClick={() => setEditing(!editing)}>Edit permissions</Button>
      </div>
      <form className="member-form" id={formId} data-editing={editing || undefined}
        onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <fieldset className="flow member-actions">
          <legend className="sr-only">Permissions for {memberName}</legend>
          <div className="member-compact">
            <div className="field"><label htmlFor={narrowRoleId}>Role</label>{roleControl(narrowRoleId)}</div>
            {accessControl()}
          </div>
          {disabling ? <>
            <HoldButton aria-label={`Hold to disable access for ${memberName}`} aria-describedby={warningId} icon={UserX}
              completeLabel="Confirmed" disabled={busy} onHoldComplete={() => void save(true)}>Hold to disable access</HoldButton>
            <p id={warningId} className="member-disable-warning">
              They’re signed out and can’t sign in to this workspace, and any MCP tokens issued to them stop working.
              Their drafts and Changes stay as they are. You can restore access later.
            </p>
          </> : <Button ref={saveButton} type="submit" variant={changed ? "default" : "outline"} disabled={!changed || busy} focusableWhenDisabled>Save permissions</Button>}
        </fieldset>
      </form>
      {error !== undefined && <Failure error={error} />}
    </td>
  </tr>;
};
