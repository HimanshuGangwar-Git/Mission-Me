// Health logic that does not touch the screen or the database: parsing what the user types,
// plain-language trends, medicine doses for a day, and appointments. Nothing here diagnoses
// or gives medical advice. Every number comes from rows the user saved.

import { localParts, minutesToTime, diffDays } from "../time";
import type { HealthAppointmentRow, HealthDoseLogRow, HealthKind, HealthLogRow, HealthMedicineRow } from "../types";

export const STEPS_MAX = 200_000;
export const WEIGHT_MIN_GRAMS = 1_000;
export const WEIGHT_MAX_GRAMS = 300_000;
export const MEAL_MAX_CHARS = 120;
export const MIN_DAYS_FOR_TREND = 3;

export type ParseResult = { ok: true; value: number } | { ok: false; error: string };

const indian = new Intl.NumberFormat("en-IN");

/** "6,240" with Indian grouping, for counts and millilitres. */
export function formatCount(n: number): string {
  return indian.format(Math.round(n));
}

/** "7 h 20 min", "45 min" or "8 h". Input is minutes. */
export function formatMinutes(total: number): string {
  const minutes = Math.round(total);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}

/** Grams to kilograms with one decimal, for example 72500 to "72.5 kg". */
export function formatKg(grams: number): string {
  return `${(grams / 1000).toFixed(1)} kg`;
}

/** Sleep typed in hours (decimal allowed) becomes minutes. */
export function parseSleepHours(text: string): ParseResult {
  const cleaned = text.trim().replace(",", ".");
  const hours = Number(cleaned);
  if (cleaned === "" || !Number.isFinite(hours) || hours < 0 || hours > 24) {
    return { ok: false, error: "Sleep is in hours, between 0 and 24. For example 7.5." };
  }
  return { ok: true, value: Math.round(hours * 60) };
}

/** Steps for the day. Spaces and commas are ignored, so "8,000" and "8000" both work. */
export function parseSteps(text: string): ParseResult {
  const cleaned = text.replace(/[\s,]/g, "");
  if (!/^\d{1,6}$/.test(cleaned) || Number(cleaned) > STEPS_MAX) {
    return { ok: false, error: `Steps are a whole number, up to ${formatCount(STEPS_MAX)}.` };
  }
  return { ok: true, value: Number(cleaned) };
}

/** Weight in kilograms with at most one decimal. Stored as whole grams. */
export function parseWeightKg(text: string): ParseResult {
  const cleaned = text.trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d)?$/.test(cleaned)) {
    return { ok: false, error: "Weight is in kilograms with at most one decimal, for example 72.5." };
  }
  const grams = Math.round(Number(cleaned) * 1000);
  if (grams < WEIGHT_MIN_GRAMS || grams > WEIGHT_MAX_GRAMS) {
    return { ok: false, error: "Weight must be between 1 kg and 300 kg." };
  }
  return { ok: true, value: grams };
}

/** Workout minutes are optional. An empty box means the workout is logged without a duration. */
export function parseOptionalMinutes(text: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const cleaned = text.trim();
  if (cleaned === "") return { ok: true, value: null };
  if (!/^\d{1,4}$/.test(cleaned) || Number(cleaned) > 1440) {
    return { ok: false, error: "Minutes are a whole number between 0 and 1440." };
  }
  return { ok: true, value: Number(cleaned) };
}

/** A short meal description. Photos are added separately. */
export function parseMealText(text: string): { ok: true; value: string } | { ok: false; error: string } {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (cleaned === "") return { ok: false, error: "Describe the meal in a few words, for example 'dal, rice, salad'." };
  if (cleaned.length > MEAL_MAX_CHARS) return { ok: false, error: `Keep the meal description under ${MEAL_MAX_CHARS} characters.` };
  return { ok: true, value: cleaned };
}

/**
 * One number per logged day. "sum" adds up every entry for the day (water, workout minutes).
 * "last" keeps the newest entry (sleep, steps, weight, mood, energy).
 */
export function perDay(rows: readonly HealthLogRow[], kind: HealthKind, mode: "sum" | "last"): Map<string, number> {
  const out = new Map<string, number>();
  const matching = rows
    .filter((r) => r.kind === kind && r.value !== null && r.deleted_at === null)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const r of matching) {
    const value = r.value as number;
    out.set(r.log_date, mode === "sum" ? (out.get(r.log_date) ?? 0) + value : value);
  }
  return out;
}

function average(values: Map<string, number>): number | null {
  if (values.size === 0) return null;
  return [...values.values()].reduce((a, b) => a + b, 0) / values.size;
}

export type TrendLine = { key: string; label: string; text: string; hasData: boolean };

export type TrendInput = {
  /** Saved rows for the period being described. */
  rows: readonly HealthLogRow[];
  /** Saved rows for the period just before it, the same length. Used for "more than before". */
  previousRows?: readonly HealthLogRow[];
  /** How the period reads in a sentence, for example "the last 7 days" or "January 2027". */
  period: string;
  targets: { sleepMinutes: number; waterMl: number };
};

