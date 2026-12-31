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
] as const;

export async function fetchAllUserData(db: Db): Promise<Record<string, Record<string, unknown>[]>> {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const table of EXPORT_TABLES) {
    const { data, error } = await db.from(table).select("*");
    if (error) throw new Error(`Could not export ${table}: ${error.message}`);
    out[table] = (data ?? []) as Record<string, unknown>[];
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
