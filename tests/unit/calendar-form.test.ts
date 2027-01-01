import { describe, expect, it } from "vitest";
import { draftAt, draftFromEvent, sameRepeat, validateDraft, type Draft, type EventValue } from "@/lib/calendarForm";
import { repeatOf } from "@/lib/calendarItems";
import type { CalendarEventRow } from "@/lib/types";

// Asia/Kolkata is UTC+05:30 with no daylight saving.
const TZ = "Asia/Kolkata";

function draft(over: Partial<Draft> = {}): Draft {
  return { ...draftAt("2027-01-14", "09:30"), title: "Dentist", ...over };
}

function valueOf(d: Draft): EventValue {
  const result = validateDraft(d, TZ);
  if (!result.ok) throw new Error(`${result.field}: ${result.error}`);
  return result.value;
}

function problemOf(d: Draft): { field: string; error: string } {
  const result = validateDraft(d, TZ);
  if (result.ok) throw new Error("expected a problem with the draft");
  return { field: result.field, error: result.error };
}

const stored: CalendarEventRow = {
  id: "s1",
  user_id: "u1",
  title: "Team call",
  starts_at: "2027-01-11T03:30:00.000Z",
  ends_at: "2027-01-11T04:30:00.000Z",
  all_day: false,
  place: "Room 2",
  notes: "Bring the plan",
  life_area: "Work",
  repeat: { kind: "weekly", interval: 1, weekdays: [0] },
  repeat_until: "2027-03-01T18:29:59.999Z",
  reminder_minutes: 10,
  ics_uid: "s1@mission-me",
  series_id: "s1",
  deleted_at: null,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

describe("draftAt", () => {
  it("starts at the given time and ends an hour later", () => {
    expect(draftAt("2027-01-14", "09:30")).toMatchObject({ startDate: "2027-01-14", startTime: "09:30", endDate: "2027-01-14", endTime: "10:30" });
  });

  it("ends on the next day when the hour crosses midnight", () => {
    expect(draftAt("2027-01-14", "23:30")).toMatchObject({ endDate: "2027-01-15", endTime: "00:30" });
  });
});

describe("validateDraft: timed events", () => {
  it("converts the local times to UTC, for Asia/Kolkata", () => {
    expect(valueOf(draft())).toMatchObject({
      title: "Dentist",
      allDay: false,
      startsAt: "2027-01-14T04:00:00.000Z",
      endsAt: "2027-01-14T05:00:00.000Z",
      lifeArea: null,
      repeat: null,
      until: null,
      reminderMinutes: null,
    });
  });

  it("gives the end on the next day when it is after midnight", () => {
    expect(valueOf(draft({ startTime: "23:30", endDate: "2027-01-15", endTime: "00:30" }))).toMatchObject({
      startsAt: "2027-01-14T18:00:00.000Z",
      endsAt: "2027-01-14T19:00:00.000Z",
    });
  });

  it("trims the name, the place and the notes, and keeps the life area the person picked", () => {
    expect(valueOf(draft({ title: "  Dentist  ", place: " Clinic ", notes: " Bring X-rays ", lifeArea: "Health" }))).toMatchObject({
      title: "Dentist",
      place: "Clinic",
      notes: "Bring X-rays",
      lifeArea: "Health",
    });
  });

  it("asks for a name, and says what to type", () => {
    expect(problemOf(draft({ title: "   " }))).toEqual({ field: "title", error: "Give it a name, for example Dentist or Team call." });
  });

  it("limits the name to 200 characters, the place to 200 and the notes to 2000", () => {
    expect(problemOf(draft({ title: "x".repeat(201) })).field).toBe("title");
    expect(problemOf(draft({ place: "x".repeat(201) })).field).toBe("place");
    expect(problemOf(draft({ notes: "x".repeat(2001) })).field).toBe("notes");
  });

  it("refuses an end before the start, and names the end time", () => {
    expect(problemOf(draft({ endTime: "08:00" }))).toEqual({ field: "endTime", error: "The end must be after the start." });
  });

  it("refuses an end equal to the start", () => {
    expect(problemOf(draft({ endTime: "09:30" })).field).toBe("endTime");
  });

  it("says how to type a time that is not valid", () => {
    expect(problemOf(draft({ startTime: "25:00" }))).toEqual({ field: "startTime", error: "Type the start time as hours and minutes, for example 09:30." });
    expect(problemOf(draft({ endTime: "soon" }))).toEqual({ field: "endTime", error: "Type the end time as hours and minutes, for example 10:15." });
  });

  it("asks for a date that is not there", () => {
    expect(problemOf(draft({ startDate: "" }))).toEqual({ field: "startDate", error: "Pick a start date." });
  });
});

describe("validateDraft: all-day events", () => {
  it("starts at local midnight of the first day, and ends at local midnight after the last day", () => {
    expect(valueOf(draft({ allDay: true, startDate: "2027-01-14", endDate: "2027-01-15" }))).toMatchObject({
      allDay: true,
      startsAt: "2027-01-13T18:30:00.000Z",
      endsAt: "2027-01-15T18:30:00.000Z",
    });
  });

  it("refuses a last day before the first day", () => {
    expect(problemOf(draft({ allDay: true, endDate: "2027-01-13" }))).toEqual({
      field: "endDate",
      error: "The last day must be the same day as the first day, or later.",
    });
  });
});

describe("validateDraft: repeats and reminders", () => {
  it("sorts and de-duplicates the weekdays of a weekly repeat", () => {
    expect(valueOf(draft({ repeatKind: "weekly", repeatWeekdays: [4, 0, 4, 2] })).repeat).toEqual({ kind: "weekly", interval: 1, weekdays: [0, 2, 4] });
  });

  it("asks for at least one weekday for a weekly repeat", () => {
    expect(problemOf(draft({ repeatKind: "weekly", repeatWeekdays: [] }))).toEqual({
      field: "repeatWeekdays",
      error: "Choose at least one day of the week for a weekly repeat.",
    });
  });

  it("asks for a whole number of days, weeks, months or years between repeats", () => {
    const message = "Repeat every how many? Type a whole number, for example 1.";
    expect(problemOf(draft({ repeatKind: "daily", repeatInterval: "" }))).toEqual({ field: "repeatInterval", error: message });
    expect(problemOf(draft({ repeatKind: "daily", repeatInterval: "1.5" }))).toEqual({ field: "repeatInterval", error: message });
    expect(problemOf(draft({ repeatKind: "daily", repeatInterval: "0" })).field).toBe("repeatInterval");
  });

  it("ends a repeat at the end of its last day", () => {
    expect(valueOf(draft({ repeatKind: "daily", repeatUntil: "2027-03-01" })).until).toBe("2027-03-01T18:29:59.999Z");
  });

  it("does not let a repeat end before it starts", () => {
    expect(problemOf(draft({ repeatKind: "daily", repeatUntil: "2027-01-10" }))).toEqual({
      field: "repeatUntil",
      error: "The repeat must end on the first day or later.",
    });
  });

  it("drops the end and the weekdays when the event does not repeat", () => {
    expect(valueOf(draft({ repeatKind: "none", repeatUntil: "2027-03-01", repeatWeekdays: [0] }))).toMatchObject({ repeat: null, until: null });
  });

  it("accepts only the reminders on the list", () => {
    expect(valueOf(draft({ reminder: "30" })).reminderMinutes).toBe(30);
    expect(valueOf(draft({ reminder: "" })).reminderMinutes).toBeNull();
    expect(problemOf(draft({ reminder: "7" }))).toEqual({ field: "reminder", error: "Choose a reminder from the list." });
  });
});

describe("draftFromEvent", () => {
  it("shows the occurrence being edited, not the first day of the series", () => {
    const occurrence = { startsAt: "2027-01-18T03:30:00.000Z", endsAt: "2027-01-18T04:30:00.000Z" };
    expect(draftFromEvent(stored, occurrence, TZ)).toMatchObject({
      title: "Team call",
      startDate: "2027-01-18",
      startTime: "09:00",
      endDate: "2027-01-18",
      endTime: "10:00",
      place: "Room 2",
      notes: "Bring the plan",
      lifeArea: "Work",
      repeatKind: "weekly",
      repeatInterval: "1",
      repeatWeekdays: [0],
      repeatUntil: "2027-03-01",
      reminder: "10",
    });
  });

  it("shows no end for a repeat, and no reminder, when the event has neither", () => {
    const row = { ...stored, repeat: null, repeat_until: null, reminder_minutes: null, life_area: null };
    expect(draftFromEvent(row, { startsAt: row.starts_at, endsAt: row.ends_at }, TZ)).toMatchObject({
      repeatKind: "none",
      repeatUntil: "",
      reminder: "",
      lifeArea: "",
    });
  });

  it("gives a missing end the default length", () => {
    expect(draftFromEvent(stored, { startsAt: stored.starts_at, endsAt: null }, TZ)).toMatchObject({ startTime: "09:00", endTime: "10:00" });
  });

  it("shows an all-day event's last day, not the midnight after it", () => {
    const row = { ...stored, all_day: true, starts_at: "2027-01-13T18:30:00.000Z", ends_at: "2027-01-15T18:30:00.000Z", repeat: null, repeat_until: null };
    expect(draftFromEvent(row, { startsAt: row.starts_at, endsAt: row.ends_at }, TZ)).toMatchObject({ allDay: true, startDate: "2027-01-14", endDate: "2027-01-15" });
  });

  it("turns back into the same values when it is checked again, for a timed repeating event", () => {
    const occurrence = { startsAt: stored.starts_at, endsAt: stored.ends_at };
    const value = valueOf(draftFromEvent(stored, occurrence, TZ));
    expect(value).toMatchObject({
      startsAt: stored.starts_at,
      endsAt: stored.ends_at,
      repeat: repeatOf(stored.repeat),
      until: stored.repeat_until,
      reminderMinutes: 10,
      lifeArea: "Work",
    });
  });

  it("turns back into the same values when it is checked again, for an all-day event", () => {
    const row = { ...stored, all_day: true, starts_at: "2027-01-13T18:30:00.000Z", ends_at: "2027-01-15T18:30:00.000Z", repeat: null, repeat_until: null };
    const value = valueOf(draftFromEvent(row, { startsAt: row.starts_at, endsAt: row.ends_at }, TZ));
    expect(value).toMatchObject({ allDay: true, startsAt: row.starts_at, endsAt: row.ends_at });
  });
});

describe("sameRepeat", () => {
  it("treats two missing rules as the same, and a missing rule as different from a present one", () => {
    expect(sameRepeat(null, null)).toBe(true);
    expect(sameRepeat(null, { kind: "daily", interval: 1 })).toBe(false);
  });

  it("compares the kind, the interval and the weekdays in any order", () => {
    expect(sameRepeat({ kind: "weekly", interval: 1, weekdays: [2, 0] }, { kind: "weekly", interval: 1, weekdays: [0, 2] })).toBe(true);
    expect(sameRepeat({ kind: "weekly", interval: 1, weekdays: [0] }, { kind: "weekly", interval: 2, weekdays: [0] })).toBe(false);
    expect(sameRepeat({ kind: "daily", interval: 1 }, { kind: "weekly", interval: 1, weekdays: [0] })).toBe(false);
  });
});
