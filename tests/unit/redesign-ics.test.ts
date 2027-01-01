import { describe, expect, it } from "vitest";
import { parseIcs, planImport, serializeIcs, type IcsEvent } from "@/lib/ics";

/** UTC ISO string for a wall-clock time in Asia/Kolkata (UTC+05:30). Only UTC arithmetic. */
function kol(date: string, time = "00:00"): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - 330 * 60_000).toISOString();
}

/** Joins lines with CRLF, as calendar files use. */
function ics(...lines: string[]): string {
  return lines.join("\r\n");
}

/** The physical lines of a serialized file, without their line endings. */
function physicalLines(text: string): string[] {
  return text.split("\r\n").filter((line) => line.length > 0);
}

describe("reading times", () => {
  it("reads UTC times and keeps the text fields", () => {
    const { events, warnings } = parseIcs(
      ics(
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "UID:meet-1@example",
        "DTSTART:20270114T043000Z",
        "DTEND:20270114T050000Z",
        "SUMMARY:Planning\\, weekly",
        "LOCATION:Room 4",
        "DESCRIPTION:Agenda\\nItems\\; notes\\\\ end",
        "X-CUSTOM:ignored",
        "END:VEVENT",
        "END:VCALENDAR",
      ),
    );
    expect(warnings).toEqual([]);
    expect(events).toEqual([
      {
        uid: "meet-1@example",
        title: "Planning, weekly",
        description: "Agenda\nItems; notes\\ end",
        location: "Room 4",
        startsAt: "2027-01-14T04:30:00.000Z",
        endsAt: "2027-01-14T05:00:00.000Z",
        allDay: false,
        repeat: null,
        until: null,
      },
    ]);
  });

  it("reads TZID times in their own zone and floating times in the default zone", () => {
    const { events } = parseIcs(
      ics(
        "BEGIN:VEVENT",
        "UID:ny",
        "DTSTART;TZID=America/New_York:20270114T090000",
        "DTEND;TZID=America/New_York:20270114T100000",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:floating",
        "DTSTART:20270114T090000",
        "END:VEVENT",
      ),
    );
    expect(events.map((e) => e.startsAt)).toEqual(["2027-01-14T14:00:00.000Z", kol("2027-01-14", "09:00")]);
    expect(events[0]?.endsAt).toBe("2027-01-14T15:00:00.000Z");
    expect(events[1]?.endsAt).toBeNull();
  });

  it("reads all-day dates as local midnight, with an exclusive end", () => {
    const { events } = parseIcs(
      ics(
        "BEGIN:VEVENT",
        "UID:trip",
        "DTSTART;VALUE=DATE:20270114",
        "DTEND;VALUE=DATE:20270116",
        "SUMMARY:Trip",
        "END:VEVENT",
        // A TZID on a date must not move the day: the date is read in the import's zone.
        "BEGIN:VEVENT",
        "UID:zone",
        "DTSTART;TZID=Pacific/Kiritimati;VALUE=DATE:20270114",
        "END:VEVENT",
      ),
    );
    expect(events[0]).toMatchObject({ allDay: true, startsAt: kol("2027-01-14"), endsAt: kol("2027-01-16") });
    expect(events[1]?.startsAt).toBe(kol("2027-01-14"));
  });

  it("joins folded lines, whether they start with a space or a tab", () => {
    const { events } = parseIcs(
      ics(
        "BEGIN:VEVENT",
        "UID:long",
        "DTSTART:20270114T043000Z",
        "DESCRIPTION:This description is long enough that it has to be folded across",
        "  two physical lines.",
        "SUMMARY:Tab\t",
        "\tfolded",
        "END:VEVENT",
      ),
    );
    expect(events[0]?.description).toBe("This description is long enough that it has to be folded across two physical lines.");
    expect(events[0]?.title).toBe("Tab\tfolded");
  });
});

describe("repeat rules", () => {
  const event = (rrule: string, extra: string[] = []): string =>
    ics("BEGIN:VEVENT", "UID:r", "DTSTART:20270114T043000Z", `RRULE:${rrule}`, ...extra, "END:VEVENT");

  it("reads weekly days and a UTC until", () => {
    const { events, warnings } = parseIcs(event("FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270301T000000Z"));
    expect(warnings).toEqual([]);
    expect(events[0]).toMatchObject({
      repeat: { kind: "weekly", interval: 1, weekdays: [0, 2] },
      until: "2027-03-01T00:00:00.000Z",
    });
  });

  it("reads an interval and a date-only until as the end of that local day", () => {
    const { events } = parseIcs(event("FREQ=MONTHLY;INTERVAL=2"));
    expect(events[0]?.repeat).toEqual({ kind: "monthly", interval: 2 });
    const dated = parseIcs(
      ics("BEGIN:VEVENT", "UID:d", "DTSTART:20270114T090000", "RRULE:FREQ=DAILY;UNTIL=20270116", "END:VEVENT"),
    );
    expect(dated.events[0]?.until).toBe(new Date(Date.parse(kol("2027-01-17")) - 1).toISOString());
  });

  it("ignores COUNT with a warning, and imports an unsupported rule once with a warning", () => {
    const counted = parseIcs(event("FREQ=DAILY;COUNT=5"));
    expect(counted.events[0]?.repeat).toEqual({ kind: "daily", interval: 1 });
    expect(counted.warnings.join(" ")).toContain("COUNT is ignored");

    const hourly = parseIcs(event("FREQ=HOURLY"));
    expect(hourly.events).toHaveLength(1);
    expect(hourly.events[0]?.repeat).toBeNull();
    expect(hourly.warnings).toHaveLength(1);
  });
});

