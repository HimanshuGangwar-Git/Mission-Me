// Reminder rules for the redesign: when a reminder repeats, when it is due, where a snooze lands,
// and which reminders count as missed. Pure logic: no storage, no network, no React.
//
// Every function takes the timezone as a parameter. Times are UTC milliseconds. Repeats follow the
// local calendar in that timezone and keep the day of the month and the local time of day of the
// series start (seriesStartMs, or dueAtMs when that is missing). A 09:00 reminder therefore stays at
// 09:00 across a daylight saving change. Weekdays: 0 = Monday ... 6 = Sunday.

import { REMINDER_WINDOW_MINUTES } from "./reminders";
import { parseTimeToMinutes } from "./time";

/** How a reminder repeats. */
export type Repeat =
  | { kind: "none" }
  | { kind: "daily" }
  | { kind: "weekdays"; days: number[] }
  | { kind: "weekly"; day: number }
  | { kind: "monthly" }
  | { kind: "yearly" }
  | { kind: "afterDone"; everyDays: number }; // 1 to 365 days after each completion

export type Reminder = {
  id: string;
  text: string;
  /** The due time in UTC milliseconds. For a repeat, this is the current occurrence. */
  dueAtMs: number;
  repeat: Repeat;
  status: "open" | "done";
  paused?: boolean;
  /**
   * The first due time of a repeat. Occurrences keep its day of the month and its local time of day.
   * Without it, a month-end clamp would move the rule for good: 31 January, then 28 February, then 28 March.
   * Missing means `dueAtMs` is the start. `completeReminder` sets it.
   */
  seriesStartMs?: number;
};

/** Quiet hours in local time, "HH:MM" to "HH:MM". The window may cross midnight. */
export type QuietHours = { start: string; end: string };

export type SnoozeOption = "10m" | "1h" | "tonight" | "tomorrow";

/** One occurrence to send. `key` records it in the sent log, so it is never sent twice. */
export type DueItem = { reminderId: string; dueAtMs: number; key: string };

/**
 * How long after its delivery time a reminder can still be sent. This is the scheduler window in
 * DECISIONS.md decision 36: 15 minutes.
 */
export const SEND_WINDOW_MS = REMINDER_WINDOW_MINUTES * 60_000;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const TONIGHT_MINUTES = 21 * 60;
const TOMORROW_MINUTES = 9 * 60;
/** How many days the search for a next occurrence may scan. Every rule that occurs at all repeats within a year. */
const MAX_SCAN_DAYS = 400;

// Wall-clock helpers. A "wall" timestamp is the local clock time written as if it were UTC, so day
// arithmetic on walls is plain millisecond arithmetic with no daylight saving jumps. fromWall turns
// a wall back into a real instant.

const formatters = new Map<string, Intl.DateTimeFormat>();

/** A cached formatter that reads the clock fields of an instant in `tz`. Throws RangeError for an unknown zone. */
function formatterFor(tz: string): Intl.DateTimeFormat {
  const cached = formatters.get(tz);
  if (cached) return cached;
  const created = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  formatters.set(tz, created);
  return created;
}

/** The offset of `tz` from UTC at this instant, in milliseconds. */
function offsetMs(ms: number, tz: string): number {
  const fields = new Map<string, number>();
  for (const part of formatterFor(tz).formatToParts(new Date(ms))) {
    if (part.type !== "literal") fields.set(part.type, Number(part.value));
  }
  const field = (name: string): number => fields.get(name) ?? 0;
  const wallAsUtc = Date.UTC(
    field("year"),
    field("month") - 1,
    field("day"),
    field("hour"),
    field("minute"),
    field("second"),
  );
  return wallAsUtc - Math.floor(ms / 1000) * 1000;
}

/** The local clock time in `tz` as a wall timestamp. */
function toWall(ms: number, tz: string): number {
  return ms + offsetMs(ms, tz);
}

