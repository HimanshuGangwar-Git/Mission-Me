import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { e2e, hasServiceRole } from "./env";
import { probeDate, seedUserRows } from "./seed";
import { USER_BUCKETS, USER_TABLES } from "./tables";
import { removeUserFiles } from "../../src/lib/supabase/purge";

// This test creates one throwaway account in the project, adds rows and files to it, deletes it, and checks that nothing is left.
// The browser's delete button is not used: the sign-in allow-list would refuse a throwaway account.
const SKIP = "Needs SUPABASE_SERVICE_ROLE_KEY in .env.local. The test creates and deletes one throwaway account.";

test.describe("account deletion removes every row and every stored file", () => {
  test.skip(!hasServiceRole, SKIP);

  test("a deleted account leaves nothing behind in any user table or bucket", async () => {
    test.setTimeout(300_000);
    const admin = createClient(e2e.url, e2e.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const stamp = Date.now();
    const email = `e2e-delete-${stamp}@example.test`;
    const password = `e2e-${stamp}-throwaway-pass`;

    const { data: made, error: madeError } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    expect(madeError, "could not create the throwaway account").toBeNull();
    const userId = made.user!.id;

    try {
      const user = createClient(e2e.url, e2e.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { error: signInError } = await user.auth.signInWithPassword({ email, password });
      expect(signInError, "could not sign in to the throwaway account").toBeNull();

      await seedUserRows(user, admin, userId, `E2E del ${stamp % 100_000}`, probeDate());

      // A file in each bucket, one at the top of the owner's folder and one two folders down.
      for (const bucket of USER_BUCKETS) {
        const isPdf = bucket === "documents";
        const type = isPdf ? "application/pdf" : "image/png";
        const ext = isPdf ? "pdf" : "png";
        for (const path of [`${userId}/top.${ext}`, `${userId}/2027/01/nested.${ext}`]) {
          const { error } = await user.storage.from(bucket).upload(path, new Blob(["probe"], { type }), { contentType: type });
          expect(error, `${bucket}: could not upload ${path}`).toBeNull();
        }
      }

      // The same two steps the account deletion takes, in the same order: the files first, then the account.
      await removeUserFiles(admin, userId);
      const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
      expect(deleteError, "could not delete the throwaway account").toBeNull();

      for (const table of USER_TABLES) {
        const { count, error } = await admin.from(table).select("*", { count: "exact", head: true }).eq("user_id", userId);
        expect(error, `${table}: count failed`).toBeNull();
        expect(count, `${table}: rows are left after the account was deleted`).toBe(0);
      }
      for (const bucket of USER_BUCKETS) {
        const { data, error } = await admin.storage.from(bucket).list(userId, { limit: 100 });
        expect(error, `${bucket}: list failed`).toBeNull();
        expect(data ?? [], `${bucket}: files are left after the account was deleted`).toHaveLength(0);
      }
    } finally {
      // If a step above failed, remove what is left, so the throwaway account does not stay in the project.
      await removeUserFiles(admin, userId).catch(() => undefined);
      await admin.auth.admin.deleteUser(userId).catch(() => undefined);
    }
  });
});
