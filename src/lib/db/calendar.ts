// Data access for the Calendar: events, their exceptions, and the reads from other modules (tasks, bills and content).
// Every query filters by user_id. Deletes are soft (deleted_at), as in the other modules. Row Level Security
// also limits each query to the signed-in user's rows.

import type { ChangeSet } from "../calendarWrites";
import type { ContentDateItem, ContentDateVersion } from "../calendarItems";
import type { CalendarEventRow, CalendarExceptionRow, ObligationRow, TaskRow } from "../types";
import { unwrap, type Db, type Result } from "./data";
import { fetchAll } from "./paging";
import { startOfDayUtc } from "../calendarTime";
import { addDays } from "../time";

/** Rows per write, so one request stays small. */
const WRITE_CHUNK = 200;

/**
 * Events that may show in a window: those that start before its end and either repeat, end after its start, or start after
 * it. The calendar rules then pick the occurrences that really fall in the window.
 */
export async function loadCalendarEvents(db: Db, userId: string, fromIso: string, toIso: string): Promise<CalendarEventRow[]> {
  return fetchAll<CalendarEventRow>((from, to) =>
    db
      .from("calendar_events")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .lt("starts_at", toIso)
      .or(`repeat.not.is.null,ends_at.gte.${fromIso},starts_at.gte.${fromIso}`)
      .order("starts_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );
}

/** Every live exception of the user's events. Each one is one skipped occurrence. */
export async function loadCalendarExceptions(db: Db, userId: string): Promise<CalendarExceptionRow[]> {
  return fetchAll<CalendarExceptionRow>((from, to) =>
    db.from("calendar_exceptions").select("*").eq("user_id", userId).is("deleted_at", null).order("id", { ascending: true }).range(from, to),
  );
}

/** Tasks with a planned time on a date in the window. Tasks without a time are not on the calendar. */
export async function loadTimedTasks(db: Db, userId: string, from: string, to: string): Promise<TaskRow[]> {
  return fetchAll<TaskRow>((f, t) =>
    db
      .from("tasks")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null)
      .gte("planned_date", from)
      .lte("planned_date", to)
      .not("planned_time", "is", null)
      .order("id", { ascending: true })
      .range(f, t),
  );
}

/** The bills, EMIs and subscriptions that are not archived. Their due dates are worked out in the calendar rules. */
export async function loadBills(db: Db, userId: string): Promise<ObligationRow[]> {
  return fetchAll<ObligationRow>((from, to) =>
    db.from("obligations").select("*").eq("user_id", userId).eq("archived", false).order("id", { ascending: true }).range(from, to),
  );
}

/** Live content items (their names are needed for versions), and the live versions with a publish date in the window. */
export async function loadContentDates(db: Db, userId: string, from: string, to: string): Promise<{ items: ContentDateItem[]; versions: ContentDateVersion[] }> {
  const [items, versions] = await Promise.all([
    fetchAll<ContentDateItem>((f, t) =>
      db.from("content_items").select("id,name,format,publish_date,deleted_at").eq("user_id", userId).is("deleted_at", null).order("id", { ascending: true }).range(f, t),
    ),
    fetchAll<ContentDateVersion>((f, t) =>
      db
        .from("content_versions")
        .select("id,item_id,format,publish_date,status,deleted_at")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .gte("publish_date", from)
        .lte("publish_date", to)
        .order("id", { ascending: true })
        .range(f, t),
    ),
  ]);
  return { items, versions };
}

/** The ICS UIDs of every event the user has, deleted ones included, so an import never adds a copy. */
export async function loadCalendarUids(db: Db, userId: string): Promise<Set<string>> {
  const rows = await fetchAll<{ ics_uid: string | null }>((from, to) =>
    db.from("calendar_events").select("ics_uid").eq("user_id", userId).not("ics_uid", "is", null).order("id", { ascending: true }).range(from, to),
  );
  return new Set(rows.flatMap((row) => (row.ics_uid ? [row.ics_uid] : [])));
}

/**
 * Writes a change from the planner: events first, then exceptions (an exception points at an event). Within the exceptions,
 * removed rows go first, so a moved exception never clashes with its old row. Every row is stamped with the user's id.
 */
export async function writeCalendarChange(db: Db, userId: string, change: ChangeSet): Promise<void> {
  const owned = <T extends { user_id: string }>(rows: readonly T[]): T[] => rows.map((row) => ({ ...row, user_id: userId }));
  for (const chunk of chunks(owned(change.events), WRITE_CHUNK)) {
    unwrap((await db.from("calendar_events").upsert(chunk, { onConflict: "id" })) as Result<unknown>);
  }
  const removed = owned(change.exceptions.filter((row) => row.deleted_at !== null));
  const live = owned(change.exceptions.filter((row) => row.deleted_at === null));
  for (const group of [removed, live]) {
    for (const chunk of chunks(group, WRITE_CHUNK)) {
      unwrap((await db.from("calendar_exceptions").upsert(chunk, { onConflict: "id" })) as Result<unknown>);
    }
  }
}

/** Adds imported events. Only new rows are passed here: the import plan already left out every UID that exists. */
export async function insertImportedEvents(db: Db, userId: string, rows: readonly CalendarEventRow[]): Promise<void> {
  const owned = rows.map((row) => ({ ...row, user_id: userId }));
  for (const chunk of chunks(owned, WRITE_CHUNK)) {
    unwrap((await db.from("calendar_events").insert(chunk)) as Result<unknown>);
  }
}

/** Everything one calendar window needs, read in one go. */
export type CalendarWindow = {
  events: CalendarEventRow[];
  exceptions: CalendarExceptionRow[];
  tasks: TaskRow[];
  bills: ObligationRow[];
  contentItems: ContentDateItem[];
  contentVersions: ContentDateVersion[];
};

/** Reads the events, and the reads from other modules, for the days from `from` to `to` (both included), in the given zone. */
export async function loadCalendarWindow(db: Db, userId: string, range: { from: string; to: string }, tz: string): Promise<CalendarWindow> {
  const fromIso = startOfDayUtc(range.from, tz);
  const toIso = startOfDayUtc(addDays(range.to, 1), tz);
  const [events, exceptions, tasks, bills, content] = await Promise.all([
    loadCalendarEvents(db, userId, fromIso, toIso),
    loadCalendarExceptions(db, userId),
    loadTimedTasks(db, userId, range.from, range.to),
    loadBills(db, userId),
    loadContentDates(db, userId, range.from, range.to),
  ]);
  return { events, exceptions, tasks, bills, contentItems: content.items, contentVersions: content.versions };
}

function chunks<T>(rows: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}
