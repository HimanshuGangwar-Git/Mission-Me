// Pure helpers for the calendar screen: which dates a view shows, how the anchor moves, what the keyboard
// cursor does, and how time blocks sit side by side. No React, no database.
// Dates are "YYYY-MM-DD" keys in the app's timezone. Weeks start on Monday.

import { MINUTES_PER_DAY } from "./calendarTime";
import { blocksOverlap, monthCells, snapMinutes, weekDates } from "./calendar";
import { addDays, daysInMonth, formatDate, formatMonth, weekdayMondayFirst } from "./time";
import { formatDayTitle } from "./dayBlocks";

export type CalendarView = "month" | "week" | "day";

export const CALENDAR_VIEWS: readonly CalendarView[] = ["month", "week", "day"];

export const VIEW_LABEL: Record<CalendarView, string> = { month: "Month", week: "Week", day: "Day" };

/** Pixels per hour in the time grids. One 15-minute slot is a quarter of this. */
export const PX_PER_HOUR = 60;

/** The time grid's slot: dragging and the keyboard move in steps of this many minutes. */
export const SLOT_MINUTES = 15;

/** The range of dates a view reads, both ends included. For the month view it covers whole weeks. */
export type ViewRange = { from: string; to: string };

/** The Monday of the week that holds a date. */
export function weekStartOf(dateKey: string): string {
  return addDays(dateKey, -weekdayMondayFirst(dateKey));
}

/** The date range a view reads from the database. The month view includes the neighbouring months' days in its grid. */
export function viewRange(view: CalendarView, anchor: string): ViewRange {
  if (view === "day") return { from: anchor, to: anchor };
  if (view === "week") {
    const start = weekStartOf(anchor);
    return { from: start, to: addDays(start, 6) };
  }
  const cells = monthCells(anchor);
  return { from: cells[0]?.date ?? anchor, to: cells[cells.length - 1]?.date ?? anchor };
}

/** The dates drawn by a view, in order. Week and day are the time grids; month is the grid of cells. */
export function daysOfView(view: CalendarView, anchor: string): string[] {
  if (view === "day") return [anchor];
  if (view === "week") return weekDates(anchor);
  return monthCells(anchor).map((cell) => cell.date);
}

/** Moves the anchor by whole steps of the view: days, weeks, or months (keeping the day number, or the month's last day). */
export function shiftAnchor(view: CalendarView, anchor: string, steps: number): string {
  if (view === "day") return addDays(anchor, steps);
  if (view === "week") return addDays(anchor, 7 * steps);
  return shiftMonthKeepingDay(anchor, steps);
}

function shiftMonthKeepingDay(dateKey: string, months: number): string {
  const [year, month, day] = dateKey.split("-").map(Number) as [number, number, number];
  const index = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (((index % 12) + 12) % 12) + 1;
  const monthStart = `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-01`;
  const last = daysInMonth(monthStart);
  return `${monthStart.slice(0, 8)}${String(Math.min(day, last)).padStart(2, "0")}`;
}

/** The heading for a view: "January 2027", "4 to 10 January 2027", or "Friday 1 January 2027". */
export function viewTitle(view: CalendarView, anchor: string): string {
  if (view === "month") return formatMonth(anchor.slice(0, 7));
  if (view === "day") return `${formatDayTitle(anchor)} ${anchor.slice(0, 4)}`;
  const start = weekStartOf(anchor);
  const end = addDays(start, 6);
  const [sy, sm, sd] = start.split("-").map(Number) as [number, number, number];
  const [ey, em, ed] = end.split("-").map(Number) as [number, number, number];
  if (sy === ey && sm === em) return `${sd} to ${ed} ${formatMonth(end.slice(0, 7))}`;
  return `${formatDate(start)} to ${formatDate(end)}`;
}

/** The keyboard cursor on a time grid: a date and a minute of that day. */
export type Cursor = { date: string; minutes: number };

export type ArrowKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

/**
 * Arrow keys on a time grid: left and right move by a day, up and down by one slot.
 * Moving past the start or end of a day wraps to the neighbouring day.
 */
export function moveCursor(cursor: Cursor, key: ArrowKey, slot: number = SLOT_MINUTES): Cursor {
  if (key === "ArrowLeft") return { date: addDays(cursor.date, -1), minutes: cursor.minutes };
  if (key === "ArrowRight") return { date: addDays(cursor.date, 1), minutes: cursor.minutes };
  const next = cursor.minutes + (key === "ArrowUp" ? -slot : slot);
  if (next < 0) return { date: addDays(cursor.date, -1), minutes: MINUTES_PER_DAY - slot };
  if (next >= MINUTES_PER_DAY) return { date: addDays(cursor.date, 1), minutes: 0 };
  return { date: cursor.date, minutes: next };
}

/** The month grid's keys: left and right move a day, up and down move a week. */
export function moveDate(dateKey: string, key: ArrowKey): string {
  if (key === "ArrowLeft") return addDays(dateKey, -1);
  if (key === "ArrowRight") return addDays(dateKey, 1);
  return addDays(dateKey, key === "ArrowUp" ? -7 : 7);
}

/** Minutes moved by a pointer drag of `deltaPx` pixels, snapped to the slot size. */
export function dragMinutes(deltaPx: number): number {
  return snapMinutes(deltaPx / (PX_PER_HOUR / 60), SLOT_MINUTES, -MINUTES_PER_DAY, MINUTES_PER_DAY);
}

/** Which column a pointer is over, from 0 to count - 1. Used to move a block to another day. */
export function columnAt(x: number, left: number, width: number, count: number): number {
  if (count <= 0 || width <= 0) return 0;
  const index = Math.floor((x - left) / (width / count));
  return Math.min(Math.max(index, 0), count - 1);
}

export type Lane = { lane: number; lanes: number };

/**
 * Places blocks that overlap in time side by side. Each block gets its lane (0 first) and the number of lanes in its
 * overlapping group, so the block takes 1/lanes of the column. Blocks that only touch do not overlap. Zero-length blocks are ignored.
 */
export function layoutLanes<T extends { start: number; end: number }>(blocks: readonly T[]): Array<T & Lane> {
  const sorted = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => block.end > block.start)
    .sort((a, b) => a.block.start - b.block.start || b.block.end - a.block.end || a.index - b.index);
  const placed = new Map<number, Lane>();
  let group: Array<{ index: number; lane: number }> = [];
  let laneEnds: number[] = [];
  let groupEnd = -Infinity;

  const closeGroup = () => {
    for (const item of group) placed.set(item.index, { lane: item.lane, lanes: laneEnds.length });
    group = [];
    laneEnds = [];
    groupEnd = -Infinity;
  };

  for (const { block, index } of sorted) {
    if (block.start >= groupEnd) closeGroup();
    let lane = laneEnds.findIndex((end) => end <= block.start);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(block.end);
    } else {
      laneEnds[lane] = block.end;
    }
    group.push({ index, lane });
    groupEnd = Math.max(groupEnd, block.end);
  }
  closeGroup();

  return blocks.flatMap((block, index) => {
    const lane = placed.get(index);
    return lane ? [{ ...block, ...lane }] : [];
  });
}

/** True when two time blocks overlap, as the calendar's lane layout sees them. */
export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return blocksOverlap(aStart, aEnd - aStart, bStart, bEnd - bStart);
}
