"use client";

import * as React from "react";
import { apiGet, ApiError } from "./api";

/**
 * Minimal data hook: fetch on mount / when `path` changes, expose refetch, optional polling.
 * Deliberately small — no cache layer to reason about.
 */
export function useApi<T>(path: string | null, opts: { pollMs?: number; enabled?: boolean } = {}) {
  const [data, setData] = React.useState<T | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState<boolean>(Boolean(path));
  const [version, setVersion] = React.useState(0);
  const enabled = opts.enabled ?? true;

  React.useEffect(() => {
    if (!path || !enabled) {
      setLoading(false);
      return;
    }
    const ac = new AbortController();
    let cancelled = false;
    setLoading((prev) => prev || data === null);
    apiGet<T>(path, ac.signal)
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setError(null);
        }
      })
      .catch((e) => {
        if (!cancelled && e?.name !== "AbortError") setError(e instanceof ApiError ? e : new ApiError("INTERNAL", String(e?.message ?? e), 0));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      ac.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, version, enabled]);

  React.useEffect(() => {
    if (!opts.pollMs || !path || !enabled) return;
    const id = setInterval(() => setVersion((v) => v + 1), opts.pollMs);
    return () => clearInterval(id);
  }, [opts.pollMs, path, enabled]);

  const refetch = React.useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, loading, refetch, setData };
}