function compareWord(current: number, previous: number, tolerance: number): string {
  const diff = current - previous;
  if (Math.abs(diff) <= tolerance) return "about the same as";
  return diff > 0 ? "more than" : "less than";
}

/** Plain-language lines for each health measure, over the period given. */
export function healthTrends(input: TrendInput): TrendLine[] {
  const { rows, previousRows = [], period, targets } = input;
  const lines: TrendLine[] = [];

  // Sleep: minutes per night. Compared with the week before when both have enough days.
  const sleep = perDay(rows, "sleep", "last");
  const sleepPrev = perDay(previousRows, "sleep", "last");
  const sleepAvg = average(sleep);
  if (sleep.size < MIN_DAYS_FOR_TREND) {
    lines.push({ key: "sleep", label: "Sleep", hasData: false, text: sleep.size === 0 ? `No sleep logged in ${period}.` : `Not enough data yet: ${sleep.size} night logged. Log ${MIN_DAYS_FOR_TREND} or more to see an average.` });
  } else {
    let text = `Averaged ${formatMinutes(sleepAvg!)} over ${sleep.size} nights.`;
    if (sleepPrev.size >= MIN_DAYS_FOR_TREND) {
      const prevAvg = average(sleepPrev)!;
      text += ` That is ${compareWord(sleepAvg!, prevAvg, 10)} the period before.`;
    }
    if (targets.sleepMinutes > 0) {
      const gap = Math.round(targets.sleepMinutes - sleepAvg!);
      text += gap > 0 ? ` Your target is ${formatMinutes(targets.sleepMinutes)}, so you are ${formatMinutes(gap)} short on average.` : ` You are meeting your ${formatMinutes(targets.sleepMinutes)} target on average.`;
    }
    lines.push({ key: "sleep", label: "Sleep", hasData: true, text });
  }

  // Water: total per day, from every entry.
  const water = perDay(rows, "water", "sum");
  const waterPrev = perDay(previousRows, "water", "sum");
  const waterAvg = average(water);
  if (water.size < MIN_DAYS_FOR_TREND) {
    lines.push({ key: "water", label: "Water", hasData: false, text: water.size === 0 ? `No water logged in ${period}.` : `Not enough data yet: ${water.size} day logged. Log ${MIN_DAYS_FOR_TREND} or more to see an average.` });
  } else {
    let text = `Averaged ${formatCount(waterAvg!)} ml a day over ${water.size} days.`;
    if (waterPrev.size >= MIN_DAYS_FOR_TREND) {
      text += ` That is ${compareWord(waterAvg!, average(waterPrev)!, waterAvg! * 0.05)} the period before.`;
    }
    if (targets.waterMl > 0) {
      text += waterAvg! >= targets.waterMl ? ` You are meeting your ${formatCount(targets.waterMl)} ml target on average.` : ` Your target is ${formatCount(targets.waterMl)} ml.`;
    }
    lines.push({ key: "water", label: "Water", hasData: true, text });
  }

  // Steps: the daily count, with no target because the user has not set one.
  const steps = perDay(rows, "steps", "last");
  const stepsPrev = perDay(previousRows, "steps", "last");
  const stepsAvg = average(steps);
  if (steps.size < MIN_DAYS_FOR_TREND) {
    lines.push({ key: "steps", label: "Steps", hasData: false, text: steps.size === 0 ? `No steps logged in ${period}.` : `Not enough data yet: ${steps.size} day logged. Log ${MIN_DAYS_FOR_TREND} or more to see an average.` });
  } else {
    let text = `Averaged ${formatCount(stepsAvg!)} steps a day over ${steps.size} days.`;
    if (stepsPrev.size >= MIN_DAYS_FOR_TREND) {
      text += ` That is ${compareWord(stepsAvg!, average(stepsPrev)!, stepsAvg! * 0.05)} the period before.`;
    }
    lines.push({ key: "steps", label: "Steps", hasData: true, text });
  }

  // Weight: first and last reading in the period.
  const weights = [...rows]
    .filter((r) => r.kind === "weight" && r.value !== null && r.deleted_at === null)
    .sort((a, b) => a.log_date.localeCompare(b.log_date) || a.created_at.localeCompare(b.created_at));
  if (weights.length < 2) {
    lines.push({ key: "weight", label: "Weight", hasData: false, text: weights.length === 0 ? `No weight logged in ${period}.` : "One weight logged so far. Log another to see a change." });
  } else {
    const first = weights[0]!.value as number;
    const last = weights[weights.length - 1]!.value as number;
    // The change is worked out from the same tenths of a kilogram the screen shows, so the words never disagree with the numbers.
    const tenths = (grams: number) => Math.round(Number(formatKg(grams).replace(" kg", "")) * 10);
    const shift = tenths(last) - tenths(first);
    const sentence =
      shift === 0
        ? `Weight is about the same over ${period}: ${formatKg(first)} at the start, ${formatKg(last)} at the end.`
        : `Weight is ${shift < 0 ? "down" : "up"} ${(Math.abs(shift) / 10).toFixed(1)} kg over ${period}: from ${formatKg(first)} to ${formatKg(last)}.`;
    lines.push({ key: "weight", label: "Weight", hasData: true, text: `${sentence} Weight moves day to day, so look at the trend, not one reading.` });
  }

  // Workouts: counted even without a duration, but only timed workouts add minutes.
  const workouts = rows.filter((r) => r.kind === "workout" && r.deleted_at === null);
  if (workouts.length === 0) {
    lines.push({ key: "workouts", label: "Workouts", hasData: false, text: `No workouts logged in ${period}.` });
  } else {
    const timed = workouts.filter((w) => w.value !== null);
    const minutes = timed.reduce((s, w) => s + (w.value ?? 0), 0);
    const untimed = workouts.length - timed.length;
    let text = `${workouts.length} workout${workouts.length === 1 ? "" : "s"}, ${formatCount(minutes)} minutes in total.`;
    if (untimed > 0) text += ` ${untimed} had no duration, so those minutes are not counted.`;
    lines.push({ key: "workouts", label: "Workouts", hasData: true, text });
  }

  // Mood and energy: averages on the 1 to 5 scale.
  for (const kind of ["mood", "energy"] as const) {
    const values = perDay(rows, kind, "last");
    const label = kind === "mood" ? "Mood" : "Energy";
    if (values.size < MIN_DAYS_FOR_TREND) {
      lines.push({ key: kind, label, hasData: false, text: values.size === 0 ? `No ${kind} logged in ${period}.` : `Not enough data yet: ${values.size} day logged. Log ${MIN_DAYS_FOR_TREND} or more to see an average.` });
    } else {
      lines.push({ key: kind, label, hasData: true, text: `Averaged ${average(values)!.toFixed(1)} out of 5 over ${values.size} days.` });
    }
  }

  // Meals: a count only. Food is not scored.
  const meals = rows.filter((r) => r.kind === "meal" && r.deleted_at === null).length;
  lines.push({ key: "meals", label: "Meals", hasData: meals > 0, text: meals === 0 ? `No meals logged in ${period}.` : `${meals} meal${meals === 1 ? "" : "s"} logged. Meals are not scored.` });

  return lines;
}

