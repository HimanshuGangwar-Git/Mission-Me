// Calendar recurrence rules: which occurrences of an event fall in a time window, and how an
// edit to one occurrence is split into writes. Pure logic. Nothing here touches a database.
//
// Times are ISO strings ending in Z (UTC). Dates are read in the timezone passed in, which the
// app defaults to Asia/Kolkata. The machine's own timezone is never used.
// Weeks start on Monday: weekday 0 = Monday ... 6 = Sunday.

export type RepeatKind = "daily" | "weekly" | "monthly" | "yearly";

export type Repeat = {
  kind: RepeatKind;
  /** Every N days, weeks, months or years. 1 to 366. */
  interval: number;
  /** Only for weekly. 0 = Monday ... 6 = Sunday. */
  weekdays?: number[];
};

export type CalEvent = {
  id: string;
  title: string;
  /** UTC ISO string. For an all-day event this is the UTC instant of local midnight. */
  startsAt: string;
  /** UTC ISO string, or null. For an all-day event, local midnight after the last day (exclusive), as in ICS. */
  endsAt: string | null;
  allDay: boolean;
  repeat: Repeat | null;
  /** UTC ISO string. Occurrences that start after this instant are not shown (the last day is included). */
  until: string | null;
};

export type Occurrence = {
  eventId: string;
  /** UTC ISO string of this occurrence's start. */
  startsAt: string;
  /** UTC ISO string of this occurrence's end, or null. Multi-day events keep their length. */
  endsAt: string | null;
  /** UTC ISO string of the series' own start, so an edit can find the right occurrence. */
  recurrenceStart: string;
};

/** The default timezone for the app. Always passed in explicitly where it matters. */
export const DEFAULT_TIMEZONE = "Asia/Kolkata";

const MS_PER_DAY = 86_400_000;
const MAX_INTERVAL = 366;
const MAX_EXPANSIONS = 100_000;

/** A calendar date as year, month (1 to 12) and day. */
type DateParts = { year: number; month: number; day: number };

/** Formatter cache, keyed by timezone. Building one is slow, so it is reused. */
const formatterCache = new Map<string, Intl.DateTimeFormat>();

/** Returns the reusable formatter for a timezone. Throws RangeError for an unknown zone, as Intl does. */
function formatterFor(tz: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatterCache.set(tz, fmt);
  }
  return fmt;
}

/** Reads the wall-clock fields of a UTC instant in a timezone. */
function wallClock(ms: number, tz: string): { date: DateParts; seconds: number } {
  const parts: Record<string, string> = {};
  for (const p of formatterFor(tz).formatToParts(new Date(ms))) parts[p.type] = p.value;
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  const second = Number(parts.second);
  return {
    date: { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) },
    seconds: hour * 3600 + minute * 60 + second,
  };
}