describe("skipping bad events", () => {
  it("warns about and skips a broken event, and still reads the rest", () => {
    const { events, warnings } = parseIcs(
      ics(
        "BEGIN:VEVENT",
        "SUMMARY:No uid here",
        "DTSTART:20270114T090000Z",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:bad-date",
        "DTSTART:20271340T090000Z",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:unknown-zone",
        "DTSTART;TZID=Not/AZone:20270114T090000",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:good",
        "DTSTART:20270115T090000Z",
        "DTEND:20270115T100000Z",
        "SUMMARY:Good one",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:never-closed",
        "DTSTART:20270116T090000Z",
      ),
    );
    expect(events.map((e) => e.uid)).toEqual(["good"]);
    expect(warnings).toHaveLength(4);
    expect(warnings.join("\n")).toContain("has no UID");
    expect(warnings.join("\n")).toContain("no END:VEVENT");
  });

  it("does not throw on unreadable input", () => {
    expect(() => parseIcs("BEGIN:VEVENT\r\nUID:\r\nDTSTART:\r\n\u0000:::;;;")).not.toThrow();
    expect(parseIcs("not a calendar at all")).toEqual({ events: [], warnings: [] });
  });

  it("uses the event's own description, not the one in its alarm or timezone block", () => {
    const { events, warnings } = parseIcs(
      ics(
        "BEGIN:VCALENDAR",
        "BEGIN:VTIMEZONE",
        "TZID:Asia/Kolkata",
        "BEGIN:STANDARD",
        "DTSTART:19700101T000000",
        "END:STANDARD",
        "END:VTIMEZONE",
        "BEGIN:VEVENT",
        "UID:alarm-1",
        "DTSTART:20270114T090000Z",
        "SUMMARY:With alarm",
        "DESCRIPTION:Real description",
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        "DESCRIPTION:Reminder text",
        "TRIGGER:-PT15M",
        "END:VALARM",
        "END:VEVENT",
        "END:VCALENDAR",
      ),
    );
    expect(warnings).toEqual([]);
    expect(events).toHaveLength(1);
    expect(events[0]?.description).toBe("Real description");
  });
});

describe("writing and reading back", () => {
  const sample: IcsEvent[] = [
    {
      uid: "a-1",
      title: "Planning, with Sam; notes\\ok",
      description: "Line one\nLine two",
      location: "Room 4",
      startsAt: "2027-01-14T04:30:00.000Z",
      endsAt: "2027-01-14T05:00:00.000Z",
      allDay: false,
      repeat: { kind: "weekly", interval: 2, weekdays: [0, 3] },
      until: "2027-03-01T00:00:00.000Z",
    },
    {
      uid: "b-2",
      title: "कार्यक्रम का बहुत लंबा शीर्षक जो पचहत्तर ऑक्टेट से ज़्यादा है और जिसे मोड़ना पड़ेगा",
      description: "",
      location: "",
      startsAt: kol("2027-01-15"),
      endsAt: kol("2027-01-17"),
      allDay: true,
      repeat: null,
      until: null,
    },
    {
      uid: "c-3",
      title: "Daily ",
      description: "",
      location: "",
      startsAt: "2027-01-14T03:30:00.000Z",
      endsAt: null,
      allDay: false,
      repeat: { kind: "daily", interval: 1 },
      until: null,
    },
  ];
  const now = new Date("2027-01-01T00:00:00Z");

  it("parse, serialize and parse again gives the same events", () => {
    const text = serializeIcs(sample, { now });
    const back = parseIcs(text);
    expect(back.warnings).toEqual([]);
    expect(back.events).toEqual(sample);
    expect(parseIcs(serializeIcs(back.events, { now })).events).toEqual(sample);
  });

  it("writes CRLF line endings, UTC times and a DTSTAMP, with no line over 75 octets", () => {
    const text = serializeIcs(sample, { now, calendarName: "Mine" });
    expect(text.replace(/\r\n/g, "")).not.toMatch(/\n/);
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(text).toContain("DTSTAMP:20270101T000000Z");
    expect(text).toContain("DTSTART:20270114T043000Z");
    expect(text).toContain("DTSTART;VALUE=DATE:20270115");
    expect(text).toContain("X-WR-CALNAME:Mine");
    expect(text).toContain("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH;UNTIL=20270301T000000Z");
    for (const line of physicalLines(text)) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
  });

  it("escapes commas, semicolons, backslashes and new lines", () => {
    const text = serializeIcs(sample, { now });
    expect(text).toContain("SUMMARY:Planning\\, with Sam\\; notes\\\\ok");
    expect(text).toContain("DESCRIPTION:Line one\\nLine two");
  });
});

describe("importing the same file twice", () => {
  const file = ics(
    "BEGIN:VEVENT",
    "UID:one",
    "DTSTART:20270114T043000Z",
    "SUMMARY:One",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:two",
    "DTSTART:20270115T043000Z",
    "SUMMARY:Two",
    "END:VEVENT",
  );

  it("inserts nothing the second time, because stored UIDs go to toUpdate", () => {
    const first = planImport(parseIcs(file).events, new Set());
    expect(first.toInsert.map((e) => e.uid)).toEqual(["one", "two"]);
    expect(first.toUpdate).toEqual([]);

    const stored = new Set(first.toInsert.map((e) => e.uid));
    const second = planImport(parseIcs(file).events, stored);
    expect(second.toInsert).toEqual([]);
    expect(second.toUpdate.map((e) => e.uid)).toEqual(["one", "two"]);
  });

  it("keeps the last copy of a UID that appears twice in one file", () => {
    const [one] = parseIcs(file).events;
    if (!one) throw new Error("expected an event");
    const plan = planImport([one, { ...one, title: "Later" }], new Set());
    expect(plan.toInsert).toEqual([{ ...one, title: "Later" }]);
  });
});
