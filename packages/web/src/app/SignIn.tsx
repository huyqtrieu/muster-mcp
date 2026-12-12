import { useState } from "react";
import { request, type Identity, type TeamRole } from "../shared/api/authoring.ts";
import { Failure } from "../shared/ui/feedback.tsx";
import { Button } from "../shared/ui/primitives.tsx";

const demoRoles = ["member", "maintainer", "admin"] as const satisfies readonly TeamRole[];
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
    <p className="eyebrow">Team authoring</p>
    <h1 id="sign-in-heading">{devSignIn ? "Choose a demo identity" : "Sign-in required"}</h1>
    {devSignIn ? <>
      <p>Use a fixed local persona to try drafting, reviewing, or administering team membership.</p>
      <p className="notice">{demoNotice}</p>
      <div className="sign-in-roles">{demoRoles.map((role) => <Button key={role} type="button"
        variant={role === "member" ? "default" : "outline"} disabled={!!busy}
        onClick={() => void signIn(role)}>{busy === role ? "Signing in…" : `Continue as ${role}`}</Button>)}</div>
    </> : <>
      <p>Sign in again through your team’s Cloudflare Access entry point, then check your session.</p>
      <Button type="button" onClick={checkSession}>Check session</Button>
    </>}
    {error !== undefined && <Failure error={error} />}
  </section>;
};
