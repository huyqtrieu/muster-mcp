import { useEffect, useState } from "react";
import { request } from "../api/authoring.ts";

type Resource<T> = { data: T } | { error: unknown } | { loading: true };

export const useResource = <T>(path: string, refresh = 0) => {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ path: string; revision: number; refresh: number; state: Resource<T> }>();
  useEffect(() => {
    const controller = new AbortController();
    const finish = (state: Resource<T>) => {
      if (!controller.signal.aborted) setResult({ path, revision, refresh, state });
    };
    void request<T>(path, { signal: controller.signal }).then(
      (data) => finish({ data }), (error: unknown) => finish({ error }),
    );
    return () => controller.abort();
  }, [path, revision, refresh]);
  const state = result?.path === path && result.revision === revision && result.refresh === refresh ? result.state : { loading: true } as const;
  return {
    state,
    reload: () => setRevision((n) => n + 1),
    /** While a new path loads, the data the previous one returned, so a list can stay in place instead of flashing. */
    stale: "loading" in state && result && "data" in result.state ? result.state.data : undefined,
  };
};
