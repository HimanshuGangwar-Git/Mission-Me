import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { e2e } from "./env";

const TODAY_HEADING = /Good (morning|afternoon|evening)/;
const ONBOARDING_HEADING = "Let's set up your day";

/**
 * Clears what the journey test creates, so each run starts the day with no missions and no debrief.
 * Removes the "E2E mission" tasks and this test user's debriefs (one per day, so a second run would be blocked).
 * Runs as the test user, so row level security limits it to that user's own rows.
 */
export async function clearJourneyData(email: string, password: string) {
  const db = createClient(e2e.url, e2e.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: signInError } = await db.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  const { error: tasksError } = await db.from("tasks").delete().like("title", "E2E mission%");
  if (tasksError) throw tasksError;
  const { error: debriefsError } = await db.from("debriefs").delete().gte("debrief_date", "1900-01-01");
  if (debriefsError) throw debriefsError;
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
