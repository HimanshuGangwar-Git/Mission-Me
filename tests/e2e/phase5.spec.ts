import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { e2e, hasSupabase, SKIP_REASON } from "./env";
import { clearJourneyData, signInToToday } from "./helpers";
import { EXPORT_TABLES } from "../../src/lib/export";

// Every Phase 5 screen, with the heading it must show. Each one must open with no error.
const SCREENS: Array<{ path: string; heading: string | RegExp }> = [
  { path: "/life/journal", heading: "Journal" },
  { path: "/life/learning", heading: "Learning" },
  { path: "/life/people", heading: "People" },
  { path: "/life/home", heading: "Home" },
  { path: "/life/home/documents", heading: "Documents" },
  { path: "/life/health", heading: "Health" },
  { path: "/life/health/medicines", heading: "Medicines" },
  { path: "/life/health/appointments", heading: "Appointments" },
  { path: "/search", heading: "Search" },
  { path: "/review/month", heading: /20\d\d/ },
  { path: "/review/year", heading: /20\d\d/ },
];

async function signedInClient(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(e2e.url, e2e.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

test.describe("Phase 5 screens work with the real database", () => {
  test.skip(!hasSupabase, SKIP_REASON);

  test.beforeAll(async () => {
    await clearJourneyData(e2e.userA.email, e2e.userA.password);
  });

  test("every Phase 5 screen opens with its heading and shows no error", async ({ page }) => {
    test.setTimeout(240_000);
    await signInToToday(page, e2e.userA.email, e2e.userA.password);
    for (const screen of SCREENS) {
      await page.goto(screen.path);
      await expect(page.getByRole("heading", { level: 1, name: screen.heading })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("alert").filter({ hasText: /could not|went wrong|not set up|try again/i })).toHaveCount(0);
    }
  });

  test("health: steps and a meal are saved and shown", async ({ page }) => {
    await signInToToday(page, e2e.userA.email, e2e.userA.password);
    await page.goto("/life/health");

    // Each card is found by its accessible name. A value unique to this run makes sure the check sees the new save, not an old one.
    const value = 7000 + (Date.now() % 1000);
    const steps = page.getByRole("region", { name: "Steps", exact: true });
    await page.locator("#steps-input").fill(String(value));
    await steps.getByRole("button", { name: "Save", exact: true }).click();
    await expect(steps.getByText(`Today: ${value.toLocaleString("en-IN")} steps.`)).toBeVisible({ timeout: 15_000 });

    await page.locator("#meal-text").fill("E2E lunch");
    await page.getByRole("button", { name: "Add meal" }).click();
    const meals = page.getByRole("region", { name: "Meals", exact: true });
    await expect(meals.getByText("E2E lunch")).toBeVisible({ timeout: 15_000 });
  });

  test("home: an item is added to the shopping list", async ({ page }) => {
    await signInToToday(page, e2e.userA.email, e2e.userA.password);
    await page.goto("/life/home");

    await page.getByLabel("Item", { exact: true }).fill("E2E milk");
    await page.getByRole("button", { name: "Add to list" }).click();
    await expect(page.getByText("E2E milk")).toBeVisible({ timeout: 15_000 });
  });

  test("search finds a learning item by a word in its title", async ({ page }) => {
    const db = await signedInClient(e2e.userA.email, e2e.userA.password);
    const { data: who } = await db.auth.getUser();
    const title = "E2E search probe book";
    const { error } = await db.from("learning_items").insert({ user_id: who.user!.id, title });
    expect(error, "could not add the search probe").toBeNull();
    try {
      await signInToToday(page, e2e.userA.email, e2e.userA.password);
      await page.goto("/search?q=search%20probe");
      await expect(page.getByText(title)).toBeVisible({ timeout: 20_000 });
    } finally {
      await db.from("learning_items").delete().eq("title", title);
    }
  });

  test("export downloads every table, including the Phase 5 tables", async ({ page }) => {
    await signInToToday(page, e2e.userA.email, e2e.userA.password);
    await page.goto("/settings");

    const downloaded = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export all data (JSON)" }).click();
    const file = await downloaded;
    const data = JSON.parse(readFileSync((await file.path())!, "utf8")) as Record<string, unknown>;

    expect(Object.keys(data).sort()).toEqual([...EXPORT_TABLES].sort());
    for (const table of EXPORT_TABLES) {
      expect(Array.isArray(data[table]), `${table} is missing from the export`).toBe(true);
    }
  });
});
