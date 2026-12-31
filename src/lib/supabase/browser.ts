"use client";

import { createBrowserClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";

let client: ReturnType<typeof createBrowserClient> | undefined;

/** Browser Supabase client. Uses only the public URL and anon key. Row Level Security protects the data. */
export function getBrowserSupabase() {
  if (!client) {
    client = createBrowserClient(publicEnv.url, publicEnv.anonKey);
  }
  return client;
}