/** The timezone's offset from UTC at an instant, in milliseconds (east is positive). */
function offsetAt(ms: number, tz: string): number {
  const { date, seconds } = wallClock(ms, tz);
  const asUtc = Date.UTC(date.year, date.month - 1, date.day) + seconds * 1000;
  // Whole seconds only: the instant is truncated to the second, so the difference is exact.
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** The local calendar date of a UTC instant in a timezone, as "YYYY-MM-DD". */
export function localDateKey(iso: string, tz: string): string {
  const { year, month, day } = wallClock(Date.parse(iso), tz).date;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The UTC ISO string for a local wall-clock time: a "YYYY-MM-DD" date and seconds after midnight, in a timezone. */
export function localTimeToIso(dateKey: string, secondsOfDay: number, tz: string): string {
  const [year, month, day] = dateKey.split("-").map(Number) as [number, number, number];
  return isoOf(localToUtcMs({ year, month, day }, secondsOfDay, tz));
}

/** True for a leap year in the Gregorian calendar. */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Days in a month (month is 1 to 12). */
function daysInMonthOf(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Adds whole days to a date. Uses UTC arithmetic, so it never depends on the machine's timezone. */
function addCalendarDays(date: DateParts, days: number): DateParts {
  const d = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** Whole calendar days from `a` to `b`. Negative when `b` is earlier. */
function dayCount(a: DateParts, b: DateParts): number {
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / MS_PER_DAY);
}

/** Weekday of a date, 0 = Monday ... 6 = Sunday. */
function weekdayOf(date: DateParts): number {
  const js = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay(); // 0 = Sunday
  return (js + 6) % 7;
}

/**
 * Converts a local wall-clock date and time in a timezone to a UTC instant.
 * Around a daylight-saving gap the result is the first valid instant; Asia/Kolkata has no DST.
 */
function localToUtcMs(date: DateParts, secondsOfDay: number, tz: string): number {
  const naive = Date.UTC(date.year, date.month - 1, date.day) + secondsOfDay * 1000;
  let guess = naive - offsetAt(naive, tz);
  // Correct once more, in case the offset changes between the guess and the real instant.
  guess = naive - offsetAt(guess, tz);
  return guess;
}

/** The local start time of day, in seconds, of a UTC instant in a timezone. */
function secondsOfDayAt(iso: string, tz: string): number {
  return wallClock(Date.parse(iso), tz).seconds;
}

/**
 * Returns the problem with a repeat rule, or null when it is valid.
 * Interval must be a whole number from 1 to 366. Weekdays are only allowed for weekly rules.
 */
export function isRepeatValid(repeat: Repeat): string | null {
  if (!Number.isInteger(repeat.interval) || repeat.interval < 1 || repeat.interval > MAX_INTERVAL) {
    return `Repeat interval must be a whole number from 1 to ${MAX_INTERVAL}.`;
  }
  if (repeat.weekdays !== undefined) {
    if (repeat.kind !== "weekly") return "Only a weekly repeat can choose weekdays.";
    if (repeat.weekdays.length === 0) return "A weekly repeat needs at least one weekday.";
    const seen = new Set<number>();
    for (const day of repeat.weekdays) {
      if (!Number.isInteger(day) || day < 0 || day > 6) return "Weekdays must be 0 (Monday) to 6 (Sunday).";
      if (seen.has(day)) return "Each weekday can be listed only once.";
      seen.add(day);
    }
  }
  return null;
}

/** A length: whole days for an all-day event, or milliseconds for a timed one. */
type Span = { kind: "days"; days: number } | { kind: "ms"; ms: number };

/** Formats a UTC millisecond value as an ISO string ending in Z. */
function isoOf(ms: number): string {
  return new Date(ms).toISOString();
}

/** As isoOf, but null stays null (an open end). */
function optIso(ms: number | null): string | null {
  return ms === null ? null : isoOf(ms);
}

/** The local date parts of a UTC instant in a timezone. */
function localDateOf(ms: number, tz: string): DateParts {
  return wallClock(ms, tz).date;
}

/** The length between a start and an optional end. All-day lengths count whole days (at least 1). */
function spanBetween(startMs: number, endMs: number | null, allDay: boolean, tz: string): Span | null {
  if (endMs === null) return null;
  if (allDay) {
    return { kind: "days", days: Math.max(1, dayCount(localDateOf(startMs, tz), localDateOf(endMs, tz))) };
  }
  return { kind: "ms", ms: Math.max(0, endMs - startMs) };
}

/** The stored length of an event. */
function spanOf(event: CalEvent, tz: string): Span | null {
  const endMs = event.endsAt === null ? null : Date.parse(event.endsAt);
  return spanBetween(Date.parse(event.startsAt), endMs, event.allDay, tz);
}

/** The end of an occurrence that starts at `startMs`, keeping the same length. */
function endFor(startMs: number, span: Span | null, tz: string): number | null {
  if (span === null) return null;
  if (span.kind === "ms") return startMs + span.ms;
  return localToUtcMs(addCalendarDays(localDateOf(startMs, tz), span.days), 0, tz);
}

/** An all-day start is local midnight of its date. A timed start is kept as it is. */
function normalizeStart(ms: number, allDay: boolean, tz: string): number {
  return allDay ? localToUtcMs(localDateOf(ms, tz), 0, tz) : ms;
}

/**
 * Local start dates of a repeating series, in order, from the first date on or after `low`.
 * The series' own start is always the first occurrence, even when it is not one of the chosen weekdays.
 */
function* repeatDates(start: DateParts, repeat: Repeat, low: DateParts): Generator<DateParts, void, undefined> {
  const step = repeat.interval;
  if (repeat.kind === "daily") {
    for (let k = Math.max(0, Math.floor(dayCount(start, low) / step)); ; k++) {
      yield addCalendarDays(start, k * step);
    }
  }
  if (repeat.kind === "weekly") {
    const days = [...(repeat.weekdays ?? [weekdayOf(start)])].sort((a, b) => a - b);
    const firstMonday = addCalendarDays(start, -weekdayOf(start));
    yield start;
    for (let w = Math.max(0, Math.floor(dayCount(firstMonday, low) / (7 * step))); ; w++) {
      const monday = addCalendarDays(firstMonday, 7 * step * w);
      for (const d of days) {
        const date = addCalendarDays(monday, d);
        if (dayCount(start, date) > 0) yield date;
      }
    }
  }
  if (repeat.kind === "monthly") {
    const firstIndex = start.year * 12 + start.month - 1;
    const lowIndex = low.year * 12 + low.month - 1;
    for (let m = Math.max(0, Math.floor((lowIndex - firstIndex) / step)); ; m++) {
      const index = firstIndex + m * step;
      const year = Math.floor(index / 12);
      const month = (index % 12) + 1;
      // Short months use their last day: a 31st becomes the 28th or 30th.
      yield { year, month, day: Math.min(start.day, daysInMonthOf(year, month)) };
    }
  }
  for (let k = Math.max(0, Math.floor((low.year - start.year) / step)); ; k++) {
    const year = start.year + k * step;
    // 29 February falls on 28 February in years without one.
    yield { year, month: start.month, day: Math.min(start.day, daysInMonthOf(year, start.month)) };
  }
}

/**
 * The occurrences of an event that overlap the window [fromIso, toIso), in start order.
 * A repeating event is expanded only as far as the window needs. No occurrence starts after `until`
 * (the until instant itself is included). `until` is ignored for an event that does not repeat.
 * All-day events are compared by local calendar date. `tz` is the IANA timezone, for example "Asia/Kolkata".
 * @param limit the most occurrences to return.
 */
export function occurrencesBetween(
  event: CalEvent,
  fromIso: string,
  toIso: string,
  tz: string,
  limit = 1000,
): Occurrence[] {
  const fromMs = Date.parse(fromIso);
  const toMs = Date.parse(toIso);
  const startMs = Date.parse(event.startsAt);
  const untilMs = event.repeat && event.until !== null ? Date.parse(event.until) : Infinity;
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || !Number.isFinite(startMs)) return [];
  if (event.repeat && isRepeatValid(event.repeat) !== null) return [];
  if (Number.isNaN(untilMs) || toMs <= fromMs || limit <= 0) return [];

  const span = spanOf(event, tz);
  const start = localDateOf(startMs, tz);
  const time = event.allDay ? 0 : secondsOfDayAt(event.startsAt, tz);
  const wFirst = localDateOf(fromMs, tz);
  const wLast = localDateOf(toMs - 1, tz);
  const lengthMs = span?.kind === "ms" ? span.ms : 0;
  const lengthDays = span?.kind === "days" ? span.days : 1;
  // Earliest start date that could still overlap the window, with one day of margin.
  const low = event.allDay
    ? addCalendarDays(wFirst, -(lengthDays + 1))
    : addCalendarDays(localDateOf(fromMs - lengthMs, tz), -1);
  const dates: Iterable<DateParts> = event.repeat ? repeatDates(start, event.repeat, low) : [start];

  const out: Occurrence[] = [];
  let checked = 0;
  for (const date of dates) {
    checked++;
    if (checked > MAX_EXPANSIONS) break;
    const occStart = localToUtcMs(date, time, tz);
    if (occStart > untilMs || occStart >= toMs) break;
    const occEnd = endFor(occStart, span, tz);
    const overlaps = event.allDay
      ? dayCount(date, wLast) >= 0 && dayCount(date, wFirst) < lengthDays
      : occEnd !== null && occEnd > occStart
        ? occEnd > fromMs
        : occStart >= fromMs;
    if (!overlaps) continue;
    out.push({
      eventId: event.id,
      startsAt: isoOf(occStart),
      endsAt: occEnd === null ? null : isoOf(occEnd),
      recurrenceStart: event.startsAt,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** The UTC millisecond value of an occurrence that starts at `occurrenceStartIso`, or null if there is none. */
function findOccurrence(event: CalEvent, occurrenceStartIso: string, tz: string): number | null {
  const wanted = Date.parse(occurrenceStartIso);
  if (!Number.isFinite(wanted)) return null;
  const found = occurrencesBetween(event, isoOf(wanted), isoOf(wanted + 1), tz).some(
    (o) => Date.parse(o.startsAt) === wanted,
  );
  return found ? wanted : null;
}

/** The end span for an edit. An end in the patch is measured from the new start. Otherwise the base length is kept. */
function patchSpan(
  endPatch: string | null | undefined,
  startMs: number,
  base: CalEvent,
  allDay: boolean,
  tz: string,
): Span | null {
  if (endPatch === null) return null;
  if (endPatch !== undefined) return spanBetween(startMs, Date.parse(endPatch), allDay, tz);
  if (allDay === base.allDay) return spanOf(base, tz);
  return allDay ? { kind: "days", days: 1 } : null;
}

/** The first problem with a patch, or null when the patch can be applied. */
function patchProblem(patch: EventPatch): string | null {
  if (patch.startsAt !== undefined && !Number.isFinite(Date.parse(patch.startsAt))) {
    return "The start time is not a valid date.";
  }
  if (typeof patch.endsAt === "string" && !Number.isFinite(Date.parse(patch.endsAt))) {
    return "The end time is not a valid date.";
  }
  return patch.repeat ? isRepeatValid(patch.repeat) : null;
}

/** Fields an edit may change. A field left out keeps its current value. */
export type EventPatch = Partial<Pick<CalEvent, "title" | "startsAt" | "endsAt" | "allDay" | "repeat">>;

/** How far an edit reaches: this occurrence, this one and every later one, or the whole series. */
export type EditScope = "this" | "thisAndLater" | "all";

/** An event before it has an id. The caller gives it an id when it is saved. */
export type NewEvent = Omit<CalEvent, "id">;

/** Removes one occurrence from its series. */
export type OccurrenceException = { kind: "skip"; eventId: string; occurrenceStartsAt: string };

/**
 * What an edit should write. Nothing is saved by this module.
 * - "this": add `exception` to the series, and save `override` as a one-off event.
 * - "thisAndLater": set `until` on the original, and save `successor` as a new series.
 * - "all": replace the base event with `patched`, which keeps its id.
 */
export type SeriesEditResult =
  | { ok: false; reason: string }
  | { ok: true; scope: "this"; exception: OccurrenceException; override: NewEvent }
  | { ok: true; scope: "thisAndLater"; truncate: { eventId: string; until: string }; successor: NewEvent }
  | { ok: true; scope: "all"; patched: CalEvent };

/**
 * Works out what an edit to one occurrence of a series should write. Nothing is saved here.
 * - "this" refuses a repeat change, because the override is a single occurrence.
 * - "thisAndLater" stops the original at the end of the previous local day. The new series keeps the original `until`.
 * - "all" moves the base start by the amount the occurrence moved, so a date change shifts the whole series.
 * An edit to a non-repeating event is allowed only with scope "all".
 */
export function applySeriesEdit(
  event: CalEvent,
  occurrenceStartIso: string,
  scope: EditScope,
  patch: EventPatch,
  tz: string,
): SeriesEditResult {
  const occStart = findOccurrence(event, occurrenceStartIso, tz);
  if (occStart === null) return { ok: false, reason: "That time is not an occurrence of this event." };
  if (event.repeat === null && scope !== "all") {
    return { ok: false, reason: "This event does not repeat. Edit the event itself." };
  }
  if (scope === "this" && patch.repeat !== undefined) {
    return { ok: false, reason: "A single occurrence cannot change its repeat." };
  }
  const problem = patchProblem(patch);
  if (problem) return { ok: false, reason: problem };

  const allDay = patch.allDay ?? event.allDay;
  const requestedStart = patch.startsAt !== undefined ? Date.parse(patch.startsAt) : occStart;
  const repeat = patch.repeat !== undefined ? patch.repeat : event.repeat;
  const title = patch.title ?? event.title;
  const span = patchSpan(patch.endsAt, requestedStart, event, allDay, tz);

  if (scope === "all") {
    const baseStart = normalizeStart(Date.parse(event.startsAt) + (requestedStart - occStart), allDay, tz);
    const patched: CalEvent = {
      ...event,
      title,
      startsAt: isoOf(baseStart),
      endsAt: optIso(endFor(baseStart, span, tz)),
      allDay,
      repeat,
      until: repeat ? event.until : null,
    };
    return { ok: true, scope, patched };
  }

  const start = normalizeStart(requestedStart, allDay, tz);
  const end = optIso(endFor(start, span, tz));
  if (scope === "this") {
    const override: NewEvent = { title, startsAt: isoOf(start), endsAt: end, allDay, repeat: null, until: null };
    return { ok: true, scope, exception: { kind: "skip", eventId: event.id, occurrenceStartsAt: isoOf(occStart) }, override };
  }

  const previousDayEnd = localToUtcMs(localDateOf(occStart, tz), 0, tz) - 1;
  const until = repeat ? event.until : null;
  const successor: NewEvent = { title, startsAt: isoOf(start), endsAt: end, allDay, repeat, until };
  return { ok: true, scope, truncate: { eventId: event.id, until: isoOf(previousDayEnd) }, successor };
}
