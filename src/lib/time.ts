// Day and time helpers. "Today" is decided in the user's timezone, and the
// day ends at a configurable time (default 03:00), so 1 am belongs to the
// previous day. Dates are plain "YYYY-MM-DD" strings.

export const APP_TIMEZONE = "Asia/Kolkata";
export const DEFAULT_DAY_END = "03:00";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDateKey(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Parses "HH:MM" into minutes after midnight. Returns null if invalid. */
export function parseTimeToMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Returns the calendar date and minutes-after-midnight of `now` in `timezone`. */
export function localParts(now: Date, timezone: string = APP_TIMEZONE) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: hour * 60 + minute,
  };
}

export function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function daysInMonth(dateKey: string): number {
  const [y, m] = dateKey.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** 0 = Monday ... 6 = Sunday (the week starts on Monday). */
export function weekdayMondayFirst(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number) as [number, number, number];
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return (js + 6) % 7;
}

export function dayOfMonth(dateKey: string): number {
  return Number(dateKey.slice(8, 10));
}

/**
 * The app's "today": the calendar date in the user's timezone, shifted back
 * by the day-end time. Work logged at 01:00 counts for the previous day.
 */
export function appToday(
  now: Date,
  dayEnd: string = DEFAULT_DAY_END,
  timezone: string = APP_TIMEZONE,
): string {
  const { date, minutes } = localParts(now, timezone);
  const dayEndMinutes = parseTimeToMinutes(dayEnd) ?? parseTimeToMinutes(DEFAULT_DAY_END)!;
  return minutes < dayEndMinutes ? addDays(date, -1) : date;
}

/** Formats "2027-01-14" as "14 Jan 2027". */
export function formatDate(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number) as [number, number, number];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d} ${months[m - 1]} ${y}`;
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Whole days from `from` to `to`. Negative when `to` is earlier. */
export function diffDays(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = to.split("-").map(Number) as [number, number, number];
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

/** Days since 1970-01-01. It rises by one each day, so it can pick a different item each day. */
export function dayNumber(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** "2027-01" for a date key. */
export function monthKeyOf(dateKey: string): string {
  return dateKey.slice(0, 7);
}

export function yearOf(dateKey: string): number {
  return Number(dateKey.slice(0, 4));
}

/** Moves a "YYYY-MM" key by whole months. */
export function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number) as [number, number];
  const total = y * 12 + (m - 1) + delta;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12 + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** The first and last date of a "YYYY-MM" month. */
export function monthRange(monthKey: string): { from: string; to: string } {
  const from = `${monthKey}-01`;
  return { from, to: `${monthKey}-${String(daysInMonth(from)).padStart(2, "0")}` };
}

/** "January 2027" for a "YYYY-MM" key. */
export function formatMonth(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number) as [number, number];
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/**
 * A date and a wall-clock time in the app's zone, as a UTC timestamp for storage. The app zone is Asia/Kolkata,
 * which has no daylight saving, so its offset is a fixed +05:30.
 */
export function localToUtcIso(dateKey: string, time: string): string {
  const [year, month, day] = dateKey.split("-").map(Number) as [number, number, number];
  const [hours, minutes] = time.split(":").map(Number) as [number, number];
  const KOLKATA_OFFSET_MINUTES = 330;
  return new Date(Date.UTC(year, month - 1, day, hours, minutes) - KOLKATA_OFFSET_MINUTES * 60_000).toISOString();
}

export function inRange(dateKey: string | null | undefined, from: string, to: string): boolean {
  return typeof dateKey === "string" && dateKey >= from && dateKey <= to;
}
