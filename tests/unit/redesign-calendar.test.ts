import { describe, expect, it } from "vitest";
import {
  applySeriesEdit,
  isLeapYear,
  isRepeatValid,
  localDateKey,
  occurrencesBetween,
  type CalEvent,
  type Occurrence,
} from "@/lib/calendarRules";

const TZ = "Asia/Kolkata";

/** UTC ISO string for a wall-clock time in Asia/Kolkata (UTC+05:30, no daylight saving). Only UTC arithmetic. */
function kol(date: string, time = "00:00"): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - 330 * 60_000).toISOString();
}

/** A one-hour timed event on 14 January 2027, with defaults that a test can override. */
function makeEvent(over: Partial<CalEvent> = {}): CalEvent {
  return {
    id: "e1",
    title: "Event",
    startsAt: kol("2027-01-14", "09:00"),
    endsAt: kol("2027-01-14", "10:00"),
    allDay: false,
    repeat: null,
    until: null,
    ...over,
  };
}

/** The start instants of occurrences, in order. */
function startsOf(occs: Occurrence[]): string[] {
  return occs.map((o) => o.startsAt);
}

describe("calendar dates in a timezone", () => {
  it("reads the local date in the given zone, not the UTC date", () => {
    expect(localDateKey("2027-01-13T19:00:00.000Z", TZ)).toBe("2027-01-14");
    expect(localDateKey("2027-01-13T19:00:00.000Z", "UTC")).toBe("2027-01-13");
  });

  it("uses the timezone parameter for times, not the machine's zone", () => {
    // 14:00 UTC is 09:00 in New York in January (UTC-5), and 19:30 in Kolkata.
    const ny = makeEvent({ startsAt: "2027-01-14T14:00:00.000Z", endsAt: "2027-01-14T15:00:00.000Z" });
    const occs = occurrencesBetween(ny, "2027-01-14T00:00:00.000Z", "2027-01-16T00:00:00.000Z", "America/New_York");
    expect(startsOf(occs)).toEqual(["2027-01-14T14:00:00.000Z"]);
    const daily = { ...ny, repeat: { kind: "daily" as const, interval: 1 } };
    expect(
      startsOf(occurrencesBetween(daily, "2027-01-14T00:00:00.000Z", "2027-01-16T00:00:00.000Z", "America/New_York")),
    ).toEqual(["2027-01-14T14:00:00.000Z", "2027-01-15T14:00:00.000Z"]);
  });
});

describe("month ends and leap days", () => {
  it("a monthly event on the 31st lands on the last day of February and of 30-day months", () => {
    const ev = makeEvent({
      startsAt: kol("2027-01-31", "09:00"),
      endsAt: kol("2027-01-31", "10:00"),
      repeat: { kind: "monthly", interval: 1 },
    });
    const occs = occurrencesBetween(ev, kol("2027-02-01"), kol("2027-04-01"), TZ);
    expect(startsOf(occs)).toEqual([kol("2027-02-28", "09:00"), kol("2027-03-31", "09:00")]);
    expect(occs[0]?.endsAt).toBe(kol("2027-02-28", "10:00"));
    // April has 30 days, so the 31st falls on the 30th.
    expect(startsOf(occurrencesBetween(ev, kol("2027-04-01"), kol("2027-05-01"), TZ))).toEqual([
      kol("2027-04-30", "09:00"),
    ]);
  });

  it("a yearly event on 29 February falls on 28 February in non-leap years", () => {
    const ev = makeEvent({
      startsAt: kol("2028-02-29", "09:00"),
      endsAt: kol("2028-02-29", "10:00"),
      repeat: { kind: "yearly", interval: 1 },
    });
    expect(startsOf(occurrencesBetween(ev, kol("2029-01-01"), kol("2032-01-01"), TZ))).toEqual([
      kol("2029-02-28", "09:00"),
      kol("2030-02-28", "09:00"),
      kol("2031-02-28", "09:00"),
    ]);
    expect(startsOf(occurrencesBetween(ev, kol("2032-01-01"), kol("2033-01-01"), TZ))).toEqual([
      kol("2032-02-29", "09:00"),
    ]);
  });

  it("knows leap years by the Gregorian rule", () => {
    expect([1900, 2000, 2027, 2028, 2100].map(isLeapYear)).toEqual([false, true, false, true, false]);
  });
});

