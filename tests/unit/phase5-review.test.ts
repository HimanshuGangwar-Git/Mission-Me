import { describe, expect, it } from "vitest";
import { buildMonthReview, buildYearReview, type ReviewInput } from "@/lib/review/monthly";
import type { HealthLogRow, JournalEntryRow, MoneyEntryRow, TaskRow } from "@/lib/types";

const TODAY = "2027-01-14";
const TARGETS = { sleepMinutes: 480, waterMl: 2500 };

function input(over: Partial<ReviewInput> = {}): ReviewInput {
  return {
    dayEnd: "03:00",
    timezone: "Asia/Kolkata",
    debriefs: [
      { debrief_date: "2027-01-05", score: 70 },
      { debrief_date: "2027-01-06", score: 90 },
      { debrief_date: "2026-12-31", score: 10 },
    ],
    tasks: [] as TaskRow[],
    habitLogs: [{ log_date: "2027-01-05", done: true }],
    health: [] as HealthLogRow[],
    money: [
      { entry_date: "2027-01-05", kind: "expense", amount_paise: 12500, category: "Food", deleted_at: null } as unknown as MoneyEntryRow,
      { entry_date: "2026-12-20", kind: "expense", amount_paise: 99900, category: "Food", deleted_at: null } as unknown as MoneyEntryRow,
    ],
    work: [],
    performance: [],
    journal: [{ entry_date: "2027-01-05", body: "Hi", gratitude: ["Tea"] }] as Array<Pick<JournalEntryRow, "entry_date" | "body" | "gratitude">>,
    learning: [],
    people: [],
    restDays: ["2027-01-07"],
    ...over,
  };
}

describe("month review", () => {
  it("counts only the days and entries inside the month", () => {
    const review = buildMonthReview(input(), "2027-01", TODAY, TARGETS);
    expect(review.status).toBe("current");
    expect(review.daysSoFar).toBe(14);
    expect(review.score.scoredDays).toBe(2);
    expect(review.score.average).toBe(80);
    expect(review.score.best).toEqual({ date: "2027-01-06", score: 90 });
    expect(review.score.lowest).toEqual({ date: "2027-01-05", score: 70 });
    expect(review.habits.checkIns).toBe(1);
    expect(review.restDays).toBe(1);
    expect(review.money.spent).toBe(12500);
    expect(review.money.loggedDays).toBe(1);
    expect(review.journal.daysWritten).toBe(1);
    expect(review.journal.gratitudeItems).toBe(1);
  });

  it("treats a finished month as past, with every day counted", () => {
    const review = buildMonthReview(input(), "2026-12", TODAY, TARGETS);
    expect(review.status).toBe("past");
    expect(review.daysSoFar).toBe(31);
    expect(review.money.spent).toBe(99900);
    expect(review.score.scoredDays).toBe(1);
  });

  it("shows no scores for a month with none", () => {
    const review = buildMonthReview(input({ debriefs: [] }), "2027-01", TODAY, TARGETS);
    expect(review.score.average).toBeNull();
    expect(review.score.best).toBeNull();
  });
});

describe("year review", () => {
  it("has twelve months and totals the year's entries", () => {
    const year = buildYearReview(input(), 2027, TODAY, TARGETS);
    expect(year.months).toHaveLength(12);
    expect(year.totals.scoredDays).toBe(2);
    expect(year.totals.spent).toBe(12500);
    expect(year.totals.journalDays).toBe(1);
  });

  it("names a best month only once a month has enough scored days", () => {
    expect(buildYearReview(input(), 2027, TODAY, TARGETS).totals.bestMonth).toBeNull();
    const many = input({
      debriefs: Array.from({ length: 6 }, (_, i) => ({ debrief_date: `2027-01-0${i + 1}`, score: 60 + i })),
    });
    const best = buildYearReview(many, 2027, TODAY, TARGETS).totals.bestMonth;
    expect(best?.monthKey).toBe("2027-01");
    expect(best?.scoredDays).toBe(6);
  });

  it("marks a year that has finished as past", () => {
    expect(buildYearReview(input(), 2026, TODAY, TARGETS).status).toBe("past");
    expect(buildYearReview(input(), 2027, TODAY, TARGETS).status).toBe("current");
  });
});
