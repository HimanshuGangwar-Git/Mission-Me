// Merges the calendar's sources into one list of items. Each item keeps its own record: an event is read from
// calendar_events, a task from tasks, a bill from obligations, content from content_items or content_versions, and a
// holiday from the holiday list. Nothing is copied back into a source. Items from other modules are read-only here and
// link to the screen where they are edited. Pure: no React, no database.

import { DEFAULT_BLOCK_MINUTES } from "./dayBlocks";
import { holidaysBetween } from "./holidays";
import { localDateKey, localTimeToIso, occurrencesBetween, type CalEvent, type Repeat } from "./calendarRules";
import { dueDateFor, isDueInMonth } from "./finance/commitments";
import { OBLIGATION_KIND_LABEL } from "./finance/labels";
import { FORMAT_LABELS } from "./content/board";
import { formatINR } from "./money";
import { minutesOfDay, startOfDayUtc } from "./calendarTime";
import { addDays, parseTimeToMinutes, shiftMonthKey } from "./time";
import type { CalendarEventRow, CalendarExceptionRow, CalendarRepeatJson, ContentItemRow, ContentVersionRow, ObligationRow, TaskRow } from "./types";

export type ItemSource = "event" | "task" | "bill" | "content" | "holiday";

export type CalendarItem = {
  /** Unique for each item as shown (one occurrence of an event is one item). */
  key: string;
  source: ItemSource;
  /** The id of the record in its own table. A holiday's record is its date. */
  recordId: string;
  title: string;
  /** UTC start and end of a timed item. Both are null for an all-day item. */
  startsAt: string | null;
  endsAt: string | null;
  allDay: boolean;
  /** The first and last local dates the item covers, both included. */
  firstDay: string;
  lastDay: string;
  lifeArea: string | null;
  /** A short second line: the place, the amount, or what kind of item it is. */
  detail: string;
  /** Tasks, bills, content and holidays are edited elsewhere. */
  readOnly: boolean;
  /** Where a read-only item is edited. Null for events and holidays. */
  href: string | null;
  done: boolean;
  /** Events only: the UTC start of the occurrence, so an edit can find it in its series. */
  occurrenceStart: string | null;
};

/** The content fields the calendar reads. */
export type ContentDateItem = Pick<ContentItemRow, "id" | "name" | "format" | "publish_date" | "deleted_at">;
export type ContentDateVersion = Pick<ContentVersionRow, "id" | "item_id" | "format" | "publish_date" | "status" | "deleted_at">;

export type CalendarSources = {
  /** The app's timezone. */
  tz: string;
  /** The window shown, both dates included. */
  from: string;
  to: string;
  /** Calendar events and exceptions, already read from the database (and with any local changes applied). */
  events: readonly CalendarEventRow[];
  exceptions: readonly CalendarExceptionRow[];
  tasks: readonly TaskRow[];
  bills: readonly ObligationRow[];
  contentItems: readonly ContentDateItem[];
  contentVersions: readonly ContentDateVersion[];
  /** Whether the public holiday layer is switched on. */
  showHolidays: boolean;
};

const SOURCE_ORDER: Record<ItemSource, number> = { holiday: 0, event: 1, task: 2, content: 3, bill: 4 };

/** Repeat rule from its stored form. Returns null for a rule the app cannot use. */
export function repeatOf(json: CalendarRepeatJson | null): Repeat | null {
  if (!json) return null;
  if (!["daily", "weekly", "monthly", "yearly"].includes(json.kind)) return null;
  const repeat: Repeat = { kind: json.kind, interval: json.interval };
  if (json.weekdays) repeat.weekdays = [...json.weekdays];
  return repeat;
}

/** The calendar rules' view of a stored event. The last repeat day is kept in repeat_until. */
export function calendarEventOf(row: CalendarEventRow): CalEvent {
  const repeat = repeatOf(row.repeat);
  return {
    id: row.id,
    title: row.title,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    allDay: row.all_day,
    repeat,
    until: repeat ? row.repeat_until : null,
  };
}

