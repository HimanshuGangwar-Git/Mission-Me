import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { e2e, hasSupabase, SKIP_REASON } from "./env";
import { clearJourneyData, signInToToday } from "./helpers";

// Every row these tests create has a name, topic or title that starts with "E2E ", so clearJourneyData removes it
// before each test. These tests need migration 0005 on the test project (supabase/migrations/0005_content_phase4.sql).

expect.configure({ timeout: 15_000 });

/** A date key in the app's time zone, the given number of days from today. */
function daysFromToday(n: number): string {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Signs in as the test user, so the checks below go through row level security like the app does. */
async function userDb() {
  const db = createClient(e2e.url, e2e.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await db.auth.signInWithPassword({ email: e2e.userA.email, password: e2e.userA.password });
  if (error) throw error;
  return db;
}

/** The live Plan tasks with this exact title. */
async function tasksTitled(title: string) {
  const db = await userDb();
  const { data, error } = await db.from("tasks").select("title, planned_date, status, life_area").eq("title", title).is("deleted_at", null);
  if (error) throw error;
  return data ?? [];
}

async function newIdea(page: Page, name: string, publishDate?: string) {
  await page.goto("/life/content");
  await page.getByRole("button", { name: "New idea", exact: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "New idea" });
  await sheet.getByLabel("Name", { exact: true }).fill(name);
  if (publishDate) await sheet.getByLabel("Publish date", { exact: true }).fill(publishDate);
  await sheet.getByRole("button", { name: "Add idea", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: `Added "${name}" to Idea` })).toBeVisible();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
}

function column(page: Page, stage: string) {
  return page.getByRole("region", { name: stage, exact: true });
}

test.describe("content: board, steps, templates, calendar, performance", () => {
  test.skip(!hasSupabase, SKIP_REASON);
  test.setTimeout(240_000);

  test.beforeEach(async ({ page }) => {
    await clearJourneyData(e2e.userA.email, e2e.userA.password);
    await signInToToday(page, e2e.userA.email, e2e.userA.password);
  });

  test("cards move by drag and by buttons, and the order survives a reload", async ({ page }) => {
    await newIdea(page, "E2E Card one");
    await newIdea(page, "E2E Card two");

    // Drag: the card is dropped on the Script column.
    await page.getByRole("link", { name: "E2E Card one", exact: true }).dragTo(column(page, "Script").locator("ul"));
    await expect(column(page, "Script").getByRole("link", { name: "E2E Card one", exact: true })).toBeVisible();
    await expect(column(page, "Idea").getByRole("link", { name: "E2E Card one", exact: true })).toHaveCount(0);

    // Buttons: the second card moves on to Script with its arrow button.
    await page.getByRole("button", { name: "Move E2E Card two on to Script" }).click();
    await expect(column(page, "Script").getByRole("link", { name: "E2E Card two", exact: true })).toBeVisible();

    // Undo puts it back in Idea. The button is chosen inside the notice for that move, in case others are showing.
    await page
      .getByRole("status")
      .filter({ hasText: 'Moved "E2E Card two" to Script' })
      .getByRole("button", { name: "Undo", exact: true })
      .click();
    await expect(column(page, "Idea").getByRole("link", { name: "E2E Card two", exact: true })).toBeVisible();

    // Both positions were saved, so a reload shows the same board.
    await page.reload();
    await expect(column(page, "Script").getByRole("link", { name: "E2E Card one", exact: true })).toBeVisible();
    await expect(column(page, "Idea").getByRole("link", { name: "E2E Card two", exact: true })).toBeVisible();
  });

  test("a production step is a Plan task, and the task follows the publish date and the name", async ({ page }) => {
    await newIdea(page, "E2E Sync idea", daysFromToday(10));
    await page.getByRole("link", { name: "E2E Sync idea", exact: true }).click();
    await page.waitForURL(/\/life\/content\/[0-9a-f-]{36}$/);

    const steps = page.getByRole("region", { name: "Production steps" });
    await steps.getByLabel("New step", { exact: true }).fill("E2E Write script");
    await steps.getByLabel("Days before publishing", { exact: true }).fill("5");
    await steps.getByRole("button", { name: "Add step", exact: true }).click();
    await expect(steps.getByText(/In Plan/).first()).toBeVisible();

    const taskTitle = "Content: E2E Sync idea · E2E Write script";
    let tasks = await tasksTitled(taskTitle);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ planned_date: daysFromToday(5), life_area: "content", status: "open" });

    // A new publish date moves the task: it stays 5 days before the publish day.
    const basics = page.getByRole("region", { name: "Basics" });
    await basics.getByLabel("Publish date", { exact: true }).fill(daysFromToday(12));
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Plan task updated to match" })).toBeVisible();
    tasks = await tasksTitled(taskTitle);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.planned_date).toBe(daysFromToday(7));

    // A new name changes the title of the task.
    await basics.getByLabel("Name", { exact: true }).fill("E2E Sync renamed");
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Plan task updated to match" })).toBeVisible();
    expect(await tasksTitled(taskTitle)).toHaveLength(0);
    tasks = await tasksTitled("Content: E2E Sync renamed · E2E Write script");
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.planned_date).toBe(daysFromToday(7));

    // Ticking the step off ticks off the Plan task too. The box is disabled while the change saves, so wait until it shows as ticked.
    const done = steps.getByLabel("Done: E2E Write script");
    await done.click();
    await expect(done).toBeChecked();
    await expect
      .poll(async () => (await tasksTitled("Content: E2E Sync renamed · E2E Write script"))[0]?.status)
      .toBe("done");
  });

  test("a template starts an idea with its steps in order", async ({ page }) => {
    await page.goto("/life/content/templates");
    await expect(page.getByText("No templates yet")).toBeVisible();
    await page.getByRole("button", { name: "New template", exact: true }).first().click();

    const sheet = page.getByRole("dialog", { name: "New template" });
    await sheet.getByLabel("Template name", { exact: true }).fill("E2E Reel template");
    await sheet.getByLabel("Topic", { exact: true }).fill("E2E Topic");
    await sheet.getByRole("button", { name: "Add step", exact: true }).click();
    await sheet.getByLabel("Step 1", { exact: true }).fill("Script");
    await sheet.getByLabel("Days before", { exact: true }).nth(0).fill("5");
    await sheet.getByRole("button", { name: "Add step", exact: true }).click();
    await sheet.getByLabel("Step 2", { exact: true }).fill("Film");
    await sheet.getByLabel("Days before", { exact: true }).nth(1).fill("3");
    await sheet.getByRole("button", { name: "Save template", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Template added" })).toBeVisible();

    const card = page.getByRole("region", { name: "E2E Reel template", exact: true });
    await expect(card.getByText("Film", { exact: false })).toBeVisible();
    await card.getByRole("button", { name: "Use template", exact: true }).click();

    const start = page.getByRole("dialog", { name: "Start an idea" });
    await start.getByLabel("Idea name", { exact: true }).fill("E2E From template");
    await start.getByRole("button", { name: "Start idea", exact: true }).click();

    await page.waitForURL(/\/life\/content\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: "E2E From template", exact: true })).toBeVisible();
    const steps = page.getByRole("region", { name: "Production steps" });
    const titles = await steps.locator("li p.break-words").allTextContents();
    expect(titles).toEqual(["Script", "Film"]);
  });

  test("the calendar marks weeks short of the target, and a planned post counts toward it", async ({ page }) => {
    await newIdea(page, "E2E Calendar post", daysFromToday(3));
    await page.goto("/life/content/calendar");

    await page.getByLabel("Posts a week", { exact: true }).fill("3");
    await page.getByRole("button", { name: "Save target", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Target set to 3 posts a week" })).toBeVisible();
    await expect(page.getByRole("link", { name: "E2E Calendar post", exact: true })).toBeVisible();
    await expect(page.getByText(/Gap · \d+ posts? short/).first()).toBeVisible();

    // With a target of one, the week holding the post is on track.
    await page.getByLabel("Posts a week", { exact: true }).fill("1");
    await page.getByRole("button", { name: "Save target", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Target set to 1 post a week" })).toBeVisible();
    await expect(page.getByText("On track · 1 post", { exact: true })).toBeVisible();
  });

  test("performance with little data says so, and never shows NaN or Infinity", async ({ page }) => {
    await page.goto("/life/content/performance");
    await expect(page.getByText("No posts logged yet")).toBeVisible();
    await page.getByRole("button", { name: "Log a post", exact: true }).click();

    const first = page.getByRole("dialog", { name: "Log a post" });
    await first.getByLabel("Topic", { exact: true }).fill("E2E Money");
    await first.getByLabel("Views", { exact: true }).fill("0");
    await first.getByLabel("Likes", { exact: true }).fill("0");
    await first.getByLabel("Comments", { exact: true }).fill("0");
    await first.getByLabel("Saves", { exact: true }).fill("0");
    await first.getByLabel("Followers gained", { exact: true }).fill("0");
    await first.getByRole("button", { name: "Save post", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Post logged" })).toBeVisible();

    await expect(page.getByText("No views yet").first()).toBeVisible();
    await expect(page.getByText("Log one more post to compare topics.")).toBeVisible();
    await expect(page.getByText(/NaN|Infinity/)).toHaveCount(0);

    // A second post with views lets the topic be compared: 16 engagements from 200 views is 8%.
    await page.getByRole("button", { name: "Log a post", exact: true }).click();
    const second = page.getByRole("dialog", { name: "Log a post" });
    await second.getByLabel("Topic", { exact: true }).fill("E2E Money");
    await second.getByLabel("Views", { exact: true }).fill("200");
    await second.getByLabel("Likes", { exact: true }).fill("10");
    await second.getByLabel("Comments", { exact: true }).fill("2");
    await second.getByLabel("Saves", { exact: true }).fill("4");
    await second.getByLabel("Followers gained", { exact: true }).fill("1");
    await second.getByRole("button", { name: "Save post", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Post logged" })).toBeVisible();

    const bestTopics = page.getByRole("region", { name: "Best topics", exact: true });
    await expect(bestTopics.getByText("8% · 2 posts")).toBeVisible();
    await expect(bestTopics.getByText("E2E Money")).toBeVisible();
    await expect(page.getByText(/NaN|Infinity/)).toHaveCount(0);
  });

  test("a deleted idea can be undone from the notice", async ({ page }) => {
    await newIdea(page, "E2E Delete me");
    await page.getByRole("link", { name: "E2E Delete me", exact: true }).click();
    await page.waitForURL(/\/life\/content\/[0-9a-f-]{36}$/);
    await page.getByRole("button", { name: "Delete idea", exact: true }).click();

    await page.waitForURL((url) => url.pathname === "/life/content");
    const notice = page.getByRole("status").filter({ hasText: 'Deleted "E2E Delete me"' });
    await expect(notice).toBeVisible();
    await expect(page.getByRole("link", { name: "E2E Delete me", exact: true })).toHaveCount(0);

    await notice.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByRole("link", { name: "E2E Delete me", exact: true })).toBeVisible();
  });
});
