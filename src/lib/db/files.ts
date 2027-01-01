// Uploads and links for private files (journal photos, meal photos and documents).
// A file is uploaded only when the record that uses it is saved, so a cancelled form leaves nothing behind.

import { fileProblem, storageName, type FileRule } from "../files";
import { DataError, newId, type Db } from "./data";

/** Uploads a file into the user's own folder of a private bucket and returns its path. */
export async function uploadFile(db: Db, userId: string, rule: FileRule, file: File): Promise<string> {
  const problem = fileProblem(file, rule);
  if (problem) throw new DataError(problem, "server");
  const path = storageName(userId, file.type, newId());
  const { error } = await db.storage.from(rule.bucket).upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new DataError(`The ${rule.label} could not be uploaded. ${error.message}`, "server");
  return path;
}

/** A short-lived link to a private file. It works for five minutes. */
export async function signedFileUrl(db: Db, rule: FileRule, path: string): Promise<string> {
  const { data, error } = await db.storage.from(rule.bucket).createSignedUrl(path, 300);
  if (error || !data) throw new DataError(error?.message ?? `The ${rule.label} could not be opened.`, "server");
  return data.signedUrl;
}

/** Deletes a file. Used only after the record that pointed to it has been saved without it. */
export async function removeFile(db: Db, rule: FileRule, path: string): Promise<void> {
  const { error } = await db.storage.from(rule.bucket).remove([path]);
  if (error) throw new DataError(error.message, "server");
}
