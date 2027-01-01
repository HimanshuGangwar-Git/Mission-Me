// Takes screenshots of every screen at 360, 390, 768 and 1440px, light and dark, against the mock Supabase.
// Usage: node scripts/visual-check.mjs <outDir>
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "shots";
mkdirSync(out, { recursive: true });
const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const ROUTES = [
  "/",
  "/plan",
  "/debrief",
  "/calendar",
  "/reminders",
  "/notes",
  "/clock",
  "/life",
  "/life/money",
  "/life/money/accounts",
  "/life/money/budgets",
  "/life/money/bills",
  "/life/money/savings",
  "/life/money/lending",
  "/life/money/investments",
  "/life/money/net-worth",
  "/life/money/import",
  "/life/health",
  "/life/work",
  "/life/habits",
  "/life/content",
  "/life/content/calendar",
  "/life/content/templates",
  "/life/content/performance",
  "/life/content/c-idea-2",
  "/life/content/c-idea-5",
  "/life/journal",
  "/life/learning",
  "/life/learning/l-book",
  "/life/people",
  "/life/people/p-alex",
  "/life/home",
  "/life/home/documents",
  "/life/health/medicines",
  "/life/health/appointments",
  "/search?q=milk",
  "/review",
  "/review/month",
  "/review/year",
  "/settings",
  "/debrief",
  "/onboarding",
  "/login",
];
const VIEWS = [
  { name: "small", width: 360, height: 740 },
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "laptop", width: 1440, height: 900 },
];
const THEMES = ["light", "dark"];

// A fake session cookie that @supabase/ssr accepts for the mock project ("localhost").
const session = {
  access_token: "mock.access.token",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: "mock-refresh",
  user: { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", email: "visual-check@example.com" },
};
const cookieValue = "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url");

const browser = await chromium.launch();
const problems = [];
for (const view of VIEWS) {
  for (const theme of THEMES) {
    const context = await browser.newContext({
      viewport: { width: view.width, height: view.height },
      colorScheme: theme,
      deviceScaleFactor: 1,
      isMobile: view.width < 600,
      hasTouch: view.width < 600,
    });
    await context.addCookies([{ name: "sb-localhost-auth-token", value: cookieValue, domain: "localhost", path: "/" }]);
    for (const route of ROUTES) {
      const page = await context.newPage();
      page.on("pageerror", (e) => problems.push(`${route} ${view.name} ${theme}: pageerror ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "error") problems.push(`${route} ${view.name} ${theme}: console ${m.text().slice(0, 200)}`);
      });
      await page.goto(BASE + route, { waitUntil: "networkidle" }).catch((e) => problems.push(`${route}: ${e.message}`));
      await page.waitForTimeout(400);
      // A page wider than the screen scrolls sideways on a phone. Report how many pixels it overflows by.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 0) problems.push(`${route} ${view.name} ${theme}: page is ${overflow}px wider than the screen`);
      const slug = route.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "root";
      const file = join(out, `${slug}-${view.name}-${theme}.png`);
      await page.screenshot({ path: file, fullPage: true });
      await page.close();
    }
    await context.close();
  }
}
// Signed-out pages: the login screen has no session cookie.
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light", isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`login signed-out: pageerror ${e.message}`));
  await page.goto(BASE + "/login", { waitUntil: "networkidle" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 0) problems.push(`login signed-out: page is ${overflow}px wider than the screen`);
  await page.screenshot({ path: join(out, "login-signed-out-phone-light.png"), fullPage: true });
  await context.close();
}
await browser.close();
console.log(problems.length ? problems.join("\n") : "no page errors, console errors or sideways scrolling");
if (problems.length) process.exitCode = 1;
