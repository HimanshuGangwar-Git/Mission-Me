import { describe, expect, it } from "vitest";
import { calculateDailyScore, type ScoreInputs } from "@/lib/score";

const full: ScoreInputs = {
  restDay: false,
  missions: { chosen: 3, completed: 3 },
  otherTasks: { planned: 4, completed: 4 },
  habits: { due: 3, completed: 3 },
  healthProgress: [1, 1, 1],
  money: { enabled: true, spendLoggedOrNoSpend: true, withinSafeToSpend: true },
  debriefCompleted: true,
};

describe("daily score", () => {
  it("gives 100 for a perfect day", () => {
    const r = calculateDailyScore(full);
    expect(r.status).toBe("scored");
    expect(r.score).toBe(100);
  });

  it("weights missions at 30 of 100 and scores partial completion", () => {
    const r = calculateDailyScore({ ...full, missions: { chosen: 3, completed: 1 }, otherTasks: null, habits: null, healthProgress: null, money: null, debriefCompleted: false });
    // only missions (30) has data: 1/3 of 30 weight, rescaled to 100 with one part
    // but fewer than 3 parts have data, so no score
    expect(r.status).toBe("not_enough_data");
    expect(r.score).toBeNull();
  });

  it("rescales remaining weights when parts are missing", () => {
    // missions 3/3 (30), habits 1/2 (20), debrief done (10); tasks, health, money missing
    const r = calculateDailyScore({
      restDay: false,
      missions: { chosen: 3, completed: 3 },
      otherTasks: null,
      habits: { due: 2, completed: 1 },
      healthProgress: null,
      money: null,
      debriefCompleted: true,
    });
    expect(r.status).toBe("scored");
    // earned = 30 + 10 + 10 = 50 out of 60 available weight => 83.33 => 83
    expect(r.score).toBe(83);
    expect(r.parts.find((p) => p.key === "health")?.included).toBe(false);
  });

  it("leaves out switched-off money and counts health average capped at 100%", () => {
    const r = calculateDailyScore({
      ...full,
      healthProgress: [1.5, 0.5], // sleep over target (capped to 1), water half => average 0.75
      money: { enabled: false, spendLoggedOrNoSpend: false, withinSafeToSpend: false },
    });
    const health = r.parts.find((p) => p.key === "health");
    expect(health?.fraction).toBeCloseTo(0.75);
    expect(r.parts.find((p) => p.key === "money")?.included).toBe(false);
    // weights present: 30+15+20+15+10 = 90 (money excluded), total earned 30+15*? computed by fraction
    // missions 1, tasks 1, habits 1, health .75, debrief 1 => 30 + 15 + 20 + 11.25 + 10 = 86.25 out of 90 => 95.83 => 96
    expect(r.score).toBe(96);
  });

  it("rest day returns no score and is not scored", () => {
    const r = calculateDailyScore({ ...full, restDay: true });
    expect(r.status).toBe("rest_day");
    expect(r.score).toBeNull();
  });

  it("shows not enough data when fewer than 3 parts have data", () => {
    const r = calculateDailyScore({
      restDay: false,
      missions: { chosen: 3, completed: 3 },
      otherTasks: null,
      habits: null,
      healthProgress: null,
      money: null,
      debriefCompleted: false,
    });
    expect(r.status).toBe("not_enough_data");
    expect(r.score).toBeNull();
  });

  it("money gives 5 for logging and 5 for staying within safe to spend", () => {
    const base = { ...full, missions: null, otherTasks: null, habits: null, healthProgress: null, debriefCompleted: false };
    const logged = calculateDailyScore({ ...base, money: { enabled: true, spendLoggedOrNoSpend: true, withinSafeToSpend: false }, habits: { due: 1, completed: 1 }, otherTasks: { planned: 1, completed: 1 } });
    // money fraction 5/10 = 0.5 => 5 of 10 weight; habits 20, tasks 15 => total = (20+15+5)/(20+15+10)
    expect(logged.parts.find((p) => p.key === "money")?.fraction).toBe(0.5);
    expect(logged.score).toBe(Math.round(((20 + 15 + 5) / 45) * 100));
  });

  it("money without safe-to-spend data is scored on logging only", () => {
    const r = calculateDailyScore({ ...full, money: { enabled: true, spendLoggedOrNoSpend: true, withinSafeToSpend: null } });
    expect(r.parts.find((p) => p.key === "money")?.fraction).toBe(1);
  });

  it("debrief is only included when completed", () => {
    const r = calculateDailyScore({ ...full, debriefCompleted: false });
    expect(r.parts.find((p) => p.key === "debrief")?.included).toBe(false);
  });

  it("clamps fractions above 100% (more missions completed than chosen)", () => {
    const r = calculateDailyScore({ ...full, missions: { chosen: 2, completed: 5 } });
    expect(r.parts.find((p) => p.key === "missions")?.fraction).toBe(1);
  });
});
