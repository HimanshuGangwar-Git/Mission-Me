// Data access for People: birthdays, catch-ups and gift ideas.

import type { PersonRow } from "../types";
import { newId, unwrap, type Db, type Result } from "./data";

export async function loadPeople(db: Db, userId: string): Promise<PersonRow[]> {
  const res = await db.from("people").select("*").eq("user_id", userId).is("deleted_at", null).order("name", { ascending: true }).limit(1000);
  return unwrap(res as Result<PersonRow[]>);
}

/** One person, or null when they do not exist or are deleted. */
export async function loadPerson(db: Db, userId: string, id: string): Promise<PersonRow | null> {
  const res = await db.from("people").select("*").eq("user_id", userId).eq("id", id).is("deleted_at", null).maybeSingle();
  return unwrap(res as Result<PersonRow | null>);
}

export type PersonInput = {
  id?: string;
  name: string;
  relationship: string;
  birth_month: number | null;
  birth_day: number | null;
  birth_year: number | null;
  catch_up_days: number | null;
  notes: string;
  gift_ideas: string[];
};

export async function savePerson(db: Db, userId: string, input: PersonInput): Promise<string> {
  const id = input.id ?? newId();
  unwrap((await db.from("people").upsert({ ...input, id, user_id: userId, deleted_at: null })) as Result<unknown>);
  return id;
}

export async function updatePerson(db: Db, id: string, patch: Partial<Omit<PersonRow, "id">>): Promise<void> {
  unwrap((await db.from("people").update(patch).eq("id", id)) as Result<unknown>);
}

/** Records a catch-up. Only the latest one is kept. */
export async function logCatchUp(db: Db, id: string, date: string): Promise<void> {
  await updatePerson(db, id, { last_contact_on: date });
}

export async function setPersonArchived(db: Db, id: string, archived: boolean): Promise<void> {
  await updatePerson(db, id, { archived });
}

export async function setPersonDeleted(db: Db, id: string, deleted: boolean): Promise<void> {
  await updatePerson(db, id, { deleted_at: deleted ? new Date().toISOString() : null });
}
