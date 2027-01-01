import { describe, expect, it } from "vitest";
import { calendarToIcs, planIcsImport, rowsFromIcs } from "@/lib/calendarIcs";
import { parseIcs, planImport } from "@/lib/ics";
import type { CalendarEventRow, CalendarExceptionRow } from "@/lib/types";

// Asia/Kolkata is UTC+05:30 with no daylight saving. 09:00 on Monday 11 January 2027 is 03:30 UTC.
const TZ = "Asia/Kolkata";
const NOW = new Date("2027-01-01T00:00:00.000Z");
const MON_11 = "2027-01-11T03:30:00.000Z";
const MON_18 = "2027-01-18T03:30:00.000Z";
const options = { tz: TZ, now: NOW, calendarName: "Mission Me" };

const series: CalendarEventRow = {
  id: "s1",
  user_id: "u1",
  title: "Team call",
  starts_at: MON_11,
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

const oneOff: CalendarEventRow = {
  ...series,
  id: "o1",
  title: "Dentist",
  starts_at: "2027-01-14T04:00:00.000Z",
  ends_at: "2027-01-14T05:00:00.000Z",
  place: "",
  notes: "",
  repeat: null,
  repeat_until: null,
  series_id: null,
  ics_uid: "o1@mission-me",
  reminder_minutes: null,
};

// An all-day daily series from Monday 11 January 2027 (local midnight in Kolkata, exclusive end).
const holiday: CalendarEventRow = {
  ...series,
  id: "a1",
  title: "Camp",
  all_day: true,
  starts_at: "2027-01-10T18:30:00.000Z",
  ends_at: "2027-01-11T18:30:00.000Z",
  place: "",
  notes: "",
  repeat: { kind: "daily", interval: 1 },
  repeat_until: null,
  ics_uid: "a1@mission-me",
  series_id: "a1",
};

function skip(eventId: string, occurrence: string, over: Partial<CalendarExceptionRow> = {}): CalendarExceptionRow {
  return {
    id: `x-${eventId}-${occurrence}`,
    user_id: "u1",
    event_id: eventId,
    occurrence_start: occurrence,
    kind: "skip",
    override: null,
    deleted_at: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...over,
  };
}

/** The lines of the event with this UID, from BEGIN:VEVENT to END:VEVENT. */
function blockOf(text: string, uid: string): string[] {
  const lines = text.split("\r\n");
  const starts = lines.flatMap((line, i) => (line === "BEGIN:VEVENT" ? [i] : []));
  for (const start of starts) {
    const end = lines.indexOf("END:VEVENT", start);
    const block = lines.slice(start, end + 1);
    if (block.includes(`UID:${uid}`)) return block;
  }
  throw new Error(`no event with UID ${uid}`);
}

describe("calendarToIcs", () => {
  it("lists a skipped occurrence of a timed series as EXDATE, inside its own event", () => {
    const text = calendarToIcs([series, oneOff], [skip("s1", MON_18)], options);
    expect(blockOf(text, "s1@mission-me")).toContain("EXDATE:20270118T033000Z");
    expect(blockOf(text, "o1@mission-me").some((line) => line.startsWith("EXDATE"))).toBe(false);
  });

  it("lists a skipped day of an all-day series as a date, in the app's timezone", () => {
    // 12 January is the second day of the series. Its start is 18:30 UTC on 11 January.
    const text = calendarToIcs([holiday], [skip("a1", "2027-01-11T18:30:00.000Z")], options);
    const block = blockOf(text, "a1@mission-me");
    expect(block).toContain("DTSTART;VALUE=DATE:20270111");
    expect(block).toContain("EXDATE;VALUE=DATE:20270112");
  });

  it("leaves out deleted events, and skips that were removed", () => {
    const text = calendarToIcs(
      [series, { ...oneOff, deleted_at: "2027-01-02T00:00:00.000Z" }],
      [skip("s1", MON_18, { deleted_at: "2027-01-02T00:00:00.000Z" })],
      options,
    );
    expect(text).not.toContain("Dentist");
    expect(text).not.toContain("EXDATE");
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });

  it("writes the repeat rule, the place, the notes and the UID that was stored", () => {
    const block = blockOf(calendarToIcs([series], [], options), "s1@mission-me");
    expect(block).toEqual(expect.arrayContaining(["SUMMARY:Team call", "LOCATION:Room 2", "DESCRIPTION:Bring the plan", "DTSTART:20270111T033000Z"]));
    expect(block.some((line) => line.startsWith("RRULE:FREQ=WEEKLY"))).toBe(true);
  });

  it("uses CRLF line endings throughout", () => {
    const text = calendarToIcs([series, oneOff], [skip("s1", MON_18)], options);
    expect(text).not.toMatch(/(^|[^\r])\n/);
    expect(text.endsWith("\r\n")).toBe(true);
  });
});

describe("reading the file back", () => {
  it("keeps the title, the times, the repeat and the UID, and says the excluded dates were not read", () => {
    const text = calendarToIcs([series], [skip("s1", MON_18)], options);
    const { events, warnings } = parseIcs(text, TZ);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      uid: "s1@mission-me",
      title: "Team call",
      location: "Room 2",
      startsAt: MON_11,
      endsAt: "2027-01-11T04:30:00.000Z",
      allDay: false,
      repeat: { kind: "weekly", interval: 1, weekdays: [0] },
    });
    expect(warnings.some((w) => w.includes("excluded dates (EXDATE) are ignored"))).toBe(true);
  });

  it("reads an all-day event as whole local days", () => {
    const { events } = parseIcs(calendarToIcs([holiday], [], options), TZ);
    expect(events[0]).toMatchObject({ allDay: true, startsAt: "2027-01-10T18:30:00.000Z", endsAt: "2027-01-11T18:30:00.000Z" });
  });
});