// ---------- Medicines ----------

/** Dose times typed as "08:00, 20:30". Up to eight, each a real time of day, with no repeats. Sorted. */
export function parseDoseTimes(text: string): { ok: true; value: string[] } | { ok: false; error: string } {
  const parts = text
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 8) return { ok: false, error: "Use at most 8 dose times." };
  const value: string[] = [];
  for (const part of parts) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(part);
    if (!match) return { ok: false, error: `"${part}" is not a time. Write times like 08:00 or 20:30.` };
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return { ok: false, error: `"${part}" is not a real time of day.` };
    const hhmm = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
    if (!value.includes(hhmm)) value.push(hhmm);
  }
  return { ok: true, value: value.sort() };
}

export type DoseSlot = { medicineId: string; name: string; dose: string; slot: string; taken: boolean };

/** Every dose slot due on a day, with whether it has been ticked. Archived medicines are left out. */
export function dosesForDay(medicines: readonly HealthMedicineRow[], logs: readonly HealthDoseLogRow[], date: string): DoseSlot[] {
  const taken = new Set(logs.filter((l) => l.log_date === date && l.taken).map((l) => `${l.medicine_id}|${l.slot.slice(0, 5)}`));
  const slots: DoseSlot[] = [];
  for (const medicine of medicines) {
    if (medicine.archived) continue;
    for (const time of medicine.times) {
      const slot = time.slice(0, 5);
      slots.push({ medicineId: medicine.id, name: medicine.name, dose: medicine.dose, slot, taken: taken.has(`${medicine.id}|${slot}`) });
    }
  }
  return slots.sort((a, b) => a.slot.localeCompare(b.slot) || a.name.localeCompare(b.name));
}

// ---------- Appointments ----------

/** The Asia/Kolkata date and time of an appointment. */
export function appointmentLocal(startsAt: string, timezone: string): { date: string; time: string } {
  const { date, minutes } = localParts(new Date(startsAt), timezone);
  return { date, time: minutesToTime(minutes) };
}

/** Appointments from today on that are not done yet, soonest first. */
export function upcomingAppointments(rows: readonly HealthAppointmentRow[], today: string, timezone: string, limit = 5): HealthAppointmentRow[] {
  return rows
    .filter((a) => a.deleted_at === null && !a.done && appointmentLocal(a.starts_at, timezone).date >= today)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .slice(0, limit);
}

/** Days from today until an appointment, in the app's timezone. */
export function daysUntilAppointment(startsAt: string, today: string, timezone: string): number {
  return diffDays(today, appointmentLocal(startsAt, timezone).date);
}
