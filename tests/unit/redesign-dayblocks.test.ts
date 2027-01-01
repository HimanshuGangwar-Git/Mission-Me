import { describe, expect, it } from "vitest";
import { blockColour, buildDayEntries, formatDayTitle, hourOfTime, type DayTask } from "@/lib/dayBlocks";

function task(partial: Partial<DayTask> & { id: string }): DayTask {
  return { title: partial.id, life_area: null, planned_time: null, estimated_minutes: null, ...partial };
}

describe("hourOfTime", () => {
  it("reads HH:MM and HH:MM:SS as fractional hours", () => {
    expect(hourOfTime("10:30")).toBe(10.5);
    expect(hourOfTime("10:30:45")).toBe(10.5);
    expect(hourOfTime("00:00")).toBe(0);
    expect(hourOfTime(" 09:15 ")).toBe(9.25);
    expect(hourOfTime("7:05")).toBeCloseTo(7 + 5 / 60, 10);
  });

  it("returns null for empty or invalid times", () => {
    expect(hourOfTime(null)).toBeNull();
    expect(hourOfTime(undefined)).toBeNull();
    expect(hourOfTime("")).toBeNull();
    expect(hourOfTime("24:00")).toBeNull();
    expect(hourOfTime("12:60")).toBeNull();
    expect(hourOfTime("noon")).toBeNull();
  });
});

describe("blockColour", () => {
  it("gives work, health and content their own colours", () => {
    expect(blockColour("work")).toBe("var(--arc-work)");
    expect(blockColour("health")).toBe("var(--arc-health)");
    expect(blockColour("content")).toBe("var(--arc-content)");
  });

  it("shares the money colour with money, personal and anything else", () => {
    expect(blockColour("money")).toBe("var(--arc-money)");
    expect(blockColour("personal")).toBe("var(--arc-money)");
    expect(blockColour(null)).toBe("var(--arc-money)");
  });

  it("ignores case, so a capitalised life area gets the same colour", () => {
    expect(blockColour("Work")).toBe("var(--arc-work)");
    expect(blockColour("HEALTH")).toBe("var(--arc-health)");
  });
});

describe("buildDayEntries", () => {
  it("puts sleep first, from bedtime to wake-up, outside the pills", () => {
    const entries = buildDayEntries({ tasks: [], wakeTime: "07:00", sleepTime: "23:00" });
    expect(entries).toEqual([{ id: "sleep", name: "Sleep", startHour: 23, endHour: 7, color: "var(--arc-sleep)", inPills: false }]);
  });

  it("leaves sleep out when either time is missing", () => {
    expect(buildDayEntries({ tasks: [], wakeTime: null, sleepTime: "23:00" })).toEqual([]);
    expect(buildDayEntries({ tasks: [], wakeTime: "07:00", sleepTime: null })).toEqual([]);
  });

  it("adds one block per timed task, sorted by start, and skips tasks without a time", () => {
    const entries = buildDayEntries({
      tasks: [
        task({ id: "b", planned_time: "14:00", estimated_minutes: 60, life_area: "work" }),
        task({ id: "untimed", planned_time: null }),
        task({ id: "a", planned_time: "09:30", estimated_minutes: 45, life_area: "health" }),
      ],
      wakeTime: null,
      sleepTime: null,
    });
    expect(entries.map((e) => e.id)).toEqual(["a", "b"]);
    expect(entries[0]).toMatchObject({ name: "a", startHour: 9.5, color: "var(--arc-health)", inPills: true });
    expect(entries[0]?.endHour).toBeCloseTo(9.5 + 45 / 60, 10);
    expect(entries[1]).toMatchObject({ startHour: 14, endHour: 15, color: "var(--arc-work)", inPills: true });
  });

  it("uses 30 minutes when a task has no length or a zero length", () => {
    const [none, zero] = buildDayEntries({
      tasks: [task({ id: "none", planned_time: "10:00" }), task({ id: "zero", planned_time: "11:00", estimated_minutes: 0 })],
      wakeTime: null,
      sleepTime: null,
    });
    expect(none?.endHour).toBeCloseTo(10.5, 10);
    expect(zero?.endHour).toBeCloseTo(11.5, 10);
  });

  it("lets a task that runs past midnight end after 24 hours", () => {
    const [late] = buildDayEntries({ tasks: [task({ id: "late", planned_time: "23:45", estimated_minutes: 30 })], wakeTime: null, sleepTime: null });
    expect(late?.startHour).toBeCloseTo(23.75, 10);
    expect(late?.endHour).toBeCloseTo(24.25, 10);
  });

  it("orders blocks with the same start by id", () => {
    const ids = buildDayEntries({
      tasks: [task({ id: "z", planned_time: "09:00" }), task({ id: "m", planned_time: "09:00" })],
      wakeTime: null,
      sleepTime: null,
    }).map((e) => e.id);
    expect(ids).toEqual(["m", "z"]);
  });
});

describe("formatDayTitle", () => {
  it("formats the date as weekday, day and month, with no comma", () => {
    expect(formatDayTitle("2027-01-01")).toBe("Friday 1 January");
    expect(formatDayTitle("2027-03-15")).toBe("Monday 15 March");
  });

  it("returns the input unchanged when it is not a date", () => {
    expect(formatDayTitle("not a date")).toBe("not a date");
  });
});
