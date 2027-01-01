// Export all of the signed-in user's data as JSON or CSV. Row Level Security limits it to their rows.

import type { Db } from "./db/data";

export const EXPORT_TABLES = [
  "profiles",
  "habits",
  "habit_logs",
  "tasks",
  "work_logs",
  "money_entries",
  "health_logs",
  "day_states",
  "debriefs",
  "accounts",
  "savings_goals",
  "investments",
  "obligations",
  "import_batches",
  "transfers",
  "budgets",
  "loans",
  "loan_payments",
  "content_items",
  "content_versions",
  "content_steps",
  "content_templates",
  "content_performance",
  "content_settings",
  "projects",
  "goals",
  "health_medicines",
  "health_dose_logs",
  "health_appointments",
  "journal_entries",
  "learning_items",
  "learning_notes",
  "people",
  "home_items",
  "shopping_items",
  "documents",
  "calendar_events",
  "calendar_exceptions",
  "reminders",
] as const;

// Tables that belong to the user but hold app plumbing, not their content. They are left out of the export:
// push subscriptions hold device keys, and the others are an internal usage counter and two server-written send records for reminders.
// Account deletion still removes them. A test fails if a new user table is in neither list.
export const INTERNAL_TABLES = ["ai_usage", "push_subscriptions", "reminder_log", "reminder_sends"] as const;

type ExportTable = (typeof EXPORT_TABLES)[number];

// Rows are read in pages of this size. The server returns at most 1000 rows per request, so one request could drop rows.
const PAGE_SIZE = 1000;

// The column that orders a table's rows without repeats. Most tables have an id; these three do not.
const ORDER_BY: Partial<Record<ExportTable, string>> = { profiles: "user_id", day_states: "state_date", content_settings: "user_id" };

async function fetchTable(db: Db, table: ExportTable): Promise<Record<string, unknown>[]> {
  const orderBy = ORDER_BY[table] ?? "id";
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await db
      .from(table)
      .select("*")
      .order(orderBy, { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`Could not export ${table}: ${error.message}`);
    const page = (data ?? []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

/** Every table of the signed-in user's rows, deleted rows included. Photos and files are not in it: only their paths are. */
export async function fetchAllUserData(db: Db): Promise<Record<string, Record<string, unknown>[]>> {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const table of EXPORT_TABLES) {
    out[table] = await fetchTable(db, table);
  }
  return out;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** One CSV with a header line for each table, separated by a blank line and a "# table" marker. */
export function toCsv(data: Record<string, Record<string, unknown>[]>): string {
  const sections: string[] = [];
  for (const [table, rows] of Object.entries(data)) {
    const columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    const lines = [`# ${table}`, columns.join(",")];
    for (const row of rows) lines.push(columns.map((c) => csvCell(row[c])).join(","));
    sections.push(lines.join("\n"));
  }
  return sections.join("\n\n") + "\n";
}

export function download(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
