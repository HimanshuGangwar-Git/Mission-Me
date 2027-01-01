import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { e2e } from "./env";

const TODAY_HEADING = /Good (morning|afternoon|evening)/;
const ONBOARDING_HEADING = "Let's set up your day";

/**
 * Clears what the tests create, so each run starts from the same place.
 * Removes the "E2E mission" tasks, this test user's debriefs (one per day, so a second run would be blocked),
 * and every money row the Money tests made. Money test rows always start with "E2E " so they can be found.
 * Runs as the test user, so row level security limits it to that user's own rows.
 */
export async function clearJourneyData(email: string, password: string) {
  const db = createClient(e2e.url, e2e.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: signIn, error: signInError } = await db.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;

  const { error: tasksError } = await db.from("tasks").delete().like("title", "E2E mission%");
  if (tasksError) throw tasksError;
  const { error: debriefsError } = await db.from("debriefs").delete().gte("debrief_date", "1900-01-01");
  if (debriefsError) throw debriefsError;

  // Money: rows that point at other rows go first, so nothing is left pointing at a deleted row.
  const steps: Array<[string, PromiseLike<{ error: { message: string } | null }>]> = [
    ["money_entries", db.from("money_entries").delete().like("note", "E2E %")],
    ["transfers", db.from("transfers").delete().like("note", "E2E %")],
    ["loans", db.from("loans").delete().like("person", "E2E %")],
    ["import_batches", db.from("import_batches").delete().like("file_name", "E2E %")],
    ["obligations", db.from("obligations").delete().like("name", "E2E %")],
    ["savings_goals", db.from("savings_goals").delete().like("name", "E2E %")],
    ["investments", db.from("investments").delete().like("name", "E2E %")],
    ["accounts", db.from("accounts").delete().like("name", "E2E %")],
    ["budgets", db.from("budgets").delete().gte("created_at", "1900-01-01")],
  ];
  for (const [table, step] of steps) {
    const { error } = await step;
    if (error) throw new Error(`Could not clear ${table}: ${error.message}`);
  }

  // Receipt photos the tests uploaded: each user's files sit in folders named by entry id.
  const userId = signIn.user?.id;
  if (userId) {
    const bucket = db.storage.from("receipts");
    const { data: folders } = await bucket.list(userId, { limit: 1000 });
    for (const folder of folders ?? []) {
      const { data: files } = await bucket.list(`${userId}/${folder.name}`, { limit: 1000 });
      const paths = (files ?? []).map((f) => `${userId}/${folder.name}/${f.name}`);
      if (paths.length > 0) await bucket.remove(paths);
    }
  }
}

/**
 * Signs in, finishes onboarding if the account is new, and waits until Today is showing.
 * A new account is sent to onboarding by the app, so the test waits for either screen before deciding.
 */
export async function signInToToday(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/");
  const today = page.getByRole("heading", { name: TODAY_HEADING });
  const onboarding = page.getByRole("heading", { name: ONBOARDING_HEADING });
  await expect(today.or(onboarding)).toBeVisible({ timeout: 30_000 });

  if (await onboarding.isVisible()) {
    await page.getByLabel("Your name").fill("Test");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Skip money for now" }).click();
    await expect(today).toBeVisible({ timeout: 30_000 });
  }
}
