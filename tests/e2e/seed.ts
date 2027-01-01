// One row in every user table, owned by one user, for the two-user and account deletion tests.
// Rows are added in order: a row that points at another (a dose for a medicine, a note for an item) comes after it.
// Nothing here is real data: every name starts with a test tag, and every date sits far from any real date.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { e2e } from "./env";

export type Ids = Record<string, string>;
export type Step = {
  table: string;
  /** Names this row's id, so later rows can point at it. */
  key?: string;
  /** For tables with one row per user (or per user and month): the column(s) that make the row unique. */
  singleton?: string;
  row: (ids: Ids, date: string, tag: string) => Record<string, unknown>;
};

/**
 * Tables that only the server writes. Migrations 0003 and 0008 let the signed-in owner read them and nothing else,
 * so the test adds and removes these rows with the service role, the same way the app does.
 */
export const SERVER_WRITTEN = new Set(["ai_usage", "reminder_log", "reminder_sends"]);

/** A client with the service role. Used only by Node test code; it never reaches the browser. */
export function adminClient(): SupabaseClient {
  return createClient(e2e.url, e2e.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** A date far from any real one, and different on each day, so rows with one-per-day limits do not collide. */
export function probeDate(): string {
  const days = Math.floor(Date.now() / 86_400_000);
  return new Date(Date.UTC(1000, 0, 1) + days * 86_400_000).toISOString().slice(0, 10);
}

export const PLAN: Step[] = [
  { table: "profiles", singleton: "user_id", row: () => ({}) },
  { table: "content_settings", singleton: "user_id", row: () => ({}) },
  // One fixed month, far from any real one, so repeated runs update this one row instead of adding a row each day.
  { table: "ai_usage", singleton: "user_id,usage_month", row: () => ({ usage_month: "1000-01-01", calls: 0 }) },

  { table: "habits", key: "habit", row: (_i, _d, tag) => ({ name: `${tag} habit`, frequency: "daily" }) },
  { table: "habit_logs", row: (ids, date) => ({ habit_id: ids.habit, log_date: date }) },
  { table: "tasks", row: (_i, _d, tag) => ({ title: `${tag} task` }) },
  { table: "work_logs", row: (_i, date, tag) => ({ log_date: date, what: `${tag} work` }) },
  { table: "health_logs", row: (_i, date) => ({ log_date: date, kind: "water", value: 250 }) },
  { table: "day_states", row: (_i, date) => ({ state_date: date }) },
  { table: "debriefs", row: (_i, date) => ({ debrief_date: date }) },

  { table: "accounts", key: "account", row: (_i, _d, tag) => ({ name: `${tag} account`, kind: "bank" }) },
  { table: "accounts", key: "account2", row: (_i, _d, tag) => ({ name: `${tag} second`, kind: "cash" }) },
  { table: "money_entries", row: (_i, date) => ({ entry_date: date, kind: "expense", amount_paise: 100 }) },
  { table: "savings_goals", row: (_i, _d, tag) => ({ name: `${tag} saving`, target_paise: 100000 }) },
  { table: "investments", row: (_i, date, tag) => ({ name: `${tag} fund`, kind: "ppf", current_value_paise: 0, value_date: date }) },
  { table: "obligations", row: (_i, date, tag) => ({ name: `${tag} bill`, kind: "bill", amount_paise: 100, due_day: 5, start_month: date }) },
  { table: "import_batches", row: (ids, _d, tag) => ({ account_id: ids.account, file_name: `${tag}.csv`, row_count: 0, skipped_count: 0 }) },
  { table: "transfers", row: (ids, date) => ({ from_kind: "account", from_id: ids.account, to_kind: "account", to_id: ids.account2, amount_paise: 100, transfer_date: date }) },
  { table: "budgets", row: (_i, _d, tag) => ({ category: tag, amount_paise: 100 }) },
  { table: "loans", key: "loan", row: (ids, date, tag) => ({ direction: "lent", person: `${tag} person`, principal_paise: 100, start_date: date, account_id: ids.account }) },
  { table: "loan_payments", row: (ids, date) => ({ loan_id: ids.loan, account_id: ids.account, amount_paise: 50, payment_date: date }) },

  { table: "push_subscriptions", row: (_i, _d, tag) => ({ endpoint: `https://push.example.test/${tag}`, p256dh: "probe", auth: "probe" }) },
  { table: "reminder_log", row: (_i, date) => ({ reminder_date: date, kind: "morning" }) },
  { table: "projects", row: (_i, _d, tag) => ({ name: `${tag} project` }) },
  { table: "goals", row: (_i, _d, tag) => ({ level: "yearly", title: `${tag} goal` }) },

  { table: "content_templates", row: (_i, _d, tag) => ({ name: `${tag} template` }) },
  { table: "content_items", key: "idea", row: (_i, _d, tag) => ({ name: `${tag} idea` }) },
  { table: "content_versions", row: (ids) => ({ item_id: ids.idea, format: "reel" }) },
  { table: "content_steps", row: (ids, _d, tag) => ({ item_id: ids.idea, title: `${tag} step` }) },
  { table: "content_performance", row: (_i, date) => ({ format: "reel", posted_on: date }) },

  { table: "health_medicines", key: "medicine", row: (_i, _d, tag) => ({ name: `${tag} medicine`, times: ["08:00"] }) },
  { table: "health_dose_logs", row: (ids, date) => ({ medicine_id: ids.medicine, log_date: date, slot: "08:00" }) },
  { table: "health_appointments", row: (_i, _d, tag) => ({ title: `${tag} visit`, starts_at: new Date().toISOString() }) },
  { table: "journal_entries", row: (_i, date, tag) => ({ entry_date: date, body: `${tag} entry` }) },
  { table: "learning_items", key: "book", row: (_i, _d, tag) => ({ title: `${tag} book` }) },
  { table: "learning_notes", row: (ids, _d, tag) => ({ item_id: ids.book, body: `${tag} note` }) },
  { table: "people", key: "person", row: (_i, _d, tag) => ({ name: `${tag} friend` }) },
  { table: "home_items", key: "home", row: (_i, _d, tag) => ({ kind: "chore", title: `${tag} chore` }) },
  { table: "shopping_items", row: (_i, _d, tag) => ({ name: `${tag} milk` }) },
  { table: "documents", row: (ids, _d, tag) => ({ title: `${tag} document`, home_item_id: ids.home }) },
  // Calendar (migration 0007): an event, then one skipped occurrence of it.
  { table: "calendar_events", key: "calendarEvent", row: (_i, date, tag) => ({ title: `${tag} event`, starts_at: `${date}T09:00:00.000Z`, ends_at: `${date}T10:00:00.000Z` }) },
  { table: "calendar_exceptions", row: (ids, date) => ({ event_id: ids.calendarEvent, occurrence_start: `${date}T09:00:00.000Z`, kind: "skip" }) },
  // Reminders (migration 0008): a reminder, then one send record for it, which the server writes.
  { table: "reminders", key: "reminder", row: (_i, date, tag) => ({ text: `${tag} reminder`, due_at: `${date}T09:00:00.000Z` }) },
  { table: "reminder_sends", row: (ids, date) => ({ reminder_id: ids.reminder, occurrence_key: `${date}T09:00:00.000Z` }) },
];

export type Created = { table: string; id: string };
export type Seeded = { ids: Ids; created: Created[] };

/**
 * Adds one row to every user table as the owner. Rows in SERVER_WRITTEN tables are added with `admin` (the service role),
 * because the signed-in owner is not allowed to add them. Returns the ids, so the rows can be checked and removed later.
 */
export async function seedUserRows(db: SupabaseClient, admin: SupabaseClient, userId: string, tag: string, date: string): Promise<Seeded> {
  const ids: Ids = {};
  const created: Created[] = [];
  for (const step of PLAN) {
    const writer = SERVER_WRITTEN.has(step.table) ? admin : db;
    const row = { user_id: userId, ...step.row(ids, date, tag) };
    if (step.singleton) {
      const { error } = await writer.from(step.table).upsert(row, { onConflict: step.singleton });
      if (error) throw new Error(`Could not seed ${step.table}: ${error.message}`);
      continue;
    }
    const { data, error } = await writer.from(step.table).insert(row).select("id").single();
    if (error) throw new Error(`Could not seed ${step.table}: ${error.message}`);
    const id = (data as { id: string }).id;
    created.push({ table: step.table, id });
    if (step.key) ids[step.key] = id;
  }
  return { ids, created };
}

/**
 * Tries to add the same kind of row as another user. The row claims to belong to the owner, so the database must refuse it.
 * Returns the result; the caller checks that it failed, and removes anything that did not.
 */
export async function spoofInsert(db: SupabaseClient, ownerId: string, step: Step, ids: Ids, date: string, tag: string) {
  const row = { user_id: ownerId, ...step.row(ids, date, tag) };
  // Tables with one row per user have no id column, so they return the user id instead.
  if (step.singleton) return db.from(step.table).upsert(row, { onConflict: step.singleton }).select("user_id");
  return db.from(step.table).insert(row).select("id");
}

/**
 * Removes the rows a test added, newest first, so a row is gone before the row it points at.
 * Rows in SERVER_WRITTEN tables are removed with the service role, the same way they were added. Failures are reported, not thrown.
 */
export async function removeSeeded(db: SupabaseClient, admin: SupabaseClient, created: Created[]): Promise<string[]> {
  const problems: string[] = [];
  for (const { table, id } of [...created].reverse()) {
    const writer = SERVER_WRITTEN.has(table) ? admin : db;
    const { error } = await writer.from(table).delete().eq("id", id);
    if (error) problems.push(`${table} ${id}: ${error.message}`);
  }
  return problems;
}
