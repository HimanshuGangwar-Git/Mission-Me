import { test, expect } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { e2e, hasSupabase, SKIP_REASON } from "./env";
import { signInToToday } from "./helpers";

// Every main screen. Pages for one item or person are opened from their lists in the other tests.
const SCREENS = [
  "/", "/plan", "/life", "/life/money", "/life/money/accounts", "/life/money/budgets", "/life/money/bills",
  "/life/money/savings", "/life/money/lending", "/life/money/investments", "/life/money/net-worth", "/life/money/import",
  "/life/health", "/life/health/medicines", "/life/health/appointments", "/life/work", "/life/habits",
  "/life/content", "/life/content/calendar", "/life/content/templates", "/life/content/performance",
  "/life/journal", "/life/learning", "/life/people", "/life/home", "/life/home/documents",
  "/search", "/review", "/review/month", "/review/year", "/settings",
];

// Serious and critical problems fail the test. Moderate and minor ones are printed, so they can be fixed later.
const FAILING = new Set(["serious", "critical"]);

for (const scheme of ["light", "dark"] as const) {
  test.describe(`accessibility in the ${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    test.skip(!hasSupabase, SKIP_REASON);

    test("no serious or critical problems on any main screen", async ({ page }) => {
      test.setTimeout(480_000);
      await signInToToday(page, e2e.userA.email, e2e.userA.password);

      const failing: string[] = [];
      for (const path of SCREENS) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        for (const v of results.violations) {
          if (!FAILING.has(v.impact ?? "")) {
            console.log(`${scheme} ${path}: ${v.id} (${v.impact}), ${v.nodes.length} element(s)`);
            continue;
          }
          failing.push(`${path}: ${v.id} (${v.impact}), ${v.nodes.length} element(s), for example ${v.nodes[0]?.target.join(" ") ?? "?"}`);
        }
      }
      expect(failing, failing.join("\n")).toEqual([]);
    });
  });
}
