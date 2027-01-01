// No server-only guard here: the functions take the admin client as an argument, and only the server action
// calls them. Without the guard, the two-user end-to-end test can run the real purge against real storage.
import type { SupabaseClient } from "@supabase/supabase-js";

// Every private bucket the app uses. Files sit in a folder named by the owner's user id, so one
// listing per bucket finds everything the user owns, however deeply it is nested.
const BUCKETS = ["receipts", "content-covers", "journal-photos", "health-photos", "documents"] as const;

const PAGE = 1000;

/** Everything directly inside a folder. The server returns at most 1000 entries per request, so it is read page by page. */
async function listEntries(admin: SupabaseClient, bucket: string, folder: string): Promise<{ name: string; id: string | null }[] | null> {
  const entries: { name: string; id: string | null }[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await admin.storage.from(bucket).list(folder, { limit: PAGE, offset });
    if (error) {
      if (/not found/i.test(error.message)) return null;
      throw new Error(`Could not list files in ${bucket}.`);
    }
    const page = data ?? [];
    entries.push(...page);
    if (page.length < PAGE) return entries;
  }
}

/** Lists every file path under a folder, walking into sub-folders. Missing buckets are skipped. */
async function listFiles(admin: SupabaseClient, bucket: string, folder: string): Promise<string[] | null> {
  const entries = await listEntries(admin, bucket, folder);
  if (!entries) return null;
  const paths: string[] = [];
  for (const entry of entries) {
    const path = `${folder}/${entry.name}`;
    // A folder has no id in the storage listing. Anything else is a file.
    if (entry.id === null) {
      const nested = await listFiles(admin, bucket, path);
      if (nested) paths.push(...nested);
    } else {
      paths.push(path);
    }
  }
  return paths;
}

/**
 * Removes every stored file that belongs to a user. Run before the account is deleted, so a failure
 * leaves the account in place and the user can try again.
 */
export async function removeUserFiles(admin: SupabaseClient, userId: string): Promise<void> {
  for (const bucket of BUCKETS) {
    const paths = await listFiles(admin, bucket, userId);
    if (!paths) continue;
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
      if (error) throw new Error(`Could not remove files from ${bucket}.`);
    }
  }
}
