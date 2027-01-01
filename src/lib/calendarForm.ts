// The event form's model: the draft the person types, the checks on it, and the conversion to UTC values.
// Messages are written for a person: what is wrong and what to type instead. Pure: no React, no database.

import { isRepeatValid, localDateKey, type Repeat, type RepeatKind } from "./calendarRules";
import { lastInstantOfDay, localToUtc, startOfDayUtc, utcToLocal } from "./calendarTime";
import { repeatOf } from "./calendarItems";
import { addDays, isDateKey, minutesToTime, weekdayMondayFirst } from "./time";
import type { CalendarEventRow } from "./types";

/** The repeat choices the form offers. "none" means the event does not repeat. */
export type RepeatChoice = "none" | RepeatKind;

export const REPEAT_OPTIONS: ReadonlyArray<{ value: RepeatChoice; label: string }> = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
  { value: "yearly", label: "Every year" },
];

/** The unit word after "Repeat every N", for each repeat kind. */
export const REPEAT_UNIT: Record<RepeatKind, { one: string; many: string }> = {
  daily: { one: "day", many: "days" },
  weekly: { one: "week", many: "weeks" },
  monthly: { one: "month", many: "months" },
  yearly: { one: "year", many: "years" },
};

/** Reminder choices, in minutes before the start. "" in the form means no reminder. */
export const REMINDER_OPTIONS: ReadonlyArray<{ minutes: number; label: string }> = [
  { minutes: 0, label: "At the time" },
  { minutes: 5, label: "5 minutes before" },
  { minutes: 10, label: "10 minutes before" },
  { minutes: 30, label: "30 minutes before" },
  { minutes: 60, label: "1 hour before" },
  { minutes: 1440, label: "1 day before" },
];

/** What the form shows. Every field is text or a choice, as typed. */
export type Draft = {
  title: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  place: string;
  notes: string;
  /** One of the person's life areas, or "" for none. */
  lifeArea: string;
  repeatKind: RepeatChoice;
  repeatInterval: string;
  /** Weekly repeats only: 0 = Monday ... 6 = Sunday. */
  repeatWeekdays: number[];
  /** The last day of the repeat, as "YYYY-MM-DD", or "" for no end. */
  repeatUntil: string;
  /** Minutes before the start, as text, or "" for no reminder. */
  reminder: string;
};

/** A checked form, ready to become database values. All times are UTC. */
export type EventValue = {
  title: string;
  allDay: boolean;
  /** For an all-day event, local midnight of the first day. */
  startsAt: string;
  /** For an all-day event, local midnight after the last day (exclusive). */
  endsAt: string;
  place: string;
  notes: string;
  lifeArea: string | null;
  repeat: Repeat | null;
  /** The end of the last repeat day, or null for no end. */
  until: string | null;
  reminderMinutes: number | null;
};

/** The field a problem is about, so the form can show the message next to it. */
export type DraftField = keyof Draft;

export type Validation = { ok: true; value: EventValue } | { ok: false; field: DraftField; error: string };

const DEFAULT_DURATION_MINUTES = 60;

/** A blank draft that starts at the given local date and time, and ends an hour later. */
export function draftAt(date: string, time: string): Draft {
  const start = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const endMinutes = start + DEFAULT_DURATION_MINUTES;
  const endsNextDay = endMinutes >= 1440;
  return {
    title: "",
    allDay: false,
    startDate: date,
    startTime: time,
    endDate: endsNextDay ? addDays(date, 1) : date,
    endTime: minutesToTime(endsNextDay ? endMinutes - 1440 : endMinutes),
    place: "",
    notes: "",
    lifeArea: "",
    repeatKind: "none",
    repeatInterval: "1",
    repeatWeekdays: [],
    repeatUntil: "",
    reminder: "",
  };
}

/**
 * The draft for one occurrence of a stored event. For a repeating event, `occurrence` is the occurrence being edited, so
 * the times show that occurrence and not the series' first one. Missing ends get the default length.
 */
