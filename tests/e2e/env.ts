// Test configuration. The end-to-end and security tests need a real Supabase project (see docs/SETUP.md).
// They are skipped, with a clear message, when the variables are missing.

export const e2e = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  anonKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  userA: { email: process.env.E2E_USER_EMAIL ?? "", password: process.env.E2E_USER_PASSWORD ?? "" },
  userB: { email: process.env.E2E_OTHER_EMAIL ?? "", password: process.env.E2E_OTHER_PASSWORD ?? "" },
  blockedEmail: process.env.E2E_BLOCKED_EMAIL ?? "stranger-not-allowed@example.com",
  // Used only by Node test code, to create and delete one throwaway account. It never reaches the browser.
  serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
};

export const hasSupabase = Boolean(e2e.url && e2e.anonKey && e2e.userA.email && e2e.userA.password);
export const hasTwoUsers = hasSupabase && Boolean(e2e.userB.email && e2e.userB.password);
export const hasServiceRole = hasSupabase && Boolean(e2e.serviceRoleKey);
export const SKIP_REASON =
  "Needs a Supabase project and test accounts. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, E2E_USER_EMAIL, E2E_USER_PASSWORD (see docs/SETUP.md).";
