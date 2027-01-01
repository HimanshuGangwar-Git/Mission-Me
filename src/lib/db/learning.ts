// Data access for Learning: items (books, courses, skills) and the notes written on them.

import type { LearningItemRow, LearningNoteRow } from "../types";
import { newId, unwrap, type Db, type Result } from "./data";

export async function loadLearning(db: Db, userId: string): Promise<LearningItemRow[]> {
  const res = await db.from("learning_items").select("*").eq("user_id", userId).is("deleted_at", null).order("created_at", { ascending: false }).limit(1000);
  return unwrap(res as Result<LearningItemRow[]>);
}

/** One item, or null when it does not exist or is deleted. */
export async function loadLearningItem(db: Db, userId: string, id: string): Promise<LearningItemRow | null> {
  const res = await db.from("learning_items").select("*").eq("user_id", userId).eq("id", id).is("deleted_at", null).maybeSingle();
  return unwrap(res as Result<LearningItemRow | null>);
}

export type LearningInput = {
  id?: string;
  title: string;
  kind: LearningItemRow["kind"];
  provider: string;
  status: LearningItemRow["status"];
  progress_current: number;
  progress_total: number | null;
  unit: string;
  target_date: string | null;
  started_on: string | null;
  finished_on: string | null;
};

export async function saveLearningItem(db: Db, userId: string, input: LearningInput): Promise<string> {
  const id = input.id ?? newId();
  unwrap((await db.from("learning_items").upsert({ ...input, id, user_id: userId, deleted_at: null })) as Result<unknown>);
  return id;
}

export async function updateLearningItem(db: Db, id: string, patch: Partial<Omit<LearningItemRow, "id">>): Promise<void> {
  unwrap((await db.from("learning_items").update(patch).eq("id", id)) as Result<unknown>);
}

export async function setLearningDeleted(db: Db, id: string, deleted: boolean): Promise<void> {
  await updateLearningItem(db, id, { deleted_at: deleted ? new Date().toISOString() : null });
}

export async function setLearningArchived(db: Db, id: string, archived: boolean): Promise<void> {
  await updateLearningItem(db, id, { archived });
}

export async function loadLearningNotes(db: Db, userId: string, itemId: string): Promise<LearningNoteRow[]> {
  const res = await db
    .from("learning_notes")
    .select("*")
    .eq("user_id", userId)
    .eq("item_id", itemId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(500);
  return unwrap(res as Result<LearningNoteRow[]>);
}

export async function addLearningNote(db: Db, userId: string, itemId: string, body: string): Promise<void> {
  unwrap((await db.from("learning_notes").insert({ id: newId(), user_id: userId, item_id: itemId, body })) as Result<unknown>);
}

export async function setLearningNoteDeleted(db: Db, id: string, deleted: boolean): Promise<void> {
  unwrap((await db.from("learning_notes").update({ deleted_at: deleted ? new Date().toISOString() : null }).eq("id", id)) as Result<unknown>);
}
