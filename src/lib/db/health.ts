// Data access for the complete Health module. Row Level Security limits every call to the signed-in user's rows.

import { MEAL_PHOTO } from "../files";
import type { HealthAppointmentRow, HealthDoseLogRow, HealthLogRow, HealthMedicineRow } from "../types";
import { newId, unwrap, type Db, type Result } from "./data";
import { removeFile, uploadFile } from "./files";
import { fetchAll } from "./paging";

/** Every health entry in a date range, all kinds, deleted entries left out. */
export async function loadHealthRange(db: Db, userId: string, from: string, to: string): Promise<HealthLogRow[]> {
  return fetchAll<HealthLogRow>((lo, hi) =>
    db
      .from("health_logs")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("log_date", from)
      .lte("log_date", to)
      .order("log_date", { ascending: true })
      .order("id", { ascending: true })
      .range(lo, hi),
  );
}

export type DailyKind = "sleep" | "steps" | "weight" | "mood" | "energy";

/** One value per day for steps, weight, sleep, mood and energy. A new value replaces the old one. */
export async function saveDailyValue(db: Db, userId: string, date: string, kind: DailyKind, value: number): Promise<void> {
  const existing = unwrap(
    (await db
      .from("health_logs")
      .select("id")
      .eq("user_id", userId)
      .eq("log_date", date)
      .eq("kind", kind)
      .is("deleted_at", null)
      .maybeSingle()) as Result<{ id: string } | null>,
  );
  if (existing) {
    unwrap((await db.from("health_logs").update({ value }).eq("id", existing.id)) as Result<unknown>);
  } else {
    unwrap((await db.from("health_logs").insert({ id: newId(), user_id: userId, log_date: date, kind, value, title: "" })) as Result<unknown>);
  }
}

/** A meal: a short description, and optionally a photo. The photo is uploaded only after the row is accepted. */
export async function addMeal(db: Db, userId: string, date: string, description: string, photo: File | null): Promise<void> {
  const photoPath = photo ? await uploadFile(db, userId, MEAL_PHOTO, photo) : null;
  try {
    unwrap(
      (await db.from("health_logs").insert({
        id: newId(),
        user_id: userId,
        log_date: date,
        kind: "meal",
        value: null,
        title: description,
        photo_path: photoPath,
      })) as Result<unknown>,
    );
  } catch (error) {
    if (photoPath) await removeFile(db, MEAL_PHOTO, photoPath).catch(() => undefined);
    throw error;
  }
}

// ---------- Medicines and the doses taken ----------

export async function loadMedicines(db: Db, userId: string): Promise<HealthMedicineRow[]> {
  const res = await db.from("health_medicines").select("*").eq("user_id", userId).order("name", { ascending: true }).limit(500);
  return unwrap(res as Result<HealthMedicineRow[]>);
}

export async function loadDoseLogs(db: Db, userId: string, from: string, to: string): Promise<HealthDoseLogRow[]> {
  return fetchAll<HealthDoseLogRow>((lo, hi) =>
    db
      .from("health_dose_logs")
      .select("*")
      .eq("user_id", userId)
      .gte("log_date", from)
      .lte("log_date", to)
      .order("log_date", { ascending: true })
      .order("id", { ascending: true })
      .range(lo, hi),
  );
}

export type MedicineInput = { id?: string; name: string; dose: string; times: string[]; notes: string };

/** Times are "HH:MM" strings, one per dose slot. */
export async function saveMedicine(db: Db, userId: string, input: MedicineInput): Promise<void> {
  const row = {
    id: input.id ?? newId(),
    user_id: userId,
    name: input.name,
    dose: input.dose,
    times: input.times,
    notes: input.notes,
  };
  unwrap((await db.from("health_medicines").upsert(row)) as Result<unknown>);
}

/** Archived medicines stop showing as due, but their history is kept. */
export async function setMedicineArchived(db: Db, id: string, archived: boolean): Promise<void> {
  unwrap((await db.from("health_medicines").update({ archived }).eq("id", id)) as Result<unknown>);
}

export async function setDoseTaken(db: Db, userId: string, medicineId: string, date: string, slot: string, taken: boolean): Promise<void> {
  unwrap(
    (await db
      .from("health_dose_logs")
      .upsert({ user_id: userId, medicine_id: medicineId, log_date: date, slot, taken }, { onConflict: "medicine_id,log_date,slot" })) as Result<unknown>,
  );
}

// ---------- Appointments ----------

export async function loadAppointments(db: Db, userId: string): Promise<HealthAppointmentRow[]> {
  const res = await db
    .from("health_appointments")
    .select("*")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("starts_at", { ascending: true })
    .limit(1000);
  return unwrap(res as Result<HealthAppointmentRow[]>);
}

export type AppointmentInput = { id?: string; title: string; starts_at: string; place: string; notes: string; done: boolean };

export async function saveAppointment(db: Db, userId: string, input: AppointmentInput): Promise<void> {
  const row = {
    id: input.id ?? newId(),
    user_id: userId,
    title: input.title,
    starts_at: input.starts_at,
    place: input.place,
    notes: input.notes,
    done: input.done,
    deleted_at: null,
  };
  unwrap((await db.from("health_appointments").upsert(row)) as Result<unknown>);
}

export async function setAppointmentDeleted(db: Db, id: string, deleted: boolean): Promise<void> {
  unwrap((await db.from("health_appointments").update({ deleted_at: deleted ? new Date().toISOString() : null }).eq("id", id)) as Result<unknown>);
}
