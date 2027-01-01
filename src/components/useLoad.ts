"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Loads a screen's data. Pass a loader wrapped in useCallback, so it runs again only when its inputs change.
 * Pass the app's data version as `version`, so the screen reloads after a save anywhere in the app.
 * The last good data stays on screen while a reload runs, so the page does not flash back to "Loading".
 */
export function useLoad<T>(load: () => Promise<T>, version: unknown = 0): { data: T | null; error: string | null; reload: () => void } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    load().then(
      (data) => {
        if (!cancelled) setState({ data, error: null });
      },
      (e: unknown) => {
        if (!cancelled) setState((s) => ({ data: s.data, error: e instanceof Error ? e.message : "This page could not load." }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [load, attempt, version]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { data: state.data, error: state.error, reload };
}
