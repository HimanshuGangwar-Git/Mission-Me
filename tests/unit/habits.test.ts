import { describe, expect, it } from "vitest";
import { dailyStreak, dueToday } from "@/lib/habits";

describe("habits", () => {
  it("daily habits are always due", () => {
    expect(dueToday([{ id: "a", frequency: "daily", times_per_week: null }], [], "2027-01-14")).toHaveLength(1);
  });

  it("times-per-week habit stops being due after reaching its target", () => {
    const habits = [{ id: "a", frequency: "times_per_week" as const, times_per_week: 2 }];
    const logs = [
      { habit_id: "a", log_date: "2027-01-11", done: true }, // Monday of the same week
      { habit_id: "a", log_date: "2027-01-12", done: true },
    ];
    expect(dueToday(habits, logs, "2027-01-14")).toHaveLength(0);
    expect(dueToday(habits, logs.slice(0, 1), "2027-01-14")).toHaveLength(1);
  });

  it("a missed day uses a rest pass instead of breaking the streak", () => {
    const done = new Set(["2027-01-12", "2027-01-11", "2027-01-09"]); // 10 Jan missed
    // 13 is empty but not over yet. 12 and 11 done, 10 uses pass 1, 9 done. 8 and 7 are trailing misses and do not count.
    expect(dailyStreak(done, "2027-01-13")).toBe(4);
  });

  it("a third miss in one month ends the streak", () => {
    // 12 and 11 use both passes of January, 10 is done, so the streak is 3. 9 is a third miss and ends it.
    const done = new Set(["2027-01-10"]);
    expect(dailyStreak(done, "2027-01-13")).toBe(3);
  });
});
