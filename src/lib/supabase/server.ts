import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicEnv } from "@/lib/env";

/** Server Supabase client that acts as the signed-in user (cookies). */
export async function getServerSupabase() {
  const cookieStore = await cookies();
  return createServerClient(publicEnv.url, publicEnv.anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component: the proxy refreshes the session instead.
        }
      },
    },
  });
}

/** Service-role client. Bypasses RLS. Used only for deleting an account. Never sent to the browser. */
export function getAdminSupabase() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set on the server");
  // Lazy import keeps the admin client out of any browser bundle.
  return import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(publicEnv.url, key, { auth: { autoRefreshToken: false, persistSession: false } }),
  );
}
