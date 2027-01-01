// Data access from the browser. Every query is protected by Row Level Security in Postgres,
// so these calls can only ever read or write the signed-in user's rows.

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, appToday, DEFAULT_DAY_END } from "../time";
import { nextOccurrence, type RepeatRule } from "../repeat";
import type { DayData } from "../dayModel";
import type {
  DayStateRow,
  DebriefRow,
  FeedbackBlock,
  HabitLogRow,
  HabitRow,
  HealthKind,
  HealthLogRow,
  MoneyEntryRow,
  MoneyKind,
  ObligationRow,
  ProfileRow,
  Star,
  TaskRow,
  WorkLogRow,
} from "../types";

// Row types are not generated, so the client is typed loosely at the boundary and
// every result is cast to a named row type above.
export type Db = SupabaseClient;

export class DataError extends Error {
  constructor(
    message: string,
    readonly kind: "network" | "server",
  ) {
    super(message);
  }
}

export type Result<T> = { data: T | null; error: { message: string } | null };

export function unwrap<T>(result: Result<T>): T {
  if (result.error) {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    throw new DataError(offline ? "You are offline." : result.error.message, offline ? "network" : "server");
  }
  return result.data as T;
}

export async function getUserId(db: Db): Promise<string | null> {
  const { data } = await db.auth.getUser();
  return data.user?.id ?? null;
}

// ---------- Profile ----------

export async function loadProfile(db: Db, userId: string): Promise<ProfileRow | null> {
  const res = await db.from("profiles").select("*").eq("user_id", userId).maybeSingle();
  return unwrap<ProfileRow | null>(res as Result<ProfileRow | null>);
}

export async function updateProfile(db: Db, userId: string, patch: Partial<ProfileRow>): Promise<void> {
  const res = await db.from("profiles").update(patch).eq("user_id", userId);
  unwrap(res as Result<unknown>);
}

export async function createProfile(db: Db, userId: string, patch: Partial<ProfileRow>): Promise<void> {
  const res = await db.from("profiles").insert({ user_id: userId, ...patch });
  unwrap(res as Result<unknown>);
}

// ---------- Day ----------

export function monthStart(dateKey: string): string {
  return `${dateKey.slice(0, 7)}-01`;
}

/** Everything Today, the score and the debrief need for one day. */
export async function loadDayData(db: Db, userId: string, profile: ProfileRow, now: Date = new Date()): Promise<DayData> {
  const today = appToday(now, profile.day_end_time || DEFAULT_DAY_END, profile.timezone);
  const historyFrom = addDays(today, -120);

  const [tasks, habits, habitLogs, workLogs, moneyMonth, healthToday, dayState, debrief, obligations] = await Promise.all([
    db
      .from("tasks")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .or(`planned_date.eq.${today},mission_date.eq.${today},and(planned_date.lt.${today},status.eq.open)`)
      .order("planned_time", { ascending: true, nullsFirst: false }),
    db.from("habits").select("*").eq("user_id", userId).eq("archived", false).order("created_at", { ascending: true }),
    db.from("habit_logs").select("*").eq("user_id", userId).gte("log_date", historyFrom).lte("log_date", today),
    db.from("work_logs").select("*").eq("user_id", userId).eq("log_date", today).is("deleted_at", null),
    db
      .from("money_entries")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("entry_date", monthStart(today))
      .lte("entry_date", today),
    db.from("health_logs").select("*").eq("user_id", userId).eq("log_date", today).is("deleted_at", null),
    db.from("day_states").select("state_date,rest_day").eq("user_id", userId).eq("state_date", today).maybeSingle(),
    db.from("debriefs").select("*").eq("user_id", userId).eq("debrief_date", today).maybeSingle(),
    db.from("obligations").select("*").eq("user_id", userId),
  ]);

  return {
    today,
    profile,
    tasks: unwrap(tasks as Result<TaskRow[]>),
    habits: unwrap(habits as Result<HabitRow[]>),
    habitLogs: unwrap(habitLogs as Result<HabitLogRow[]>),
    workLogs: unwrap(workLogs as Result<WorkLogRow[]>),
    moneyMonth: unwrap(moneyMonth as Result<MoneyEntryRow[]>),
    obligations: unwrap(obligations as Result<ObligationRow[]>),
    healthToday: unwrap(healthToday as Result<HealthLogRow[]>),
    dayState: unwrap(dayState as Result<DayStateRow | null>),
    debrief: unwrap(debrief as Result<DebriefRow | null>),
  };
}

/** Tasks in the Plan screen: inbox (no date), a day, or everything open. */
export async function loadTasks(db: Db, userId: string): Promise<TaskRow[]> {
  const res = await db
    .from("tasks")
    .select("*")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(500);
  return unwrap(res as Result<TaskRow[]>);
}

/** Recent debriefs for Review (scores and constellations). */
export async function loadDebriefs(db: Db, userId: string, sinceDate: string): Promise<DebriefRow[]> {
  const res = await db
    .from("debriefs")
    .select("*")
    .eq("user_id", userId)
    .gte("debrief_date", sinceDate)
    .order("debrief_date", { ascending: false });
  return unwrap(res as Result<DebriefRow[]>);
}