describe("weekly, daily and interval rules", () => {
  it("weekly on Sunday and Monday crosses the Monday boundary and keeps the start", () => {
    // 14 January 2027 is a Thursday, so it is the start and always the first occurrence.
    const ev = makeEvent({ repeat: { kind: "weekly", interval: 1, weekdays: [6, 0] } });
    const occs = occurrencesBetween(ev, kol("2027-01-13"), kol("2027-01-20"), TZ);
    expect(startsOf(occs)).toEqual([kol("2027-01-14", "09:00"), kol("2027-01-17", "09:00"), kol("2027-01-18", "09:00")]);
  });

  it("every two weeks on Monday skips the weeks in between", () => {
    const ev = makeEvent({
      startsAt: kol("2027-01-11", "09:00"),
      endsAt: kol("2027-01-11", "10:00"),
      repeat: { kind: "weekly", interval: 2, weekdays: [0] },
    });
    expect(startsOf(occurrencesBetween(ev, kol("2027-01-01"), kol("2027-02-10"), TZ))).toEqual([
      kol("2027-01-11", "09:00"),
      kol("2027-01-25", "09:00"),
      kol("2027-02-08", "09:00"),
    ]);
  });

  it("daily with until includes the until instant and stops after it", () => {
    const ev = makeEvent({
      startsAt: kol("2027-01-14", "08:00"),
      endsAt: kol("2027-01-14", "08:30"),
      repeat: { kind: "daily", interval: 1 },
      until: kol("2027-01-16", "08:00"),
    });
    expect(startsOf(occurrencesBetween(ev, kol("2027-01-01"), kol("2027-02-01"), TZ))).toEqual([
      kol("2027-01-14", "08:00"),
      kol("2027-01-15", "08:00"),
      kol("2027-01-16", "08:00"),
    ]);
  });

  it("a window that starts mid-series returns only the occurrences in the window", () => {
    const ev = makeEvent({
      startsAt: kol("2027-01-01", "09:00"),
      endsAt: kol("2027-01-01", "10:00"),
      repeat: { kind: "daily", interval: 1 },
    });
    const occs = occurrencesBetween(ev, kol("2027-06-10"), kol("2027-06-13"), TZ);
    expect(startsOf(occs)).toEqual([kol("2027-06-10", "09:00"), kol("2027-06-11", "09:00"), kol("2027-06-12", "09:00")]);
    expect(occurrencesBetween(ev, kol("2027-06-10"), kol("2027-06-13"), TZ, 2)).toHaveLength(2);
  });
});

