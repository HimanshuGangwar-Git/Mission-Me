import { describe, expect, it } from "vitest";
import { lastInstantOfDay, localToUtc, minutesOfDay, startOfDayUtc, utcToLocal } from "@/lib/calendarTime";

// Asia/Kolkata is UTC+05:30 all year (no daylight saving), so local times are easy to check by hand.
const TZ = "Asia/Kolkata";

describe("form values to UTC and back, in Asia/Kolkata", () => {
  it("converts a local date and time to UTC", () => {
    expect(localToUtc("2027-01-14", "09:30", TZ)).toBe("2027-01-14T04:00:00.000Z");
    expect(localToUtc("2027-01-14", "9:05", TZ)).toBe("2027-01-14T03:35:00.000Z");
  });

  it("reads a UTC time back as the same local date and time", () => {
    expect(utcToLocal("2027-01-14T04:00:00.000Z", TZ)).toEqual({ date: "2027-01-14", time: "09:30" });
    expect(utcToLocal("2027-01-14T03:35:00.000Z", TZ)).toEqual({ date: "2027-01-14", time: "09:05" });
  });

  it("round-trips across the local midnight boundary, where the UTC date is the day before", () => {
    const utc = localToUtc("2027-01-14", "00:00", TZ);
    expect(utc).toBe("2027-01-13T18:30:00.000Z");
    expect(utcToLocal(utc ?? "", TZ)).toEqual({ date: "2027-01-14", time: "00:00" });
  });

  it("rejects a time that is not a real time of day", () => {
    expect(localToUtc("2027-01-14", "24:00", TZ)).toBeNull();
    expect(localToUtc("2027-01-14", "10:60", TZ)).toBeNull();
    expect(localToUtc("2027-01-14", "soon", TZ)).toBeNull();
  });

  it("finds the start of a day and its last instant", () => {
    expect(startOfDayUtc("2027-01-14", TZ)).toBe("2027-01-13T18:30:00.000Z");
    expect(lastInstantOfDay("2027-01-14", TZ)).toBe("2027-01-14T18:29:59.999Z");
  });

  it("gives the minutes after midnight of a UTC instant", () => {
    expect(minutesOfDay("2027-01-14T04:00:00.000Z", TZ)).toBe(570);
  });

  it("uses the timezone it is given, not a fixed one", () => {
    // New York is UTC-5 in January.
    expect(localToUtc("2027-01-14", "09:00", "America/New_York")).toBe("2027-01-14T14:00:00.000Z");
    expect(utcToLocal("2027-01-14T14:00:00.000Z", "America/New_York")).toEqual({ date: "2027-01-14", time: "09:00" });
  });
});
