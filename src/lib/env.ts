// Environment access. Secret values are read only on the server.

export const publicEnv = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  // The publishable key (new name) is preferred. The older anon key name still works.
  anonKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};

export function isSupabaseConfigured(): boolean {
  // https is required. Plain http is allowed only for a local stand-in (localhost) used in visual checks.
  const urlOk = publicEnv.url.startsWith("https://") || publicEnv.url.startsWith("http://localhost");
  return urlOk && publicEnv.anonKey.length > 20;
}

/** Only the emails listed here may sign up or sign in. Checked on the server. */
export function allowedEmails(): string[] {
  return (process.env.ALLOWED_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isEmailAllowed(email: string, list: string[] = allowedEmails()): boolean {
  const normalised = email.trim().toLowerCase();
  return normalised.length > 0 && list.includes(normalised);
}
