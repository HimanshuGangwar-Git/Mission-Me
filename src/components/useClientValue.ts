"use client";

import { useSyncExternalStore } from "react";

const noSubscribe = () => () => undefined;

/**
 * False on the server and during the first client render, true after that. A screen that reads the address bar
 * waits for this, so the server and the browser draw the same first frame.
 */
export function useMounted(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

/** One query parameter from the address bar. Call it only once useMounted() is true. */
export function readParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}