/** The last local date an item covers. A timed item that ends exactly at midnight does not cover the next day. */
function lastDayOf(startIso: string, endIso: string | null, tz: string): string {
  if (endIso === null) return localDateKey(startIso, tz);
  const last = Math.max(Date.parse(endIso) - 1, Date.parse(startIso));
  return localDateKey(new Date(last).toISOString(), tz);
}

function inWindow(date: string, from: string, to: string): boolean {
  return date >= from && date <= to;
}

function eventItems(sources: CalendarSources): CalendarItem[] {
  const { tz, from, to } = sources;
  const fromIso = startOfDayUtc(from, tz);
  const toIso = startOfDayUtc(addDays(to, 1), tz);
  const skipped = new Set<string>();
  for (const ex of sources.exceptions) {
    if (ex.deleted_at || ex.kind !== "skip") continue;
    skipped.add(`${ex.event_id}|${Date.parse(ex.occurrence_start)}`);
  }
  const items: CalendarItem[] = [];
  for (const row of sources.events) {
    if (row.deleted_at) continue;
    for (const occ of occurrencesBetween(calendarEventOf(row), fromIso, toIso, tz)) {
      if (skipped.has(`${row.id}|${Date.parse(occ.startsAt)}`)) continue;
      const detail = [row.place, row.repeat ? "Repeats" : ""].filter(Boolean).join(" · ");
      items.push({
        key: `event:${row.id}:${occ.startsAt}`,
        source: "event",
        recordId: row.id,
        title: row.title,
        startsAt: row.all_day ? null : occ.startsAt,
        endsAt: row.all_day ? null : occ.endsAt,
        allDay: row.all_day,
        firstDay: localDateKey(occ.startsAt, tz),
        lastDay: row.all_day && occ.endsAt ? localDateKey(new Date(Date.parse(occ.endsAt) - 1).toISOString(), tz) : lastDayOf(occ.startsAt, occ.endsAt, tz),
        lifeArea: row.life_area,
        detail,
        readOnly: false,
        href: null,
        done: false,
        occurrenceStart: occ.startsAt,
      });
    }
  }
  return items;
}

function taskItems(sources: CalendarSources): CalendarItem[] {
  const { tz, from, to } = sources;
  const items: CalendarItem[] = [];
  for (const task of sources.tasks) {
    if (task.deleted_at || !task.planned_date || !task.planned_time) continue;
    if (!inWindow(task.planned_date, from, to)) continue;
    const minutes = parseTimeToMinutes(task.planned_time.slice(0, 5));
    if (minutes === null) continue;
    const startsAt = localTimeToIso(task.planned_date, minutes * 60, tz);
    const length = task.estimated_minutes && task.estimated_minutes > 0 ? task.estimated_minutes : DEFAULT_BLOCK_MINUTES;
    const endsAt = new Date(Date.parse(startsAt) + length * 60_000).toISOString();
    items.push({
      key: `task:${task.id}`,
      source: "task",
      recordId: task.id,
      title: task.title,
      startsAt,
      endsAt,
      allDay: false,
      firstDay: task.planned_date,
      lastDay: lastDayOf(startsAt, endsAt, tz),
      lifeArea: task.life_area,
      detail: task.estimated_minutes ? `Task · ${task.estimated_minutes} min` : "Task",
      readOnly: true,
      href: "/plan",
      done: task.status === "done",
      occurrenceStart: null,
    });
  }
  return items;
}

function billItems(sources: CalendarSources): CalendarItem[] {
  const { from, to } = sources;
  const items: CalendarItem[] = [];
  for (const bill of sources.bills) {
    if (bill.archived) continue;
    for (let month = from.slice(0, 7); month <= to.slice(0, 7); month = shiftMonthKey(month, 1)) {
      if (!isDueInMonth(bill, month)) continue;
      const due = dueDateFor(bill.due_day, month);
      if (!inWindow(due, from, to)) continue;
      items.push({
        key: `bill:${bill.id}:${due}`,
        source: "bill",
        recordId: bill.id,
        title: bill.name,
        startsAt: null,
        endsAt: null,
        allDay: true,
        firstDay: due,
        lastDay: due,
        lifeArea: "Money",
        detail: `${OBLIGATION_KIND_LABEL[bill.kind]} · ${formatINR(bill.amount_paise)}`,
        readOnly: true,
        href: "/life/money/bills",
        done: false,
        occurrenceStart: null,
      });
    }
  }
  return items;
}

