import { useId, useState } from "react";
import { request } from "../../shared/api/authoring.ts";
import type { TeamRole } from "../../shared/api/authoring.ts";
import { Badge, Button, ChoiceSelect } from "../../shared/ui/primitives.tsx";
import { visibleText } from "../../shared/text.ts";
import { Empty, Failure, Loading } from "../../shared/ui/feedback.tsx";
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
      state.data.members.length === 0 ? <Empty>No members to manage.</Empty> :
        <div className="panel table-scroll" role="region" aria-label="Member permissions" tabIndex={0}>
          <table className="data-table members-table" aria-label="Workspace members">
            <thead><tr>
              <th scope="col">Member</th><th scope="col">Role</th><th scope="col">Access</th><th scope="col">Actions</th>
            </tr></thead>
            <tbody>{state.data.members.map(({ email, role, disabled }) => role === "admin"
              ? <tr key={email}>
                <th scope="row">{visibleText(email)}</th>
                <td><Badge variant="outline">Admin</Badge></td>
                <td><AccessBadge disabled={disabled} /></td>
                <td><small className="muted">Admin permissions are managed outside this page.</small></td>
              </tr>
              : <EditableMemberRow key={email} email={email} initial={{ role, disabled }} />)}</tbody>
          </table>
        </div>}
  </>;
};

const EditableMemberRow = ({ email, initial }: { email: string; initial: Patch }) => {
  const formId = useId();
  const [committed, setCommitted] = useState(initial);
  const [patch, setPatch] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>();
  const changed = patch.role !== committed.role || patch.disabled !== committed.disabled;

  const update = (patch: Patch) => {
    setPatch(patch);
    setSaved(false);
    setError(undefined);
  };

  const save = async () => {
    if (!changed || busy) return;
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try {
      await request<unknown>(`/members/${encodeURIComponent(email)}`, { method: "PATCH", body: patch });
      setCommitted(patch);
      setSaved(true);
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  };

  return <tr>
    <th scope="row">{visibleText(email)}</th>
    <td>
      <ChoiceSelect label="Role" value={patch.role} options={editableRoles} disabled={busy}
        onValueChange={(role) => update({ ...patch, role })} />
    </td>
    <td>
      <div className="member-access">
        <AccessBadge disabled={committed.disabled} />
        <label className="checkbox"><input form={formId} type="checkbox" checked={patch.disabled} disabled={busy}
          onChange={(event) => update({ ...patch, disabled: event.target.checked })} /> Disable access</label>
      </div>
    </td>
    <td>
      <form className="member-actions" id={formId} onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <Button type="submit" disabled={!changed || busy}>{busy ? "Saving…" : "Save permissions"}</Button>
        {saved && <small className="muted" role="status">Permissions saved.</small>}
        {error !== undefined && <Failure error={error} />}
      </form>
    </td>
  </tr>;
};