/** The real instant in `tz` whose clock time is `wall`. Two passes settle the offset across a daylight saving change. */
function fromWall(wall: number, tz: string): number {
  const firstGuess = wall - offsetMs(wall, tz);
  return wall - offsetMs(firstGuess, tz);
}

/** Milliseconds since local midnight, for a wall timestamp. */
function msOfDay(wall: number): number {
  return ((wall % DAY_MS) + DAY_MS) % DAY_MS;
}

/** The wall timestamp of local midnight on the day that `wall` falls in. */
function dayStart(wall: number): number {
  return wall - msOfDay(wall);
}

/** 0 = Monday ... 6 = Sunday, for the local day of `wall`. */
function weekdayOf(wall: number): number {
  return (new Date(wall).getUTCDay() + 6) % 7;
}

function dayOfMonth(wall: number): number {
  return new Date(wall).getUTCDate();
}

/** 0 = January ... 11 = December. */
function monthOf(wall: number): number {
  return new Date(wall).getUTCMonth();
}

function daysInMonthOf(wall: number): number {
  const date = new Date(wall);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
}

/** Clamps an afterDone interval to whole days from 1 to 365. A value that is not a number counts as 1. */
function clampDays(everyDays: number): number {
  if (!Number.isFinite(everyDays)) return 1;
  return Math.min(365, Math.max(1, Math.trunc(everyDays)));
}

/** A stable text order, so sorting does not depend on the locale. */
function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * True when a calendar repeat occurs on the local day that starts at `day`. A monthly or yearly
 * repeat keeps the series start's day of the month. In a shorter month it uses that month's last day.
 */
function occursOnDay(repeat: Repeat, anchorDayOfMonth: number, anchorMonth: number, day: number): boolean {
  switch (repeat.kind) {
    case "daily":
      return true;
    case "weekdays":
      return repeat.days.includes(weekdayOf(day));
    case "weekly":
      return weekdayOf(day) === repeat.day;
    case "monthly":
      return dayOfMonth(day) === Math.min(anchorDayOfMonth, daysInMonthOf(day));
    case "yearly":
      return monthOf(day) === anchorMonth && dayOfMonth(day) === Math.min(anchorDayOfMonth, daysInMonthOf(day));
    case "none":
    case "afterDone":
      return false;
  }
}

/** The first due time of the repeat: `seriesStartMs` when set, otherwise the current due time. */
function seriesStart(reminder: Reminder): number {
  return reminder.seriesStartMs ?? reminder.dueAtMs;
}

/** The next occurrence of a calendar repeat, strictly after `afterMs`. Occurrences start at the series start. */
function nextCalendarOccurrence(reminder: Reminder, afterMs: number, tz: string): number | null {
  const anchor = toWall(seriesStart(reminder), tz);
  const after = toWall(afterMs, tz);
  const anchorDayOfMonth = dayOfMonth(anchor);
  const anchorMonth = monthOf(anchor);
  const timeOfDay = msOfDay(anchor);
  // No occurrence starts before the anchor or before `after`, so the scan starts at the later of the two.
  const firstDay = dayStart(Math.max(anchor, after));
  for (let i = 0; i <= MAX_SCAN_DAYS; i++) {
    const day = firstDay + i * DAY_MS;
    if (!occursOnDay(reminder.repeat, anchorDayOfMonth, anchorMonth, day)) continue;
    const candidate = day + timeOfDay;
    if (candidate >= anchor && candidate > after) return fromWall(candidate, tz);
  }
  return null;
}

/** The due time of an afterDone repeat, counted from a completion at `afterMs`. */
function nextAfterDone(reminder: Reminder, afterMs: number, everyDays: number, tz: string): number {
  const timeOfDay = msOfDay(toWall(seriesStart(reminder), tz));
  return fromWall(dayStart(toWall(afterMs, tz)) + clampDays(everyDays) * DAY_MS + timeOfDay, tz);
}

