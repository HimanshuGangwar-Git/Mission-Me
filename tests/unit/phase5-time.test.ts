import { describe, expect, it } from "vitest";
import { diffDays, formatMonth, inRange, localToUtcIso, monthKeyOf, monthRange, shiftMonthKey, yearOf } from "@/lib/time";

describe("time: Kolkata wall clock to UTC", () => {
  it("stores 10:30 in Asia/Kolkata as 05:00 UTC the same day", () => {
    expect(localToUtcIso("2027-01-14", "10:30")).toBe("2027-01-14T05:00:00.000Z");
  });

  it("moves just after midnight back to the previous UTC day", () => {
    expect(localToUtcIso("2027-01-14", "00:30")).toBe("2027-01-13T19:00:00.000Z");
  });
});

describe("time: months and years", () => {
  it("gives the first and last day of a month", () => {
    expect(monthRange("2027-02")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });

  it("moves between months across a year boundary", () => {
    expect(shiftMonthKey("2027-01", -1)).toBe("2026-12");
    expect(shiftMonthKey("2026-12", 1)).toBe("2027-01");
  });

  it("reads the month and year of a date", () => {
    expect(monthKeyOf("2027-03-05")).toBe("2027-03");
    expect(yearOf("2027-03-05")).toBe(2027);
  });

  it("formats a month for a heading", () => {
    expect(formatMonth("2027-01")).toBe("January 2027");
  });
});

describe("time: ranges and differences", () => {
  it("counts whole days between two dates", () => {
    expect(diffDays("2027-01-14", "2027-01-20")).toBe(6);
    expect(diffDays("2027-01-20", "2027-01-14")).toBe(-6);
  });

  it("includes both ends of a range, and rejects a missing date", () => {
    expect(inRange("2027-01-01", "2027-01-01", "2027-01-31")).toBe(true);
    expect(inRange("2027-01-31", "2027-01-01", "2027-01-31")).toBe(true);
    expect(inRange("2027-02-01", "2027-01-01", "2027-01-31")).toBe(false);
    expect(inRange(null, "2027-01-01", "2027-01-31")).toBe(false);
  });
});