describe("rows from an import", () => {
  it("makes a new row for each event, keeping its UID, and a series names itself as its series", () => {
    const { events } = parseIcs(calendarToIcs([series, oneOff], [], options), TZ);
    let count = 0;
    const rows = rowsFromIcs(events, "u1", "2027-01-01T00:00:00.000Z", () => `new-${++count}`);
    expect(rows.map((r) => r.id)).toEqual(["new-1", "new-2"]);
    expect(rows[0]).toMatchObject({
      user_id: "u1",
      title: "Team call",
      ics_uid: "s1@mission-me",
      series_id: "new-1",
      repeat: { kind: "weekly", interval: 1, weekdays: [0] },
      // An ICS UNTIL has whole seconds, so the last millisecond of the day is read back as .000. No event starts on it.
      repeat_until: "2027-03-01T18:29:59.000Z",
      life_area: null,
      reminder_minutes: null,
      deleted_at: null,
    });
    expect(rows[1]).toMatchObject({ title: "Dentist", series_id: null, repeat: null, repeat_until: null });
  });

  it("names a blank event 'Untitled event', and cuts long text to the stored limits", () => {
    const long = "x".repeat(300);
    const notes = "x".repeat(2500);
    const rows = rowsFromIcs(
      [
        { uid: "a", title: "   ", description: "", location: "", startsAt: MON_11, endsAt: null, allDay: false, repeat: null, until: null },
        { uid: "b", title: long, description: notes, location: long, startsAt: MON_11, endsAt: null, allDay: false, repeat: null, until: null },
      ],
      "u1",
      NOW.toISOString(),
      () => "id",
    );
    expect(rows[0]?.title).toBe("Untitled event");
    expect(rows[1]).toMatchObject({ title: "x".repeat(200), place: "x".repeat(200), notes: "x".repeat(2000) });
  });
});

describe("importing the same file twice", () => {
  const file = calendarToIcs([series, oneOff], [], options);

  it("inserts every event the first time, and nothing the second time", () => {
    const first = planImport(parseIcs(file, TZ).events, new Set());
    expect(first.toInsert.map((e) => e.uid)).toEqual(["s1@mission-me", "o1@mission-me"]);

    const stored = new Set(first.toInsert.map((e) => e.uid));
    const second = planImport(parseIcs(file, TZ).events, stored);
    expect(second.toInsert).toEqual([]);
    expect(second.toUpdate.map((e) => e.uid)).toEqual(["s1@mission-me", "o1@mission-me"]);
  });

  it("does not bring back an event that was deleted, because its UID is still stored", () => {
    const plan = planImport(parseIcs(file, TZ).events, new Set(["o1@mission-me"]));
    expect(plan.toInsert.map((e) => e.uid)).toEqual(["s1@mission-me"]);
  });

  it("keeps one copy when a file lists the same UID twice, and it is the last copy", () => {
    const twice = calendarToIcs([oneOff, { ...oneOff, title: "Dentist (again)" }], [], options);
    const plan = planImport(parseIcs(twice, TZ).events, new Set());
    expect(plan.toInsert).toHaveLength(1);
    expect(plan.toInsert[0]?.title).toBe("Dentist (again)");
  });
});

describe("planning an import from a file", () => {
  const file = calendarToIcs([series, oneOff], [], options);
  const ids = () => {
    let count = 0;
    return () => `new-${++count}`;
  };

  it("lists the events to add, and counts the ones already in the calendar", () => {
    const plan = planIcsImport(file, new Set(["o1@mission-me"]), { tz: TZ, userId: "u1", now: NOW.toISOString(), newId: ids() });
    expect(plan.rows.map((r) => r.title)).toEqual(["Team call"]);
    expect(plan.rows[0]).toMatchObject({ user_id: "u1", ics_uid: "s1@mission-me", series_id: "new-1" });
    expect(plan.alreadyHere).toBe(1);
  });

  it("adds nothing when every event is already there", () => {
    const plan = planIcsImport(file, new Set(["s1@mission-me", "o1@mission-me"]), { tz: TZ, userId: "u1", now: NOW.toISOString(), newId: ids() });
    expect(plan.rows).toEqual([]);
    expect(plan.alreadyHere).toBe(2);
  });

  it("passes on the warnings from reading the file, and adds nothing for a file with no events", () => {
    const plan = planIcsImport("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n", new Set(), { tz: TZ, userId: "u1", now: NOW.toISOString(), newId: ids() });
    expect(plan).toEqual({ rows: [], alreadyHere: 0, warnings: [] });
    const withExdate = planIcsImport(calendarToIcs([series], [skip("s1", MON_18)], options), new Set(), { tz: TZ, userId: "u1", now: NOW.toISOString(), newId: ids() });
    expect(withExdate.warnings.some((w) => w.includes("excluded dates"))).toBe(true);
  });
});
