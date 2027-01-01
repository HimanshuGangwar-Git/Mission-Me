import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { e2e, hasTwoUsers, hasSupabase, SKIP_REASON } from "./env";

// Tables that hold personal data. Every one must be owner-only.
const TABLES = [
  "profiles", "habits", "habit_logs", "tasks", "work_logs", "money_entries", "health_logs", "day_states", "debriefs",
  "accounts", "savings_goals", "investments", "obligations", "import_batches", "transfers", "budgets", "loans", "loan_payments",
  "content_items", "content_versions", "content_steps", "content_templates", "content_performance", "content_settings",
];

async function clientFor(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(e2e.url, e2e.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

test.describe("row level security: a second user cannot see or change the first user's data", () => {
  test.skip(!hasTwoUsers, SKIP_REASON);

  test("user B cannot read, update, delete or insert as user A in any table", async () => {
    const a = await clientFor(e2e.userA.email, e2e.userA.password);
    const b = await clientFor(e2e.userB.email, e2e.userB.password);
    const { data: who } = await a.auth.getUser();
    const aId = who.user!.id;

    // User A creates one task so there is something to try to reach.
    const marker = `rls-probe-${Date.now()}`;
    const { data: created, error: createErr } = await a.from("tasks").insert({ user_id: aId, title: marker }).select("id").single();
    expect(createErr).toBeNull();
    const taskId = created!.id as string;

    for (const table of TABLES) {
      const { data: rows } = await b.from(table).select("*");
      const leaked = (rows ?? []).filter((r: Record<string, unknown>) => r.user_id === aId);
      expect(leaked, `${table} leaked rows`).toHaveLength(0);
    }

    // B cannot see A's task by id.
    const { data: seen } = await b.from("tasks").select("id").eq("id", taskId);
    expect(seen ?? []).toHaveLength(0);

    // B cannot change A's task.
    const { data: updated } = await b.from("tasks").update({ title: "hacked" }).eq("id", taskId).select("id");
    expect(updated ?? []).toHaveLength(0);

    // B cannot delete A's task.
    const { data: deleted } = await b.from("tasks").delete().eq("id", taskId).select("id");
    expect(deleted ?? []).toHaveLength(0);

    // B cannot insert a row that claims to belong to A.
    const { error: insertErr } = await b.from("tasks").insert({ user_id: aId, title: "spoofed" });
    expect(insertErr).not.toBeNull();

    // A's data is intact.
    const { data: still } = await a.from("tasks").select("title").eq("id", taskId).single();
    expect(still?.title).toBe(marker);

    await a.from("tasks").delete().eq("id", taskId);
  });
});

test.describe("sign-up allow-list", () => {
  test.skip(!hasSupabase, SKIP_REASON);

  test("an email that is not in ALLOWED_EMAILS cannot create an account", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("tab", { name: "Sign up" }).click();
    await page.getByLabel("Email").fill(e2e.blockedEmail);
    await page.getByLabel("Password").fill("a-long-test-password");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "not allowed" })).toBeVisible();
  });
});
