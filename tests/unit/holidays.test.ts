import { describe, expect, it } from "vitest";
import { HOLIDAYS, HOLIDAY_YEARS, holidayYearCovered, holidaysBetween, holidaysOn } from "@/lib/holidays";

describe("the public holiday list", () => {
  it("covers 2026 and 2027, with 17 holidays in each year", () => {
    expect(HOLIDAY_YEARS).toEqual([2026, 2027]);
    expect(HOLIDAYS.filter((h) => h.date.startsWith("2026-"))).toHaveLength(17);
    expect(HOLIDAYS.filter((h) => h.date.startsWith("2027-"))).toHaveLength(17);
  });

  it("is in date order, with no date and name listed twice", () => {
    const dates = HOLIDAYS.map((h) => h.date);
    expect([...dates].sort()).toEqual(dates);
    const pairs = HOLIDAYS.map((h) => `${h.date}|${h.name}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it("keeps two names on 15 August 2027, as the notice does", () => {
    expect(holidaysOn("2027-08-15").map((h) => h.name)).toEqual([
      "Independence Day",
      "Milad-un-Nabi or Id-e-Milad (Birthday of Prophet Mohammad)",
    ]);
  });

  it("moves Id-ul-Zuha in 2026 to 28 May, as the 22 May 2026 amendment did", () => {
    expect(holidaysOn("2026-05-27")).toEqual([]);
    expect(holidaysOn("2026-05-28").map((h) => h.name)).toEqual(["Id-ul-Zuha (Bakrid)"]);
  });

  it("finds the holidays in a range, both ends included", () => {
    expect(holidaysBetween("2027-01-01", "2027-01-31").map((h) => h.name)).toEqual(["Republic Day"]);
    expect(holidaysBetween("2027-01-26", "2027-01-26").map((h) => h.date)).toEqual(["2027-01-26"]);
    expect(holidaysBetween("2027-01-27", "2027-03-09")).toEqual([]);
  });

  it("returns a range that spans the two years in date order", () => {
    const span = holidaysBetween("2026-12-01", "2027-01-31");
    expect(span.map((h) => h.date)).toEqual(["2026-12-25", "2027-01-26"]);
  });

  it("says which dates have a list, and which do not", () => {
    expect(holidayYearCovered("2026-06-01")).toBe(true);
    expect(holidayYearCovered("2027-12-31")).toBe(true);
    expect(holidayYearCovered("2028-01-01")).toBe(false);
    expect(holidayYearCovered("2025-12-31")).toBe(false);
  });
});
