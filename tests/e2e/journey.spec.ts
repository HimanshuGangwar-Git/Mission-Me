import { test, expect } from "@playwright/test";
import { e2e, hasSupabase, SKIP_REASON } from "./env";
import { clearJourneyData, signInToToday } from "./helpers";

test.describe("daily loop: missions, expense, debrief, review", () => {
  test.skip(!hasSupabase, SKIP_REASON);

  test("sign in, set 3 missions, complete them, add an expense, debrief, see score in Review", async ({ page }) => {
    await clearJourneyData(e2e.userA.email, e2e.userA.password);
    await signInToToday(page, e2e.userA.email, e2e.userA.password);

    // Choose three missions by typing them into the picker.
    for (const title of ["E2E mission one", "E2E mission two", "E2E mission three"]) {
      await page.getByRole("button", { name: /^(Choose|Add)$/ }).first().click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("New mission").fill(title);
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      await page.keyboard.press("Escape");
      // A new mission is listed on Today, not in the picker.
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
    }

    // Complete all three missions, one at a time. Wait for each to show as done before the next.
    for (const title of ["E2E mission one", "E2E mission two", "E2E mission three"]) {
      await page.getByRole("button", { name: `Mark done: ${title}`, exact: true }).click();
      await expect(page.getByRole("button", { name: `Reopen ${title}`, exact: true })).toBeVisible();
    }
    await expect(page.getByText("3 of 3 missions done")).toBeVisible();

    // Quick Add: one typed line becomes an expense.
    await page.getByRole("button", { name: "Add anything" }).first().click();
    await page.getByLabel("What happened, or what to do?").fill("lunch 250 upi");
    await expect(page.getByRole("button", { name: "Expense" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /Saved ₹250/ })).toBeVisible();

    // Debrief: confirm, mood, energy, note, then the score.
    await page.goto("/debrief");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("radio", { name: /Good/ }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("radio", { name: /Okay/ }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "See my score" }).click();
    await expect(page.getByText(/\/ 100/)).toBeVisible();

    // Review shows the day.
    await page.goto("/review");
    await expect(page.getByRole("heading", { name: "Review" })).toBeVisible();
    await expect(page.getByText("Daily history")).toBeVisible();
  });
});
