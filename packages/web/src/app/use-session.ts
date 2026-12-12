import { useEffect, useState } from "react";
import { ApiError, request, type Identity } from "../shared/api/authoring.ts";

type Session = { state: "loading" } | { state: "error"; error: unknown } |
  { state: "signed-out"; devSignIn: boolean } |
  { state: "ready"; identity: Identity; demo: boolean; mcpConnect: boolean; classificationEnabled: boolean };
type SessionResponse = Identity & { demo?: boolean; mcpConnect?: boolean; classificationEnabled?: boolean };

export const useSession = () => {
  const [session, setSession] = useState<Session>({ state: "loading" });
  const [ending, setEnding] = useState(false);
  const [signOutError, setSignOutError] = useState<unknown>();
  const [revision, setRevision] = useState(0);
  const checkSession = () => {
    setSignOutError(undefined);
    setSession({ state: "loading" });
    setRevision((n) => n + 1);
  };

  useEffect(() => {
    const controller = new AbortController();
    void request<SessionResponse>("/me", { signal: controller.signal }).then(({ demo, mcpConnect, classificationEnabled, ...identity }) => {
      if (!controller.signal.aborted) setSession({
        state: "ready", identity, demo: demo === true, mcpConnect: mcpConnect === true, classificationEnabled: classificationEnabled === true,
      });
    }, (error: unknown) => {
      if (controller.signal.aborted) return;
      setSession(error instanceof ApiError && error.status === 401
        ? { state: "signed-out", devSignIn: error.problem.devSignIn === true }
        : { state: "error", error });
    });
    return () => controller.abort();
  }, [revision]);

  const endDemo = async () => {
    setEnding(true);
    setSignOutError(undefined);
    try {
      await request<void>("/dev/session", { method: "DELETE" });
      checkSession();
    } catch (error) {
      setSignOutError(error);
    } finally {
      setEnding(false);
    }
  };

  return { session, checkSession, ending, signOutError, endDemo };
};
