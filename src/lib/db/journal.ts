// Data access for the Journal. One entry per day. Photos are uploaded when the entry is saved.

import { JOURNAL_PHOTO } from "../files";
import type { JournalEntryRow } from "../types";
import { unwrap, type Db, type Result } from "./data";
import { removeFile, signedFileUrl, uploadFile } from "./files";
import { fetchAll } from "./paging";

/** Every journal entry that is not deleted, newest first. */
export async function loadJournal(db: Db, userId: string): Promise<JournalEntryRow[]> {
  return fetchAll<JournalEntryRow>((lo, hi) =>
    db
      .from("journal_entries")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("entry_date", { ascending: false })
      .order("id", { ascending: true })
      .range(lo, hi),
  );
}

export type EntryInput = {
  entry_date: string;
  prompt: string;
  body: string;
  gratitude: string[];
  photo_paths: string[];
};

/** Writes the entry for a day. A day has one entry, so saving again replaces it. */
export async function saveEntry(db: Db, userId: string, input: EntryInput): Promise<void> {
  const row = { user_id: userId, ...input, deleted_at: null };
  unwrap((await db.from("journal_entries").upsert(row, { onConflict: "user_id,entry_date" })) as Result<unknown>);
}

/**
 * Saves an entry with its photos. New photos are uploaded first. If the save fails, the new uploads are removed,
 * so nothing is left behind. Photos the user took out are removed once the save has worked.
 */
export async function saveJournalEntry(
  db: Db,
  userId: string,
  input: Omit<EntryInput, "photo_paths">,
  keptPaths: readonly string[],
  newFiles: readonly File[],
  removedPaths: readonly string[],
): Promise<string[]> {
  const uploaded: string[] = [];
  try {
    for (const file of newFiles) uploaded.push(await uploadFile(db, userId, JOURNAL_PHOTO, file));
    await saveEntry(db, userId, { ...input, photo_paths: [...keptPaths, ...uploaded] });
  } catch (error) {
    for (const path of uploaded) await removeFile(db, JOURNAL_PHOTO, path).catch(() => undefined);
    throw error;
  }
  for (const path of removedPaths) await removeFile(db, JOURNAL_PHOTO, path).catch(() => undefined);
  return [...keptPaths, ...uploaded];
}

export async function setEntryDeleted(db: Db, id: string, deleted: boolean): Promise<void> {
  unwrap((await db.from("journal_entries").update({ deleted_at: deleted ? new Date().toISOString() : null }).eq("id", id)) as Result<unknown>);
}

/** A short-lived link to a journal photo. */
export async function journalPhotoUrl(db: Db, path: string): Promise<string> {
  return signedFileUrl(db, JOURNAL_PHOTO, path);
}