/**
 * The next due time strictly after `afterMs`, in UTC milliseconds, or null when there is none.
 * - none: its due time while that is still ahead. Null once it has passed.
 * - daily, weekdays, weekly, monthly, yearly: the next local day that matches the rule, at the local
 *   time of day of the series start (the first due time). That first due time is the first occurrence.
 *   A monthly repeat on the 31st lands on the last day of shorter months, and a yearly repeat on 29
 *   February lands on 28 February in non-leap years. Null when the rule never matches, such as an empty
 *   weekday list.
 * - afterDone: `everyDays` calendar days after `afterMs`, read as the completion time, at the local time
 *   of the series start.
 */
export function nextOccurrence(reminder: Reminder, afterMs: number, tz: string): number | null {
  const repeat = reminder.repeat;
  switch (repeat.kind) {
    case "none":
      return reminder.dueAtMs > afterMs ? reminder.dueAtMs : null;
    case "afterDone":
      return nextAfterDone(reminder, afterMs, repeat.everyDays, tz);
    case "daily":
    case "weekdays":
    case "weekly":
    case "monthly":
    case "yearly":
      return nextCalendarOccurrence(reminder, afterMs, tz);
  }
}

/**
 * Completes one occurrence and moves a repeating reminder on to its next due time.
 * - none: status "done", due time unchanged.
 * - afterDone: due again `everyDays` days after `nowMs`.
 * - other repeats: due at the next occurrence after the later of `nowMs` and the current due time, so
 *   completing early does not leave the same occurrence due. Status stays "open". If the rule has no
 *   next occurrence, status becomes "done".
 * The first completion records `seriesStartMs`, so a monthly or yearly repeat keeps its day after a
 * month-end clamp.
 */
export function completeReminder(reminder: Reminder, nowMs: number, tz: string): Reminder {
  if (reminder.repeat.kind === "none") return { ...reminder, status: "done" };
  const from = reminder.repeat.kind === "afterDone" ? nowMs : Math.max(nowMs, reminder.dueAtMs);
  const next = nextOccurrence(reminder, from, tz);
  if (next === null) return { ...reminder, status: "done" };
  return { ...reminder, dueAtMs: next, status: "open", seriesStartMs: seriesStart(reminder) };
}

type QuietRange = { start: number; end: number };

/** The quiet window in minutes after midnight. Null when there are none: not given, invalid, or start equal to end. */
function quietRange(quiet: QuietHours | null): QuietRange | null {
  if (quiet === null) return null;
  const start = parseTimeToMinutes(quiet.start);
  const end = parseTimeToMinutes(quiet.end);
  if (start === null || end === null || start === end) return null;
  return { start, end };
}

/** True when the local time of `ms` is inside the range. The start is included and the end is not. */
function insideRange(ms: number, range: QuietRange, tz: string): boolean {
  const minute = Math.floor(msOfDay(toWall(ms, tz)) / MINUTE_MS);
  return range.start < range.end
    ? minute >= range.start && minute < range.end
    : minute >= range.start || minute < range.end;
}

/** True when `ms` falls inside the quiet hours in `tz`. Nothing is sent then. */
export function isInQuietHours(ms: number, quiet: QuietHours | null, tz: string): boolean {
  const range = quietRange(quiet);
  return range !== null && insideRange(ms, range, tz);
}

/**
 * Moves a time inside quiet hours to the end of the quiet window, on the correct day. For 22:00 to
 * 07:00, 23:00 becomes 07:00 the next morning, and 02:00 becomes 07:00 the same morning. Times outside
 * the window come back unchanged, and so does every time when `quiet` is null or invalid.
 */
export function applyQuietHours(ms: number, quiet: QuietHours | null, tz: string): number {
  const range = quietRange(quiet);
  if (range === null || !insideRange(ms, range, tz)) return ms;
  const wall = toWall(ms, tz);
  const endToday = dayStart(wall) + range.end * MINUTE_MS;
  return fromWall(endToday > wall ? endToday : endToday + DAY_MS, tz);
}

/**
 * When a snoozed reminder should come back, in UTC milliseconds, with quiet hours applied.
 * - "10m" and "1h": 10 or 60 minutes from now.
 * - "tonight": 21:00 today, or 21:00 tomorrow if that time has already passed (or is now).
 * - "tomorrow": 09:00 tomorrow.
 */
