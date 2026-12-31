import { describe, expect, it } from "vitest";
import { addDays, appToday, daysInMonth, formatDate, parseTimeToMinutes, weekdayMondayFirst } from "@/lib/time";
import { formatINR, parseRupeesToPaise } from "@/lib/money";

// IST is UTC+05:30. 14 Jan 2027 01:00 IST = 13 Jan 2027 19:30 UTC.
const ist = (local: string) => {
  // local = "2027-01-14T01:00", interpreted as Asia/Kolkata
  return new Date(`${local}:00+05:30`);
};

describe("3:00 am day-end rule", () => {
  it("work logged at 1 am counts for the day before", () => {
    expect(appToday(ist("2027-01-14T01:00"))).toBe("2027-01-13");
  });
  it("2:59 am still counts for the day before", () => {
    expect(appToday(ist("2027-01-14T02:59"))).toBe("2027-01-13");
  });
  it("exactly 3:00 am starts the new day", () => {
    expect(appToday(ist("2027-01-14T03:00"))).toBe("2027-01-14");
  });
  it("afternoon is the same calendar day", () => {
    expect(appToday(ist("2027-01-14T15:30"))).toBe("2027-01-14");
  });
  it("respects a custom day-end time", () => {
    expect(appToday(ist("2027-01-14T01:00"), "00:00")).toBe("2027-01-14");
  });
  it("handles the new year boundary", () => {
    expect(appToday(ist("2027-01-01T01:00"))).toBe("2026-12-31");
  });
});

describe("time helpers", () => {
  it("parses HH:MM and rejects bad values", () => {
    expect(parseTimeToMinutes("03:00")).toBe(180);
    expect(parseTimeToMinutes("24:00")).toBeNull();
    expect(parseTimeToMinutes("9.30")).toBeNull();
  });
  it("counts days in months and weekdays (Monday first)", () => {
    expect(daysInMonth("2027-02-10")).toBe(28);
    expect(daysInMonth("2028-02-10")).toBe(29);
    expect(weekdayMondayFirst("2027-01-14")).toBe(3); // Thursday
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
    expect(formatDate("2027-01-14")).toBe("14 Jan 2027");
  });
});

describe("money in paise", () => {
  it("formats with Indian digit grouping", () => {
    expect(formatINR(12500000)).toBe("₹1,25,000");
    expect(formatINR(123456789)).toBe("₹12,34,567.89");
    expect(formatINR(12345678900)).toBe("₹12,34,56,789");
    expect(formatINR(100)).toBe("₹1");
    expect(formatINR(5)).toBe("₹0.05");
    expect(formatINR(-2500)).toBe("−₹25");
    expect(formatINR(0)).toBe("₹0");
  });
  it("rejects non-integer paise", () => {
    expect(() => formatINR(10.5)).toThrow();
  });
  it("parses typed rupees into paise", () => {
    expect(parseRupeesToPaise("250")).toBe(25000);
    expect(parseRupeesToPaise("₹1,250.5")).toBe(125050);
    expect(parseRupeesToPaise("Rs 80")).toBe(8000);
    expect(parseRupeesToPaise("1.234")).toBeNull();
    expect(parseRupeesToPaise("abc")).toBeNull();
  });
});
