import { useState } from "react";
import { request, type Identity, type TeamRole } from "../shared/api/authoring.ts";
import { Failure } from "../shared/ui/feedback.tsx";
import { Button } from "../shared/ui/primitives.tsx";

const demoRoles = ["member", "maintainer", "admin"] as const satisfies readonly TeamRole[];
const roleAbilities: Record<(typeof demoRoles)[number], string> = {
  member: "Draft standards and submit them for review.",
  maintainer: "Draft standards and review teammates’ changes.",
  admin: "Review changes and manage team members.",
};
const demoNotice = "Local demo identities are not a login or security configuration for deployment.";

export const SignIn = ({ devSignIn, checkSession }: { devSignIn: boolean; checkSession: () => void }) => {
  const [busy, setBusy] = useState<TeamRole>();
  const [error, setError] = useState<unknown>();

  const signIn = async (persona: TeamRole) => {
    setBusy(persona);
    setError(undefined);
    try {
      await request<Identity>("/dev/session", { method: "POST", body: { persona } });
      checkSession();
    } catch (error) {
      setError(error);
    } finally {
      setBusy(undefined);
    }
  };

  return <section className="panel sign-in" aria-labelledby="sign-in-heading">
    <h1 id="sign-in-heading">{devSignIn ? "Choose a demo identity" : "Sign-in required"}</h1>
    {devSignIn ? <>
      <p>Use a fixed local persona to try drafting, reviewing, or administering team membership.</p>
      <p className="notice">{demoNotice}</p>
      <ul className="sign-in-roles">{demoRoles.map((role) => <li key={role}>
        <Button type="button" variant={role === "member" ? "default" : "outline"} disabled={!!busy}
          aria-describedby={`role-${role}`} onClick={() => void signIn(role)}>
          {busy === role ? "Signing in…" : `Continue as ${role}`}
        </Button>
        <small id={`role-${role}`}>{roleAbilities[role]}</small>
      </li>)}</ul>
    </> : <>
      <p>Sign in again through your team’s Cloudflare Access entry point, then check your session.</p>
      <Button type="button" onClick={checkSession}>Check session</Button>
    </>}
    {error !== undefined && <Failure error={error} />}
  </section>;
};