describe("multi-day and all-day events", () => {
  it("a multi-day event keeps its length and overlaps a window on any of its days", () => {
    const ev = makeEvent({ startsAt: kol("2027-01-14", "10:00"), endsAt: kol("2027-01-16", "18:00") });
    const occs = occurrencesBetween(ev, kol("2027-01-16"), kol("2027-01-17"), TZ);
    expect(occs).toEqual([
      { eventId: "e1", startsAt: kol("2027-01-14", "10:00"), endsAt: kol("2027-01-16", "18:00"), recurrenceStart: ev.startsAt },
    ]);
    expect(occurrencesBetween(ev, kol("2027-01-17"), kol("2027-01-18"), TZ)).toEqual([]);
  });

  it("a repeating multi-day occurrence that started before the window is still returned", () => {
    const ev = makeEvent({
      startsAt: kol("2027-01-14", "10:00"),
      endsAt: kol("2027-01-15", "10:00"),
      repeat: { kind: "daily", interval: 1 },
    });
    // The 14th's occurrence runs until 10:00 on the 15th, so it overlaps 09:00 to 11:00 on the 15th.
    const occs = occurrencesBetween(ev, kol("2027-01-15", "09:00"), kol("2027-01-15", "11:00"), TZ);
    expect(occs.map((o) => [o.startsAt, o.endsAt])).toEqual([
      [kol("2027-01-14", "10:00"), kol("2027-01-15", "10:00")],
      [kol("2027-01-15", "10:00"), kol("2027-01-16", "10:00")],
    ]);
  });

  it("an all-day event covers whole local dates, with an exclusive end", () => {
    const ev = makeEvent({ allDay: true, startsAt: kol("2027-01-14"), endsAt: kol("2027-01-17") });
    expect(startsOf(occurrencesBetween(ev, kol("2027-01-16", "12:00"), kol("2027-01-16", "13:00"), TZ))).toEqual([
      kol("2027-01-14"),
    ]);
    expect(occurrencesBetween(ev, kol("2027-01-17"), kol("2027-01-18"), TZ)).toEqual([]);
  });

  it("compares all-day events by local date, so 01:30 Kolkata counts as that day", () => {
    const ev = makeEvent({ allDay: true, startsAt: kol("2027-01-14"), endsAt: kol("2027-01-15") });
    // 20:00 to 23:00 UTC on the 13th is 01:30 to 04:30 on the 14th in Kolkata.
    const occs = occurrencesBetween(ev, "2027-01-13T20:00:00.000Z", "2027-01-13T23:00:00.000Z", TZ);
    expect(startsOf(occs)).toEqual([kol("2027-01-14")]);
  });

  it("a repeating all-day event keeps its one-day length", () => {
    const ev = makeEvent({ allDay: true, startsAt: kol("2027-01-14"), endsAt: kol("2027-01-15"), repeat: { kind: "weekly", interval: 1 } });
    // 14 January 2027 is a Thursday, so the weekly repeat falls on the 21st. The 28th starts at the window's end.
    const occs = occurrencesBetween(ev, kol("2027-01-20"), kol("2027-01-28"), TZ);
    expect(occs.map((o) => [o.startsAt, o.endsAt])).toEqual([[kol("2027-01-21"), kol("2027-01-22")]]);
  });
});

