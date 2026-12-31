"use client";

import { useCallback, useSyncExternalStore } from "react";

// Small external-store helpers. They read browser state through useSyncExternalStore,
// so screens never set state inside an effect just to read storage.

export const STORE_EVENT = "mm:store";

/** Tells every subscribed component that browser-side storage changed. */
export function notifyStore() {
  window.dispatchEvent(new Event(STORE_EVENT));
}

function subscribeStore(callback: () => void) {
  window.addEventListener(STORE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(STORE_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

/** A localStorage value that updates every screen using it. Server render returns `fallback`. */
export function useLocalValue(key: string, fallback: string | null = null): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(
    subscribeStore,
    () => window.localStorage.getItem(key),
    () => fallback,
  );
  const set = useCallback(
    (next: string | null) => {
      if (next === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, next);
      notifyStore();
    },
    [key],
  );
  return [value, set];
}

/** Whether the device is online. Updates on the browser's online and offline events. */
export function useOnline(): boolean {
  const subscribe = useCallback((callback: () => void) => {
    window.addEventListener("online", callback);
    window.addEventListener("offline", callback);
    return () => {
      window.removeEventListener("online", callback);
      window.removeEventListener("offline", callback);
    };
  }, []);
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
}

/** Live count of queued writes (see offlineQueue.ts). */
export function useStoreSnapshot<T>(read: () => T, server: T): T {
  return useSyncExternalStore(subscribeStore, read, () => server);
}
