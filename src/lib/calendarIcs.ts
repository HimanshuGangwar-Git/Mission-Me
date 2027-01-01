// Turns calendar events into an .ics file and back. The file format itself is in ics.ts (tested on its own).
// This module adds what that file format does not carry: the skipped occurrences of a series, written as EXDATE,
// and the mapping to and from database rows. Pure: no files, network or database.

import { localDateKey } from "./calendarRules";
import { repeatOf } from "./calendarItems";
import { parseIcs, planImport, serializeIcs, type IcsEvent } from "./ics";
import type { CalendarEventRow, CalendarExceptionRow, CalendarRepeatJson } from "./types";

/** The UTC basic format used in .ics files, for example 20270114T043000Z. */
function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
}

/** One EXDATE line for a skipped occurrence. All-day series use a date, timed series use a UTC time. */
function exdateLine(ms: number, allDay: boolean, tz: string): string {
  if (allDay) return `EXDATE;VALUE=DATE:${localDateKey(new Date(ms).toISOString(), tz).replace(/-/g, "")}`;
  return `EXDATE:${utcStamp(ms)}`;
}

/**
 * Writes the live events as an .ics calendar. Each event of a series lists its skipped occurrences as EXDATE lines,
 * so other calendar apps leave them out too. Deleted events are not written.
 * @param options.tz the timezone for all-day dates. @param options.now sets DTSTAMP.
 */
export function calendarToIcs(
  events: readonly CalendarEventRow[],
  exceptions: readonly CalendarExceptionRow[],
  options: { tz: string; now: Date; calendarName?: string },
): string {
  const live = events.filter((row) => !row.deleted_at);
  const icsEvents: IcsEvent[] = live.map((row) => {
    const repeat = repeatOf(row.repeat);
    return {
      uid: row.ics_uid ?? `${row.id}@mission-me`,
      title: row.title,
      description: row.notes,
      location: row.place,
      startsAt: new Date(row.starts_at).toISOString(),
      endsAt: row.ends_at ? new Date(row.ends_at).toISOString() : null,
      allDay: row.all_day,
      repeat,
      until: repeat && row.repeat_until ? new Date(row.repeat_until).toISOString() : null,
    };
  });
  const text = serializeIcs(icsEvents, { now: options.now, timezone: options.tz, calendarName: options.calendarName });

  const skipped = new Map<string, number[]>();
  for (const ex of exceptions) {
    if (ex.deleted_at || ex.kind !== "skip") continue;
    skipped.set(ex.event_id, [...(skipped.get(ex.event_id) ?? []), Date.parse(ex.occurrence_start)]);
  }
  // serializeIcs writes one VEVENT for each event, in order, so the n-th END:VEVENT belongs to live[n].
  const out: string[] = [];
  let block = -1;
  for (const line of text.split("\r\n")) {
    if (line === "BEGIN:VEVENT") block++;
    if (line === "END:VEVENT") {
      const row = live[block];
      for (const ms of row ? (skipped.get(row.id) ?? []) : []) out.push(exdateLine(ms, row?.all_day ?? false, options.tz));
    }
    out.push(line);
  }
  return out.join("\r\n");
}

/**
 * New event rows for the events of an imported file. Each gets a new id. Its ICS UID is kept, so a later import of the
 * same file is recognised. A series keeps its own id as its series_id. Nothing is read from the database here.
 */
export function rowsFromIcs(events: readonly IcsEvent[], userId: string, now: string, newId: () => string): CalendarEventRow[] {
  return events.map((event) => {
    const id = newId();
    const repeat: CalendarRepeatJson | null = event.repeat
      ? event.repeat.weekdays
        ? { kind: event.repeat.kind, interval: event.repeat.interval, weekdays: [...event.repeat.weekdays] }
        : { kind: event.repeat.kind, interval: event.repeat.interval }
      : null;
    return {
      id,
      user_id: userId,
      title: event.title.trim().slice(0, 200) || "Untitled event",
      starts_at: event.startsAt,
      ends_at: event.endsAt,
      all_day: event.allDay,
      place: event.location.slice(0, 200),
      notes: event.description.slice(0, 2000),
      life_area: null,
      repeat,
      repeat_until: repeat ? event.until : null,
      reminder_minutes: null,
      ics_uid: event.uid.slice(0, 300),
      series_id: repeat ? id : null,
      deleted_at: null,
      created_at: now,
      updated_at: now,
    };
  });
}

/** What an import of a file would add. Nothing is written here. */
export type IcsImportPlan = {
  /** New rows, one for each event that is not yet in the calendar. */
  rows: CalendarEventRow[];
  /** Events whose UID is already stored. They are left as they are. */
  alreadyHere: number;
  /** Events skipped or read in part, and features not supported, in words for the person. */
  warnings: string[];
};

/**
 * Reads an .ics file and works out what to add. An event whose UID is already stored (deleted events included) is not
 * added again, so importing the same file twice adds nothing the second time.
 */
export function planIcsImport(
  text: string,
  existingUids: ReadonlySet<string>,
  options: { tz: string; userId: string; now: string; newId: () => string },
): IcsImportPlan {
  const parsed = parseIcs(text, options.tz);
  const plan = planImport(parsed.events, existingUids);
  return {
    rows: rowsFromIcs(plan.toInsert, options.userId, options.now, options.newId),
    alreadyHere: plan.toUpdate.length,
    warnings: parsed.warnings,
  };
}
