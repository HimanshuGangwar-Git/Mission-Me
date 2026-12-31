import { describe, expect, it } from "vitest";
import { nextOccurrence, occursOn, type RepeatRule } from "@/lib/repeat";

describe("repeating tasks", () => {
  it("one-off task occurs only on its start date", () => {
    expect(occursOn({ kind: "none" }, "2027-01-14", "2027-01-14")).toBe(true);
    expect(occursOn({ kind: "none" }, "2027-01-14", "2027-01-15")).toBe(false);
    expect(nextOccurrence({ kind: "none" }, "2027-01-14", "2027-01-14")).toBeNull();
  });

  it("daily occurs every day from the start date", () => {
    expect(occursOn({ kind: "daily" }, "2027-01-14", "2027-01-13")).toBe(false);
    expect(occursOn({ kind: "daily" }, "2027-01-14", "2027-03-01")).toBe(true);
    expect(nextOccurrence({ kind: "daily" }, "2027-01-14", "2027-01-14")).toBe("2027-01-15");
  });

  it("weekly uses Monday = 0, so Mon and Thu repeat", () => {
    const rule: RepeatRule = { kind: "weekly", days: [0, 3] }; // Monday, Thursday
    expect(occursOn(rule, "2027-01-01", "2027-01-18")).toBe(true); // Monday
    expect(occursOn(rule, "2027-01-01", "2027-01-14")).toBe(true); // Thursday
    expect(occursOn(rule, "2027-01-01", "2027-01-15")).toBe(false); // Friday
    expect(nextOccurrence(rule, "2027-01-01", "2027-01-14")).toBe("2027-01-18");
  });

  it("monthly on day 31 falls back to the last day in short months", () => {
    const rule: RepeatRule = { kind: "monthly", day: 31 };
    expect(occursOn(rule, "2027-01-31", "2027-02-28")).toBe(true);
    expect(occursOn(rule, "2027-01-31", "2027-03-31")).toBe(true);
    expect(occursOn(rule, "2027-01-31", "2027-03-30")).toBe(false);
  });

  it("every 3 days counts from the start date", () => {
    const rule: RepeatRule = { kind: "every_days", interval: 3 };
    expect(occursOn(rule, "2027-01-14", "2027-01-17")).toBe(true);
    expect(occursOn(rule, "2027-01-14", "2027-01-16")).toBe(false);
    expect(nextOccurrence(rule, "2027-01-14", "2027-01-17")).toBe("2027-01-20");
  });
});
