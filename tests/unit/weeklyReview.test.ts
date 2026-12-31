import { describe, expect, it } from "vitest";
import { weeklyReview, type WeekDay } from "@/lib/weeklyReview";

const blank = (date: string): WeekDay => ({
  date,
  score: null,
  restDay: false,
  missionsDone: 0,
  missionsChosen: 0,
  tasksDone: 0,
  tasksPlanned: 0,
  habitsDone: 0,
  habitsDue: 0,
  debriefDone: false,
});

const week = [
  "2027-01-11",
  "2027-01-12",
  "2027-01-13",
  "2027-01-14",
  "2027-01-15",
  "2027-01-16",
  "2027-01-17",
];

describe("weekly review numbers", () => {
  it("averages only scored days that are not rest days", () => {
    const days = [
      { ...blank(week[0]!), score: 80 },
      { ...blank(week[1]!), score: 60 },
      { ...blank(week[2]!), score: 10, restDay: true }, // rest day, not scored
      { ...blank(week[3]!), score: null }, // not enough data
    ];
    const review = weeklyReview(days);
    expect(review.scoredDays).toBe(2);
    expect(review.averageScore).toBe(70);
    expect(review.best).toEqual({ date: week[0], score: 80 });
    expect(review.lowest).toEqual({ date: week[1], score: 60 });
  });

  it("has no average or best day when nothing is scored", () => {
    const review = weeklyReview([blank(week[0]!)]);
    expect(review.averageScore).toBeNull();
    expect(review.best).toBeNull();
    expect(review.lowest).toBeNull();
  });

  it("works out completion rates from the week's totals, and leaves a rate null when nothing was planned", () => {
    const days = [
      { ...blank(week[0]!), missionsDone: 2, missionsChosen: 3, habitsDone: 1, habitsDue: 2 },
      { ...blank(week[1]!), missionsDone: 1, missionsChosen: 3, habitsDone: 2, habitsDue: 2 },
    ];
    const review = weeklyReview(days);
    expect(review.missionRate).toBeCloseTo(0.5);
    expect(review.habitRate).toBeCloseTo(0.75);
    expect(review.taskRate).toBeNull();
  });
});

describe("what went well and what slipped", () => {
  it("lists a strong part as went well, with its real numbers", () => {
    const days = [{ ...blank(week[0]!), missionsDone: 3, missionsChosen: 3 }];
    const review = weeklyReview(days);
    expect(review.wentWell).toContain("Missions: 3 of 3 missions done (100%).");
    expect(review.slipped).toEqual([]);
  });

  it("lists a weak part as slipped, with its real numbers", () => {
    const days = [{ ...blank(week[0]!), habitsDone: 1, habitsDue: 5 }];
    const review = weeklyReview(days);
    expect(review.slipped).toContain("Habits: 1 of 5 habits done (20%).");
  });

  it("notes a debrief done on most days, and a debrief missed on most days", () => {
    const done = week.map((d) => ({ ...blank(d), debriefDone: true }));
    expect(weeklyReview(done).wentWell).toContain("You did the debrief on 7 of 7 days.");

    const missed = [{ ...blank(week[0]!), score: 40, debriefDone: true }];
    expect(weeklyReview(missed).slipped).toContain("The debrief was done on only 1 of 7 days.");
  });

  it("does not report a missed debrief when the week has no scored days", () => {
    expect(weeklyReview([blank(week[0]!)]).slipped).toEqual([]);
  });
});

describe("one change for next week", () => {
  it("targets the weakest measured part", () => {
    const days = [{ ...blank(week[0]!), missionsDone: 3, missionsChosen: 3, habitsDone: 0, habitsDue: 4 }];
    expect(weeklyReview(days).change).toBe("Pick the one habit you miss most and make it smaller next week.");
  });

  it("suggests a change for missions when missions are the weakest", () => {
    const days = [{ ...blank(week[0]!), missionsDone: 0, missionsChosen: 3, habitsDone: 3, habitsDue: 3 }];
    expect(weeklyReview(days).change).toBe("Choose two missions on busy days, not three.");
  });

  it("suggests no change when there is no data, rather than inventing one", () => {
    expect(weeklyReview([blank(week[0]!)]).change).toBeNull();
  });

  it("suggests the debrief habit when the debrief was missed on a scored day", () => {
    const days = [{ ...blank(week[0]!), score: 50 }];
    expect(weeklyReview(days).change).toBe("Do the debrief at the same time on at least five days next week.");
  });
});
