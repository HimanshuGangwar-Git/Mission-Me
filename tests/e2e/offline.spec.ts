import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { e2e, hasSupabase, SKIP_REASON } from "./env";
import { signInToToday } from "./helpers";

// Tags use letters only, so the parser never reads them as an amount.
const tag = `zq${Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 8)}`;

test.describe("offline Quick Add", () => {
  test.skip(!hasSupabase, SKIP_REASON);

  test("three entries added offline are each saved exactly once after reconnecting", async ({ page, context }) => {
    const items = [
      { line: `${tag}coffee 120 upi`, note: `${tag}coffee`, amount: 12000 },
      { line: `${tag}lunch 250 upi`, note: `${tag}lunch`, amount: 25000 },
      { line: `${tag}bus 40 cash`, note: `${tag}bus`, amount: 4000 },
    ];

    await signInToToday(page, e2e.userA.email, e2e.userA.password);

    await context.setOffline(true);
    for (const item of items) {
      await page.getByRole("button", { name: "Add anything" }).first().click();
      await page.getByLabel("What happened, or what to do?").fill(item.line);
      await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
    }

    // Reconnect. Each queued entry is sent with an upsert on its id, so retries cannot duplicate it.
    await context.setOffline(false);
    await page.reload();
    await expect(page.getByRole("heading", { name: /Good/ })).toBeVisible();
    await page.waitForTimeout(4000);

    const db = createClient(e2e.url, e2e.anonKey, { auth: { persistSession: false } });
    const { error } = await db.auth.signInWithPassword({ email: e2e.userA.email, password: e2e.userA.password });
    expect(error).toBeNull();
    for (const item of items) {
      const { data } = await db.from("money_entries").select("amount_paise,note").eq("note", item.note).is("deleted_at", null);
      expect(data ?? [], `"${item.note}" should be saved exactly once`).toHaveLength(1);
      expect(data![0]!.amount_paise).toBe(item.amount);
    }
  });
});
