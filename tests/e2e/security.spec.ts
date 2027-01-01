import { test, expect } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { e2e, hasTwoUsers, hasSupabase, hasServiceRole, SKIP_REASON } from "./env";
import { PLAN, adminClient, probeDate, removeSeeded, seedUserRows, spoofInsert, type Created } from "./seed";
import { USER_BUCKETS, USER_TABLES } from "./tables";

async function clientFor(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(e2e.url, e2e.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

const NEEDS_SERVICE_ROLE =
  "Needs SUPABASE_SERVICE_ROLE_KEY in .env.local: the test adds the rows the server writes (ai_usage, reminder_log, reminder_sends) with it.";

test.describe("row level security: a second user cannot see or change the first user's data", () => {
  test.skip(!hasTwoUsers, SKIP_REASON);

  test("user B cannot read, change, delete or add as user A, in any user table", async () => {
    test.skip(!hasServiceRole, NEEDS_SERVICE_ROLE);
    test.setTimeout(240_000);
    const a = await clientFor(e2e.userA.email, e2e.userA.password);
    const b = await clientFor(e2e.userB.email, e2e.userB.password);
    const aId = (await a.auth.getUser()).data.user!.id;
    const admin = adminClient();
    const tag = `E2E sec ${Date.now() % 100_000}`;
    const date = probeDate();
    const created: Created[] = [];
    const strays: Created[] = [];
    try {
      const seeded = await seedUserRows(a, admin, aId, tag, date);
      created.push(...seeded.created);

      for (const table of USER_TABLES) {
        const step = PLAN.find((s) => s.table === table);
        expect(step, `${table} has no seed row`).toBeDefined();

        // A can see its own row, so the checks below mean something.
        const { data: own } = await a.from(table).select("user_id").eq("user_id", aId).limit(1);
        expect(own ?? [], `${table}: user A cannot see its own row`).toHaveLength(1);

        // B cannot read A's rows.
        const { data: seen, error: readError } = await b.from(table).select("user_id").eq("user_id", aId);
        expect(readError, `${table}: user B's read failed`).toBeNull();
        expect(seen ?? [], `${table}: user B can read user A's rows`).toHaveLength(0);

        // B cannot change A's rows.
        const { data: changed } = await b.from(table).update({ updated_at: new Date().toISOString() }).eq("user_id", aId).select("user_id");
        expect(changed ?? [], `${table}: user B changed user A's rows`).toHaveLength(0);

        // B cannot delete A's rows.
        const { data: removed } = await b.from(table).delete().eq("user_id", aId).select("user_id");
        expect(removed ?? [], `${table}: user B deleted user A's rows`).toHaveLength(0);

        // B cannot add a row that claims to belong to A. If one gets in, it is removed afterwards.
        const spoof = await spoofInsert(b, aId, step!, seeded.ids, date, tag);
        if (!step!.singleton) {
          for (const row of (spoof.data ?? []) as Array<{ id: string }>) strays.push({ table, id: row.id });
        }
        expect(spoof.error, `${table}: user B added a row as user A`).not.toBeNull();

        // A's row is still there.
        const { data: still } = await a.from(table).select("user_id").eq("user_id", aId).limit(1);
        expect(still ?? [], `${table}: user A's row is gone`).toHaveLength(1);
      }
    } finally {
      const leftovers = await removeSeeded(a, admin, [...strays, ...created]);
      if (leftovers.length > 0) console.warn(`Test rows left behind: ${leftovers.join("; ")}`);
    }
  });

  test("user B cannot read, list, sign, remove or add to user A's stored files", async () => {
    test.setTimeout(180_000);
    const a = await clientFor(e2e.userA.email, e2e.userA.password);
    const b = await clientFor(e2e.userB.email, e2e.userB.password);
    const aId = (await a.auth.getUser()).data.user!.id;
    const tag = `E2E-sec-${Date.now() % 100_000}`;
    const uploaded: Array<{ bucket: string; path: string }> = [];
    try {
      for (const bucket of USER_BUCKETS) {
        const isPdf = bucket === "documents";
        const type = isPdf ? "application/pdf" : "image/png";
        const ext = isPdf ? "pdf" : "png";
        const path = `${aId}/${tag}/probe.${ext}`;

        const { error: uploadError } = await a.storage.from(bucket).upload(path, new Blob(["probe"], { type }), { contentType: type });
        expect(uploadError, `${bucket}: user A could not upload its own file`).toBeNull();
        uploaded.push({ bucket, path });

        const own = await a.storage.from(bucket).download(path);
        expect(own.error, `${bucket}: user A cannot download its own file`).toBeNull();

        const read = await b.storage.from(bucket).download(path);
        expect(read.error, `${bucket}: user B downloaded user A's file`).not.toBeNull();

        const listed = await b.storage.from(bucket).list(aId, { limit: 100 });
        expect(listed.data ?? [], `${bucket}: user B can list user A's folder`).toHaveLength(0);

        const signed = await b.storage.from(bucket).createSignedUrl(path, 60);
        expect(signed.error, `${bucket}: user B got a link to user A's file`).not.toBeNull();

        const removed = await b.storage.from(bucket).remove([path]);
        expect(removed.data ?? [], `${bucket}: user B removed user A's file`).toHaveLength(0);
        const stillThere = await a.storage.from(bucket).download(path);
        expect(stillThere.error, `${bucket}: user A's file was removed by user B`).toBeNull();

        const spoofPath = `${aId}/${tag}/spoof.${ext}`;
        const spoofed = await b.storage.from(bucket).upload(spoofPath, new Blob(["x"], { type }), { contentType: type });
        if (!spoofed.error) uploaded.push({ bucket, path: spoofPath });
        expect(spoofed.error, `${bucket}: user B uploaded into user A's folder`).not.toBeNull();
      }
    } finally {
      for (const { bucket, path } of uploaded) await a.storage.from(bucket).remove([path]);
    }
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