export function snoozeTarget(nowMs: number, option: SnoozeOption, tz: string, quiet: QuietHours | null): number {
  const wallNow = toWall(nowMs, tz);
  const today = dayStart(wallNow);
  switch (option) {
    case "10m":
      return applyQuietHours(nowMs + 10 * MINUTE_MS, quiet, tz);
    case "1h":
      return applyQuietHours(nowMs + 60 * MINUTE_MS, quiet, tz);
    case "tonight": {
      const evening = today + TONIGHT_MINUTES * MINUTE_MS;
      return applyQuietHours(fromWall(evening > wallNow ? evening : evening + DAY_MS, tz), quiet, tz);
    }
    case "tomorrow":
      return applyQuietHours(fromWall(today + DAY_MS + TOMORROW_MINUTES * MINUTE_MS, tz), quiet, tz);
  }
}

/** The key that records one occurrence in the sent log: the reminder id and its due time. */
export function occurrenceKey(reminderId: string, dueAtMs: number): string {
  return `${reminderId}:${dueAtMs}`;
}

/**
 * The occurrences to send now. The caller sends each one, records its `key` in the sent log, and passes
 * that log back in on the next tick. A reminder is returned when all of these hold:
 * - it is open and not paused, and its key is not in `sentKeys`;
 * - its delivery time has come. That is its due time, or the end of quiet hours when the due time falls
 *   inside them. A reminder due overnight therefore waits for the next tick after the quiet window ends;
 * - now is less than SEND_WINDOW_MS after that delivery time. After the window it is not sent, and
 *   `missedReminders` shows it instead;
 * - now is outside quiet hours. Nothing is sent during quiet hours.
 * The returned `dueAtMs` is the reminder's own due time, not the deferred one. The key is built from it,
 * so it matches the key that `missedReminders` checks. A key appears at most once in each result. The
 * result is sorted by due time, then by id.
 */
export function dueToSend(
  reminders: readonly Reminder[],
  nowMs: number,
  sentKeys: ReadonlySet<string>,
  tz: string,
  quiet: QuietHours | null,
): DueItem[] {
  if (isInQuietHours(nowMs, quiet, tz)) return [];
  const seen = new Set<string>();
  const items: DueItem[] = [];
  for (const reminder of reminders) {
    if (reminder.status !== "open" || reminder.paused) continue;
    const key = occurrenceKey(reminder.id, reminder.dueAtMs);
    if (sentKeys.has(key) || seen.has(key)) continue;
    const deliverAt = applyQuietHours(reminder.dueAtMs, quiet, tz);
    const inWindow = nowMs >= deliverAt && nowMs < deliverAt + SEND_WINDOW_MS;
    if (!inWindow) continue;
    seen.add(key);
    items.push({ reminderId: reminder.id, dueAtMs: reminder.dueAtMs, key });
  }
  return items.sort((a, b) => a.dueAtMs - b.dueAtMs || compareText(a.reminderId, b.reminderId));
}

/**
 * Open reminders whose due time is more than `graceMs` in the past and which have no sent record for
 * that due time. The app shows these as missed. Paused reminders are never missed. Quiet hours are not
 * considered here, so a reminder due overnight shows as missed until it is sent. Sorted by due time.
 * The input is not changed.
 */
export function missedReminders(
  reminders: readonly Reminder[],
  nowMs: number,
  sentKeys: ReadonlySet<string>,
  graceMs: number,
): Reminder[] {
  const grace = Math.max(0, graceMs); // a negative grace must not mark future reminders as missed
  return reminders
    .filter(
      (r) =>
        r.status === "open" &&
        !r.paused &&
        nowMs - r.dueAtMs > grace &&
        !sentKeys.has(occurrenceKey(r.id, r.dueAtMs)),
    )
    .sort((a, b) => a.dueAtMs - b.dueAtMs);
}