export async function loadDayStates(db: Db, userId: string, sinceDate: string): Promise<DayStateRow[]> {
  const res = await db.from("day_states").select("state_date,rest_day").eq("user_id", userId).gte("state_date", sinceDate);
  return unwrap(res as Result<DayStateRow[]>);
}

export async function loadMoney(db: Db, userId: string, from: string, to: string): Promise<MoneyEntryRow[]> {
  const res = await db
    .from("money_entries")
    .select("*")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .gte("entry_date", from)
    .lte("entry_date", to)
    .order("created_at", { ascending: false });
  return unwrap(res as Result<MoneyEntryRow[]>);
}

export async function loadHealth(db: Db, userId: string, from: string, to: string): Promise<HealthLogRow[]> {
  const res = await db
    .from("health_logs")
    .select("*")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .gte("log_date", from)
    .lte("log_date", to);
  return unwrap(res as Result<HealthLogRow[]>);
}

export async function loadWork(db: Db, userId: string, date: string): Promise<WorkLogRow[]> {
  const res = await db
    .from("work_logs")
    .select("*")
    .eq("user_id", userId)
    .eq("log_date", date)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });
  return unwrap(res as Result<WorkLogRow[]>);
}

// ---------- Tasks ----------

export type NewTask = {
  title: string;
  notes?: string;
  life_area?: string | null;
  priority?: number;
  planned_date?: string | null;
  planned_time?: string | null;
  estimated_minutes?: number | null;
  mission_date?: string | null;
  repeat?: RepeatRule;
};

function repeatColumns(rule: RepeatRule | undefined) {
  const r = rule ?? { kind: "none" as const };
  return {
    repeat_kind: r.kind,
    repeat_days: r.kind === "weekly" ? r.days : [],
    repeat_interval: r.kind === "every_days" ? r.interval : null,
    repeat_day: r.kind === "monthly" ? r.day : null,
  };
}

export function repeatFromRow(row: Pick<TaskRow, "repeat_kind" | "repeat_days" | "repeat_interval" | "repeat_day">): RepeatRule {
  switch (row.repeat_kind) {
    case "daily":
      return { kind: "daily" };
    case "weekly":
      return { kind: "weekly", days: row.repeat_days };
    case "monthly":
      return { kind: "monthly", day: row.repeat_day ?? 1 };
    case "every_days":
      return { kind: "every_days", interval: row.repeat_interval ?? 2 };
    default:
      return { kind: "none" };
  }
}

export function newId(): string {
  return crypto.randomUUID();
}

export async function createTask(db: Db, userId: string, task: NewTask, id: string = newId()): Promise<TaskRow> {
  const res = await db
    .from("tasks")
    .insert({
      id,
      user_id: userId,
      title: task.title,
      notes: task.notes ?? "",
      life_area: task.life_area ?? null,
      priority: task.priority ?? 2,
      planned_date: task.planned_date ?? null,
      planned_time: task.planned_time ?? null,
      estimated_minutes: task.estimated_minutes ?? null,
      mission_date: task.mission_date ?? null,
      ...repeatColumns(task.repeat),
    })
    .select("*")
    .single();
  return unwrap(res as Result<TaskRow>);
}

export async function updateTask(db: Db, id: string, patch: Partial<TaskRow>): Promise<void> {
  const res = await db.from("tasks").update(patch).eq("id", id);
  unwrap(res as Result<unknown>);
}

/**
 * Marks a task done. For a repeating task, the next occurrence is created so the
 * repeat continues. Returns the id of the new task, or null when the task does not repeat.
 */
export async function completeTask(db: Db, userId: string, task: TaskRow, today: string): Promise<string | null> {
  await updateTask(db, task.id, { status: "done", completed_at: new Date().toISOString() });
  const rule = repeatFromRow(task);
  const anchor = task.planned_date ?? today;
  const next = nextOccurrence(rule, anchor, today);
  if (!next) return null;
  const created = await createTask(db, userId, {
    title: task.title,
    notes: task.notes,
    life_area: task.life_area,
    priority: task.priority,
    planned_date: next,
    planned_time: task.planned_time,
    estimated_minutes: task.estimated_minutes,
    repeat: rule,
  });
  return created.id;
}

export async function reopenTask(db: Db, id: string): Promise<void> {
  await updateTask(db, id, { status: "open", completed_at: null });
}

export async function softDeleteTask(db: Db, id: string): Promise<void> {
  await updateTask(db, id, { deleted_at: new Date().toISOString() });
}

export async function restoreTask(db: Db, id: string): Promise<void> {
  await updateTask(db, id, { deleted_at: null });
}

/** Moves a task to tomorrow. It stops being a mission and its move count goes up. */
export async function moveToTomorrow(db: Db, task: TaskRow, today: string): Promise<number> {
  const newCount = task.move_count + 1;
  await updateTask(db, task.id, {
    planned_date: addDays(today, 1),
    mission_date: null,
    move_count: newCount,
  });
  return newCount;
}

// ---------- Habits ----------