describe("series edits", () => {
  const base = makeEvent({
    title: "Standup",
    startsAt: kol("2027-01-10", "09:00"),
    endsAt: kol("2027-01-10", "09:30"),
    repeat: { kind: "daily", interval: 1 },
  });
  const jan12 = kol("2027-01-12", "09:00");

  it("this: skips the occurrence and saves a one-off override with the patch", () => {
    const result = applySeriesEdit(base, jan12, "this", { title: "Standup (moved)", startsAt: kol("2027-01-12", "10:00") }, TZ);
    expect(result).toEqual({
      ok: true,
      scope: "this",
      exception: { kind: "skip", eventId: "e1", occurrenceStartsAt: jan12 },
      override: {
        title: "Standup (moved)",
        startsAt: kol("2027-01-12", "10:00"),
        endsAt: kol("2027-01-12", "10:30"),
        allDay: false,
        repeat: null,
        until: null,
      },
    });
  });

  it("this: refuses a repeat change, and an instant that is not an occurrence", () => {
    expect(applySeriesEdit(base, jan12, "this", { repeat: { kind: "daily", interval: 2 } }, TZ).ok).toBe(false);
    expect(applySeriesEdit(base, kol("2027-01-12", "09:30"), "this", {}, TZ).ok).toBe(false);
    expect(applySeriesEdit(base, kol("2027-01-09", "09:00"), "this", {}, TZ).ok).toBe(false);
  });

  it("thisAndLater: stops the original at the end of the previous day and starts a new series", () => {
    const result = applySeriesEdit(base, jan12, "thisAndLater", { title: "Standup v2" }, TZ);
    if (!result.ok || result.scope !== "thisAndLater") throw new Error("expected a thisAndLater result");
    expect(result.truncate).toEqual({ eventId: "e1", until: new Date(Date.parse(kol("2027-01-12")) - 1).toISOString() });
    expect(result.successor).toEqual({
      title: "Standup v2",
      startsAt: jan12,
      endsAt: kol("2027-01-12", "09:30"),
      allDay: false,
      repeat: { kind: "daily", interval: 1 },
      until: null,
    });
  });

  it("thisAndLater: the original and the new series together show each day once", () => {
    const result = applySeriesEdit(base, jan12, "thisAndLater", {}, TZ);
    if (!result.ok || result.scope !== "thisAndLater") throw new Error("expected a thisAndLater result");
    const firstPart = { ...base, until: result.truncate.until };
    const secondPart = { ...base, id: "e2", ...result.successor };
    const window: [string, string] = [kol("2027-01-09"), kol("2027-01-20")];
    expect(startsOf(occurrencesBetween(firstPart, ...window, TZ))).toEqual([kol("2027-01-10", "09:00"), kol("2027-01-11", "09:00")]);
    expect(occurrencesBetween(secondPart, ...window, TZ)).toHaveLength(8);
  });

  it("all: a new start moves the whole series by the same amount", () => {
    const result = applySeriesEdit(base, jan12, "all", { startsAt: kol("2027-01-12", "10:00") }, TZ);
    expect(result).toEqual({
      ok: true,
      scope: "all",
      patched: { ...base, startsAt: kol("2027-01-10", "10:00"), endsAt: kol("2027-01-10", "10:30") },
    });
  });

  it("all: a title-only patch keeps the series dates", () => {
    const result = applySeriesEdit(base, jan12, "all", { title: "Daily" }, TZ);
    expect(result).toEqual({ ok: true, scope: "all", patched: { ...base, title: "Daily" } });
  });

  it("refuses a single-event edit to a non-repeating event, and an invalid repeat", () => {
    const single = makeEvent();
    expect(applySeriesEdit(single, single.startsAt, "thisAndLater", {}, TZ).ok).toBe(false);
    expect(applySeriesEdit(single, single.startsAt, "all", { title: "Renamed" }, TZ)).toMatchObject({
      ok: true,
      patched: { title: "Renamed" },
    });
    expect(applySeriesEdit(base, jan12, "all", { repeat: { kind: "weekly", interval: 0 } }, TZ).ok).toBe(false);
  });
});

describe("repeat validation", () => {
  it("accepts a whole interval from 1 to 366 and distinct weekdays", () => {
    expect(isRepeatValid({ kind: "daily", interval: 366 })).toBeNull();
    expect(isRepeatValid({ kind: "weekly", interval: 1, weekdays: [0, 6] })).toBeNull();
  });

  it("reports the problem with an interval, weekdays or a weekday list", () => {
    expect(isRepeatValid({ kind: "daily", interval: 0 })).toEqual(expect.any(String));
    expect(isRepeatValid({ kind: "daily", interval: 367 })).toEqual(expect.any(String));
    expect(isRepeatValid({ kind: "daily", interval: 1.5 })).toEqual(expect.any(String));
    expect(isRepeatValid({ kind: "daily", interval: 1, weekdays: [0] })).toEqual(expect.any(String));
    expect(isRepeatValid({ kind: "weekly", interval: 1, weekdays: [] })).toEqual(expect.any(String));
    expect(isRepeatValid({ kind: "weekly", interval: 1, weekdays: [7] })).toEqual(expect.any(String));
    expect(isRepeatValid({ kind: "weekly", interval: 1, weekdays: [1, 1] })).toEqual(expect.any(String));
  });
});