function contentItems(sources: CalendarSources): CalendarItem[] {
  const { from, to } = sources;
  const live = new Map<string, ContentDateItem>();
  for (const item of sources.contentItems) if (!item.deleted_at) live.set(item.id, item);
  const items: CalendarItem[] = [];
  for (const item of live.values()) {
    if (!item.publish_date || !inWindow(item.publish_date, from, to)) continue;
    items.push({
      key: `content:${item.id}`,
      source: "content",
      recordId: item.id,
      title: item.name,
      startsAt: null,
      endsAt: null,
      allDay: true,
      firstDay: item.publish_date,
      lastDay: item.publish_date,
      lifeArea: "Content",
      detail: `Publish · ${FORMAT_LABELS[item.format]}`,
      readOnly: true,
      href: `/life/content/${item.id}`,
      done: false,
      occurrenceStart: null,
    });
  }
  for (const version of sources.contentVersions) {
    if (version.deleted_at || !version.publish_date || !inWindow(version.publish_date, from, to)) continue;
    const parent = live.get(version.item_id);
    if (!parent) continue;
    items.push({
      key: `content-version:${version.id}`,
      source: "content",
      recordId: version.id,
      title: parent.name,
      startsAt: null,
      endsAt: null,
      allDay: true,
      firstDay: version.publish_date,
      lastDay: version.publish_date,
      lifeArea: "Content",
      detail: `${version.status === "posted" ? "Posted" : "Planned"} · ${FORMAT_LABELS[version.format]}`,
      readOnly: true,
      href: `/life/content/${version.item_id}`,
      done: version.status === "posted",
      occurrenceStart: null,
    });
  }
  return items;
}

function holidayItems(sources: CalendarSources): CalendarItem[] {
  if (!sources.showHolidays) return [];
  return holidaysBetween(sources.from, sources.to).map((holiday) => ({
    key: `holiday:${holiday.date}:${holiday.name}`,
    source: "holiday" as const,
    recordId: holiday.date,
    title: holiday.name,
    startsAt: null,
    endsAt: null,
    allDay: true,
    firstDay: holiday.date,
    lastDay: holiday.date,
    lifeArea: null,
    detail: "Public holiday",
    readOnly: true,
    href: null,
    done: false,
    occurrenceStart: null,
  }));
}

/**
 * Every item in the window, in display order: all-day items first (by date, then kind), then timed items by start time.
 * Events are expanded into occurrences, skipped occurrences are left out, and deleted rows never appear.
 */
export function buildCalendarItems(sources: CalendarSources): CalendarItem[] {
  const all = [...holidayItems(sources), ...eventItems(sources), ...taskItems(sources), ...billItems(sources), ...contentItems(sources)];
  return all.sort(
    (a, b) =>
      Number(b.allDay) - Number(a.allDay) ||
      a.firstDay.localeCompare(b.firstDay) ||
      (a.startsAt ?? "").localeCompare(b.startsAt ?? "") ||
      SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] ||
      a.title.localeCompare(b.title) ||
      a.key.localeCompare(b.key),
  );
}

/** The items that touch one local date, in the order given. */
export function itemsOnDay(items: readonly CalendarItem[], day: string): CalendarItem[] {
  return items.filter((item) => item.firstDay <= day && day <= item.lastDay);
}

/**
 * The part of a timed item that falls on one local day, in minutes after that day's midnight.
 * Returns null for an all-day item or when the item is not on that day. An item that runs past midnight is cut at 0 or 1440.
 */
export function blockOnDay(item: CalendarItem, day: string, tz: string): { start: number; end: number } | null {
  if (item.allDay || item.startsAt === null || item.endsAt === null) return null;
  if (day < item.firstDay || day > item.lastDay) return null;
  const start = item.firstDay === day ? minutesOfDay(item.startsAt, tz) : 0;
  let end: number;
  if (item.lastDay !== day) end = 1440;
  else end = localDateKey(item.endsAt, tz) === day ? minutesOfDay(item.endsAt, tz) : 1440;
  return { start, end: Math.max(start, end) };
}
