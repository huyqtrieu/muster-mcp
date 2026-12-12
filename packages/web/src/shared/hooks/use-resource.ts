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
  return {
    state: result?.path === path && result.revision === revision && result.refresh === refresh ? result.state : { loading: true } as const,
    reload: () => setRevision((n) => n + 1),
  };
};
