// Converts between what the calendar form shows (a local date and a time) and UTC timestamps.
// The app's timezone is Asia/Kolkata unless the profile says otherwise. Pure: no React, no database.

import { localTimeToIso } from "./calendarRules";
import { addDays, localParts, minutesToTime, parseTimeToMinutes } from "./time";

export const MINUTES_PER_DAY = 1440;

/** A local date and a "HH:MM" time in a timezone, as a UTC timestamp. Null when the time is not valid. */
export function localToUtc(dateKey: string, time: string, tz: string): string | null {
  const minutes = parseTimeToMinutes(time);
  if (minutes === null) return null;
  return localTimeToIso(dateKey, minutes * 60, tz);
}

/** A UTC timestamp read back as the local date and "HH:MM" in the timezone. Minutes are rounded down. */
export function utcToLocal(iso: string, tz: string): { date: string; time: string } {
  const { date, minutes } = localParts(new Date(iso), tz);
  return { date, time: minutesToTime(minutes) };
}

/** The UTC instant of local midnight at the start of a date. */
export function startOfDayUtc(dateKey: string, tz: string): string {
  return localTimeToIso(dateKey, 0, tz);
}

/** The last instant of a local date (one millisecond before the next local midnight). */
export function lastInstantOfDay(dateKey: string, tz: string): string {
  return new Date(Date.parse(startOfDayUtc(addDays(dateKey, 1), tz)) - 1).toISOString();
}

/** Minutes after local midnight of a UTC timestamp, in the timezone. */
export function minutesOfDay(iso: string, tz: string): number {
  return localParts(new Date(iso), tz).minutes;
}