/** "Several times a week" starts at a target of 3 times a week; the user can change it later. */
export async function createHabit(db: Db, userId: string, name: string, frequency: HabitRow["frequency"] = "daily"): Promise<void> {
  const res = await db
    .from("habits")
    .insert({ user_id: userId, name, frequency, times_per_week: frequency === "times_per_week" ? 3 : null });
  unwrap(res as Result<unknown>);
}

export async function setHabitDone(db: Db, userId: string, habitId: string, date: string, done: boolean): Promise<void> {
  const res = await db
    .from("habit_logs")
    .upsert({ user_id: userId, habit_id: habitId, log_date: date, done }, { onConflict: "habit_id,log_date" });
  unwrap(res as Result<unknown>);
}

export async function archiveHabit(db: Db, id: string): Promise<void> {
  const res = await db.from("habits").update({ archived: true }).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Money ----------

export type NewMoney = {
  kind: MoneyKind;
  entry_date: string;
  amount_paise: number;
  category?: string;
  payment_mode?: string | null;
  note?: string;
  /** The account the money went in or out of. Null until chosen. */
  account_id?: string | null;
  /** Set when this expense pays a bill, EMI or subscription. */
  obligation_id?: string | null;
  receipt_path?: string | null;
};

export async function addMoney(db: Db, userId: string, entry: NewMoney, id: string = newId()): Promise<void> {
  const res = await db.from("money_entries").insert({ id, user_id: userId, ...entry, category: entry.category ?? "Other", note: entry.note ?? "" });
  unwrap(res as Result<unknown>);
}

export async function updateMoney(db: Db, id: string, patch: Partial<NewMoney>): Promise<void> {
  const res = await db.from("money_entries").update(patch).eq("id", id);
  unwrap(res as Result<unknown>);
}

export async function softDeleteMoney(db: Db, id: string): Promise<void> {
  const res = await db.from("money_entries").update({ deleted_at: new Date().toISOString() }).eq("id", id);
  unwrap(res as Result<unknown>);
}

export async function restoreMoney(db: Db, id: string): Promise<void> {
  const res = await db.from("money_entries").update({ deleted_at: null }).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Health ----------

/** Sleep, mood and energy: one value per day. A new value replaces the old one. */
export async function setDailyHealth(db: Db, userId: string, date: string, kind: "sleep" | "mood" | "energy", value: number): Promise<void> {
  const existing = await db
    .from("health_logs")
    .select("id")
    .eq("user_id", userId)
    .eq("log_date", date)
    .eq("kind", kind)
    .is("deleted_at", null)
    .maybeSingle();
  const found = unwrap(existing as Result<{ id: string } | null>);
  if (found) {
    unwrap((await db.from("health_logs").update({ value }).eq("id", found.id)) as Result<unknown>);
  } else {
    unwrap((await db.from("health_logs").insert({ id: newId(), user_id: userId, log_date: date, kind, value })) as Result<unknown>);
  }
}

export async function addHealthEntry(
  db: Db,
  userId: string,
  entry: { log_date: string; kind: HealthKind; value: number | null; title?: string },
  id: string = newId(),
): Promise<void> {
  const res = await db.from("health_logs").insert({ id, user_id: userId, title: entry.title ?? "", ...entry });
  unwrap(res as Result<unknown>);
}

export async function softDeleteHealth(db: Db, id: string): Promise<void> {
  const res = await db.from("health_logs").update({ deleted_at: new Date().toISOString() }).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Work ----------

export async function addWorkLog(
  db: Db,
  userId: string,
  entry: { log_date: string; what: string; project?: string; minutes: number | null; result?: string; source?: "manual" | "focus" },
  id: string = newId(),
): Promise<void> {
  const res = await db
    .from("work_logs")
    .insert({ id, user_id: userId, project: "", result: "", source: "manual", ...entry });
  unwrap(res as Result<unknown>);
}

export async function softDeleteWork(db: Db, id: string): Promise<void> {
  const res = await db.from("work_logs").update({ deleted_at: new Date().toISOString() }).eq("id", id);
  unwrap(res as Result<unknown>);
}

export async function restoreWork(db: Db, id: string): Promise<void> {
  const res = await db.from("work_logs").update({ deleted_at: null }).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Day state and debrief ----------

export async function setRestDay(db: Db, userId: string, date: string, restDay: boolean): Promise<void> {
  const res = await db
    .from("day_states")
    .upsert({ user_id: userId, state_date: date, rest_day: restDay }, { onConflict: "user_id,state_date" });
  unwrap(res as Result<unknown>);
}

export async function saveDebrief(
  db: Db,
  userId: string,
  debrief: {
    debrief_date: string;
    mood: number;
    energy: number;
    note: string;
    score: number | null;
    score_breakdown: DebriefRow["score_breakdown"];
    feedback: FeedbackBlock;
    constellation: Star[];
  },
): Promise<void> {
  const res = await db
    .from("debriefs")
    .upsert({ user_id: userId, ...debrief, completed_at: new Date().toISOString() }, { onConflict: "user_id,debrief_date" });
  unwrap(res as Result<unknown>);
}
