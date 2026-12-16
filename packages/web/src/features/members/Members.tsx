import { UserX } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { request } from "../../shared/api/authoring.ts";
import type { TeamRole } from "../../shared/api/authoring.ts";
import { Badge, Button, ChoiceSelect } from "../../shared/ui/primitives.tsx";
import { visibleText } from "../../shared/text.ts";
import { Failure } from "../../shared/ui/feedback.tsx";
import { MembersSkeleton } from "../../shared/ui/skeletons.tsx";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { HoldButton } from "../../shared/ui/kokonut/hold-button.tsx";
import { useToast } from "../../shared/ui/kokonut/promise-toast.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { RoleGuide } from "./role-guide.tsx";

type Member = { email: string; role: TeamRole; disabled: boolean };
type EditableRole = Exclude<TeamRole, "admin">;
type Patch = { role: EditableRole; disabled: boolean };

const editableRoles = [{ value: "member", label: "Member" }, { value: "maintainer", label: "Maintainer" }] as const;
const roleName = (role: EditableRole) => role === "maintainer" ? "Maintainer" : "Member";
const AccessBadge = ({ disabled }: { disabled: boolean }) => (
  <Badge variant={disabled ? "danger" : "success"}>{disabled ? "Disabled" : "Active"}</Badge>
);

export const Members = () => {
  const { state, reload } = useResource<{ members: Member[] }>("/members");
  return <>
    <PageHeading title="Members" />
    <div className="members-layout">
      {"loading" in state ? <MembersSkeleton /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
        state.data.members.length === 0 ? <EmptyState title="No members to manage."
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
      <RoleGuide />
    </div>
  </>;
};

/**
 * A teammate's role and access. Both wait for the server: a chosen role changes nothing until Save role, and disabling
 * access sits behind "Disable access…", which reveals its consequences and a hold to confirm.
 */
const EditableMemberRow = ({ email, initial }: { email: string; initial: Patch }) => {
  const formId = useId();
  const wideRoleId = useId();
  const narrowRoleId = useId();
  const warningId = useId();
  const holdId = useId();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [committed, setCommitted] = useState(initial);
  const [role, setRole] = useState(initial.role);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const memberName = visibleText(email);
  const roleChanged = role !== committed.role;

  // Opening the disable step moves focus to its hold button; closing it, or an access change, returns focus to the action
  // that now stands in its place, and a saved role returns it to the role, so focus never drops with the button that had it.
  const actionFocus = useRef<"hold" | "access" | "role" | null>(null);
  const accessButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const target = actionFocus.current;
    actionFocus.current = null;
    if (target === "hold") document.getElementById(holdId)?.focus();
    else if (target === "access") accessButton.current?.focus();
    // The wide and narrow layouts each have a role select; only one shows. The select enables itself a frame after the
    // save ends, so focus waits for it.
    else if (target === "role") requestAnimationFrame(() => [wideRoleId, narrowRoleId].map((id) => document.getElementById(id))
      .find((select) => select?.checkVisibility())?.focus());
  }, [confirming, committed, role]);

  const send = async (patch: Patch, lines: { loading: string; success: string }) => {
    setBusy(true);
    setError(undefined);
    try {
      await toast.promise(request<unknown>(`/members/${encodeURIComponent(email)}`, { method: "PATCH", body: patch }), {
        loading: lines.loading, waiting: memberName, success: [lines.success, memberName],
        // The row reports a failure in place.
        error: false,
      });
      setCommitted(patch);
      return true;
    } catch (problem) {
      setError(problem);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveRole = async () => {
    if (!roleChanged || busy) return;
    // The row shows the new role once the server has it; a refused one goes back to the saved role.
    actionFocus.current = "role";
    if (!await send({ role, disabled: committed.disabled }, { loading: "Saving role", success: "Role changed" })) setRole(committed.role);
  };
  const setAccess = async (disabled: boolean) => {
    if (busy) return;
    actionFocus.current = "access";
    const done = await send({ role: committed.role, disabled }, disabled
      ? { loading: "Disabling access", success: "Access disabled" }
      : { loading: "Restoring access", success: "Access restored" });
    // A refused change leaves the same button in place, focused, beside the error.
    if (done) setConfirming(false);
    else actionFocus.current = null;
  };

  const roleControl = (id?: string) => <ChoiceSelect id={id} label="Role" value={role} options={editableRoles} disabled={busy}
    onValueChange={(next) => { setRole(next); setError(undefined); }} />;
  const saveRoleButton = roleChanged &&
    <Button type="submit" form={formId} disabled={busy} focusableWhenDisabled>Save role</Button>;

  return <tr role="row">
    <th role="rowheader" scope="row">{memberName}</th>
    <td role="cell">
      <div className="member-wide member-role">{roleControl(wideRoleId)}{saveRoleButton}</div>
      <div className="member-compact"><Badge variant="outline">{roleName(committed.role)}</Badge></div>
    </td>
    <td role="cell"><AccessBadge disabled={committed.disabled} /></td>
    <td role="cell">
      <div className="member-compact">
        <Button type="button" variant="outline" aria-label={`Edit permissions for ${memberName}`}
          aria-expanded={editing} aria-controls={formId} onClick={() => setEditing(!editing)}>Edit permissions</Button>
      </div>
      <form className="member-form" id={formId} data-editing={editing || undefined}
        onSubmit={(event) => { event.preventDefault(); void saveRole(); }}>
        <fieldset className="flow member-actions">
          <legend className="sr-only">Permissions for {memberName}</legend>
          <div className="member-compact">
            <div className="field"><label htmlFor={narrowRoleId}>Role</label>{roleControl(narrowRoleId)}</div>
            {saveRoleButton && <div className="member-role-save">{saveRoleButton}</div>}
          </div>
          {committed.disabled
            ? <Button ref={accessButton} type="button" variant="outline" disabled={busy} focusableWhenDisabled
              onClick={() => void setAccess(false)}>Restore access</Button>
            : confirming ? <>
              <p id={warningId} className="member-disable-warning">
                They’re signed out and can’t sign in to this workspace, and any MCP tokens issued to them stop working.
                Their drafts and Changes stay as they are. You can restore access later.
              </p>
              <div className="member-disable-actions">
                <HoldButton id={holdId} aria-label={`Hold to disable access for ${memberName}`} aria-describedby={warningId} icon={UserX}
                  completeLabel="Confirmed" disabled={busy} onHoldComplete={() => void setAccess(true)}>Hold to disable access</HoldButton>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => {
                  actionFocus.current = "access";
                  setConfirming(false);
                }}>Cancel</Button>
              </div>
            </> : <Button ref={accessButton} type="button" variant="ghost" className="member-disable text-destructive hover:text-destructive" disabled={busy} focusableWhenDisabled
              onClick={() => {
                actionFocus.current = "hold";
                setError(undefined);
                setConfirming(true);
              }}>Disable access…</Button>}
        </fieldset>
      </form>
      {error !== undefined && <Failure error={error} />}
    </td>
  </tr>;
};
