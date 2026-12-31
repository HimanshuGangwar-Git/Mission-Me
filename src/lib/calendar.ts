// Calendar helpers for the day, week and month views, and for drag-and-drop time blocking.
// Pure logic: dates are "YYYY-MM-DD" keys in the app's timezone, and times are minutes after midnight.

import { addDays, daysInMonth, weekdayMondayFirst } from "./time";

/** The time a block snaps to when dragged. */
export const SNAP_MINUTES = 15;

/** Monday to Sunday of the week containing `dateKey`. */
export function weekDates(dateKey: string): string[] {
  const monday = addDays(dateKey, -weekdayMondayFirst(dateKey));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/**
 * The cells of a month view: whole weeks from Monday, including days from the previous and next month.
 * Each cell says whether it belongs to the month shown.
 */
export function monthCells(dateKey: string): Array<{ date: string; inMonth: boolean }> {
  const monthPrefix = dateKey.slice(0, 7);
  const firstOfMonth = `${monthPrefix}-01`;
  const lastOfMonth = addDays(firstOfMonth, daysInMonth(dateKey) - 1);
  const start = addDays(firstOfMonth, -weekdayMondayFirst(firstOfMonth));
  const end = addDays(lastOfMonth, 6 - weekdayMondayFirst(lastOfMonth));

  const cells: Array<{ date: string; inMonth: boolean }> = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    cells.push({ date, inMonth: date.startsWith(monthPrefix) });
  }
  return cells;
}

/** Snaps minutes to the nearest step, and keeps them within the day. */
export function snapMinutes(minutes: number, step: number = SNAP_MINUTES, dayStart = 0, dayEnd = 1440): number {
  const snapped = Math.round(minutes / step) * step;
  return Math.min(Math.max(snapped, dayStart), dayEnd);
}

/** Minutes moved by a drag of `deltaPixels`, given how many pixels one minute takes on screen. */
export function minutesFromDrag(deltaPixels: number, pixelsPerMinute: number): number {
  return deltaPixels / pixelsPerMinute;
}

/** Where a block sits in the day column, as percentages. The block is clipped to the visible day. */
export function blockPosition(
  startMinutes: number,
  durationMinutes: number,
  dayStart: number,
  dayEnd: number,
): { topPercent: number; heightPercent: number } | null {
  const span = dayEnd - dayStart;
  if (span <= 0 || durationMinutes <= 0) return null;
  const start = Math.max(startMinutes, dayStart);
  const end = Math.min(startMinutes + durationMinutes, dayEnd);
  if (end <= start) return null;
  return {
    topPercent: ((start - dayStart) / span) * 100,
    heightPercent: ((end - start) / span) * 100,
  };
}

/** True when two time blocks overlap. Touching blocks (one ends where the other starts) do not overlap. */
export function blocksOverlap(aStart: number, aDuration: number, bStart: number, bDuration: number): boolean {
  return aStart < bStart + bDuration && bStart < aStart + aDuration;
}

/** Pairs of block ids that overlap, so the calendar can warn about clashes. */
export function overlappingPairs(
  blocks: Array<{ id: string; start: number; duration: number }>,
): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      const a = blocks[i];
      const b = blocks[j];
      if (a && b && blocksOverlap(a.start, a.duration, b.start, b.duration)) pairs.push([a.id, b.id]);
    }
  }
  return pairs;
}