export function draftFromEvent(row: CalendarEventRow, occurrence: { startsAt: string; endsAt: string | null }, tz: string): Draft {
  const repeat = repeatOf(row.repeat);
  const start = utcToLocal(occurrence.startsAt, tz);
  const startDate = start.date;
  let startTime = start.time;
  let endDate: string;
  let endTime: string;
  if (row.all_day) {
    startTime = "09:00";
    endDate = occurrence.endsAt ? localDateKey(new Date(Date.parse(occurrence.endsAt) - 1).toISOString(), tz) : startDate;
    endTime = "10:00";
  } else {
    const endIso = occurrence.endsAt ?? new Date(Date.parse(occurrence.startsAt) + DEFAULT_DURATION_MINUTES * 60_000).toISOString();
    const end = utcToLocal(endIso, tz);
    endDate = end.date;
    endTime = end.time;
  }
  return {
    title: row.title,
    allDay: row.all_day,
    startDate,
    startTime,
    endDate,
    endTime,
    place: row.place,
    notes: row.notes,
    lifeArea: row.life_area ?? "",
    repeatKind: repeat ? repeat.kind : "none",
    repeatInterval: repeat ? String(repeat.interval) : "1",
    repeatWeekdays: repeat?.kind === "weekly" ? [...(repeat.weekdays ?? [weekdayMondayFirst(startDate)])] : [],
    repeatUntil: repeat && row.repeat_until ? localDateKey(row.repeat_until, tz) : "",
    reminder: row.reminder_minutes === null ? "" : String(row.reminder_minutes),
  };
}

/** Whether two repeat rules are the same. Used to tell whether a repeat was changed in the form. */
export function sameRepeat(a: Repeat | null, b: Repeat | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind || a.interval !== b.interval) return false;
  const wa = [...(a.weekdays ?? [])].sort((x, y) => x - y).join(",");
  const wb = [...(b.weekdays ?? [])].sort((x, y) => x - y).join(",");
  return wa === wb;
}

function fail(field: DraftField, error: string): Validation {
  return { ok: false, field, error };
}

/** Checks a draft and converts it to UTC values. The first problem found is returned, with the field it belongs to. */
export function validateDraft(draft: Draft, tz: string): Validation {
  const title = draft.title.trim();
  if (!title) return fail("title", "Give it a name, for example Dentist or Team call.");
  if (title.length > 200) return fail("title", "The name is 200 characters at most.");
  const place = draft.place.trim();
  if (place.length > 200) return fail("place", "The place is 200 characters at most.");
  const notes = draft.notes.trim();
  if (notes.length > 2000) return fail("notes", "The notes are 2000 characters at most.");
  if (!isDateKey(draft.startDate)) return fail("startDate", "Pick a start date.");
  if (!isDateKey(draft.endDate)) return fail("endDate", "Pick an end date.");

  let startsAt: string;
  let endsAt: string;
  if (draft.allDay) {
    if (draft.endDate < draft.startDate) return fail("endDate", "The last day must be the same day as the first day, or later.");
    startsAt = startOfDayUtc(draft.startDate, tz);
    endsAt = startOfDayUtc(addDays(draft.endDate, 1), tz);
  } else {
    const start = localToUtc(draft.startDate, draft.startTime.trim(), tz);
    if (start === null) return fail("startTime", "Type the start time as hours and minutes, for example 09:30.");
    const end = localToUtc(draft.endDate, draft.endTime.trim(), tz);
    if (end === null) return fail("endTime", "Type the end time as hours and minutes, for example 10:15.");
    if (Date.parse(end) <= Date.parse(start)) return fail("endTime", "The end must be after the start.");
    startsAt = start;
    endsAt = end;
  }

  let repeat: Repeat | null = null;
  let until: string | null = null;
  if (draft.repeatKind !== "none") {
    const text = draft.repeatInterval.trim();
    const interval = text === "" ? Number.NaN : Number(text);
    if (!Number.isInteger(interval)) return fail("repeatInterval", "Repeat every how many? Type a whole number, for example 1.");
    const rule: Repeat = { kind: draft.repeatKind, interval };
    if (draft.repeatKind === "weekly") {
      if (draft.repeatWeekdays.length === 0) return fail("repeatWeekdays", "Choose at least one day of the week for a weekly repeat.");
      rule.weekdays = [...new Set(draft.repeatWeekdays)].sort((a, b) => a - b);
    }
    const problem = isRepeatValid(rule);
    if (problem) return fail("repeatInterval", problem);
    repeat = rule;
    if (draft.repeatUntil !== "") {
      if (!isDateKey(draft.repeatUntil)) return fail("repeatUntil", "Pick a date for the end of the repeat, or leave it empty.");
      if (draft.repeatUntil < draft.startDate) return fail("repeatUntil", "The repeat must end on the first day or later.");
      until = lastInstantOfDay(draft.repeatUntil, tz);
    }
  }

  let reminderMinutes: number | null = null;
  if (draft.reminder !== "") {
    const minutes = Number(draft.reminder);
    if (!REMINDER_OPTIONS.some((option) => option.minutes === minutes)) return fail("reminder", "Choose a reminder from the list.");
    reminderMinutes = minutes;
  }

  return {
    ok: true,
    value: {
      title,
      allDay: draft.allDay,
      startsAt,
      endsAt,
      place,
      notes,
      lifeArea: draft.lifeArea === "" ? null : draft.lifeArea,
      repeat,
      until,
      reminderMinutes,
    },
  };
}

