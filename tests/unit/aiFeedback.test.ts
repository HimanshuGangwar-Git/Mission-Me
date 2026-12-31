import { describe, expect, it } from "vitest";
import {
  buildAiPayload,
  canCallAi,
  checkAiFeedback,
  decideFeedbackSource,
  needsAiCall,
  numbersInText,
  usageMonth,
  type AiDayInput,
  type AiPayload,
} from "@/lib/aiFeedback";

const day: AiDayInput = {
  date: "2027-01-14",
  score: 64,
  scoredDays: 3,
  missionsDone: 2,
  missionsChosen: 3,
  tasksDone: 4,
  tasksPlanned: 6,
  habitsDone: 1,
  habitsDue: 3,
  waterMl: 1500,
  sleepMinutes: 420,
  workoutMinutes: 0,
  mood: 4,
  energy: 3,
  note: "Argued with my sister about money. Spent 1200 on shoes.",
  moneyLogged: true,
  withinSafe: false,
};

const payload = (scoredDays = 3): AiPayload =>
  buildAiPayload({ ...day, scoredDays }, { journal: true, money: true });

const good = {
  summary: "Two of three missions done, with a score of 64.",
  wentWell: ["You finished 2 of 3 missions."],
  slipped: ["Habits: 1 of 3 done."],
  pattern: null,
  tomorrowAction: "Do the habit you missed first thing.",
};

describe("privacy: what is sent to Claude", () => {
  it("sends no journal text and no money facts when both switches are off", () => {
    const sent = buildAiPayload(day, { journal: false, money: false });
    const json = JSON.stringify(sent);
    expect(json).not.toContain("sister");
    expect(json).not.toContain("1200");
    expect(sent).not.toHaveProperty("journal");
    expect(sent).not.toHaveProperty("money");
  });

  it("sends the journal note only when its switch is on", () => {
    const sent = buildAiPayload(day, { journal: true, money: false });
    expect(sent.journal?.note).toContain("sister");
    expect(sent).not.toHaveProperty("money");
  });

  it("sends money facts without amounts or categories when its switch is on", () => {
    const sent = buildAiPayload(day, { journal: false, money: true });
    expect(sent.money).toEqual({ logged: true, withinSafe: false });
    expect(JSON.stringify(sent)).not.toContain("1200");
  });

  it("always sends the day's numbers, but not the note text", () => {
    const sent = buildAiPayload(day, { journal: false, money: false });
    expect(sent.missions).toEqual({ done: 2, chosen: 3 });
    expect(sent.health.waterMl).toBe(1500);
  });
});

describe("checking the answer", () => {
  it("accepts an answer that only uses numbers we supplied", () => {
    expect(checkAiFeedback(good, payload()).ok).toBe(true);
  });

  it("rejects an answer with a number we did not supply", () => {
    const invented = { ...good, summary: "You were 87% of the way there." };
    expect(checkAiFeedback(invented, payload())).toEqual({ ok: false, reason: "invalid_output" });
  });

  it("rejects a pattern when there are fewer than 7 scored days", () => {
    const withPattern = { ...good, pattern: "You do better on weekdays." };
    expect(checkAiFeedback(withPattern, payload(3)).ok).toBe(false);
    expect(checkAiFeedback(withPattern, payload(7)).ok).toBe(true);
  });

  it("rejects an answer with the wrong shape, extra fields, or text that is too long", () => {
    expect(checkAiFeedback({ summary: "Hi" }, payload()).ok).toBe(false);
    expect(checkAiFeedback({ ...good, extra: "x" }, payload()).ok).toBe(false);
    expect(checkAiFeedback({ ...good, summary: "x".repeat(201) }, payload()).ok).toBe(false);
    expect(checkAiFeedback({ ...good, wentWell: ["a", "b", "c", "d"] }, payload()).ok).toBe(false);
  });

  it("reads commas inside numbers as thousands", () => {
    expect(numbersInText("You spent 2,500 rupees.")).toEqual([2500]);
    expect(numbersInText("3 of 5 done, 2h")).toEqual([3, 5, 2]);
  });
});

describe("choosing the feedback source", () => {
  const success = { ok: true as const, value: good };

  it("uses the AI when it is on, under the limit, and the call worked", () => {
    expect(
      decideFeedbackSource({ aiEnabled: true, usedThisMonth: 4, monthlyLimit: 30, attempt: success }),
    ).toEqual({ source: "ai" });
  });

  it("falls back to rules when the AI is switched off", () => {
    expect(
      decideFeedbackSource({ aiEnabled: false, usedThisMonth: 0, monthlyLimit: 30, attempt: success }),
    ).toEqual({ source: "rules", reason: "disabled" });
  });

  it("falls back to rules when the monthly limit is reached, without calling", () => {
    expect(
      decideFeedbackSource({ aiEnabled: true, usedThisMonth: 30, monthlyLimit: 30, attempt: null }),
    ).toEqual({ source: "rules", reason: "limit_reached" });
    expect(canCallAi(30, 30)).toBe(false);
    expect(canCallAi(29, 30)).toBe(true);
  });

  it("falls back to rules when the API call failed", () => {
    expect(
      decideFeedbackSource({
        aiEnabled: true,
        usedThisMonth: 2,
        monthlyLimit: 30,
        attempt: { ok: false, reason: "api_failed" },
      }),
    ).toEqual({ source: "rules", reason: "api_failed" });
  });

  it("falls back to rules when the answer was not valid", () => {
    expect(
      decideFeedbackSource({
        aiEnabled: true,
        usedThisMonth: 2,
        monthlyLimit: 30,
        attempt: { ok: false, reason: "invalid_output" },
      }),
    ).toEqual({ source: "rules", reason: "invalid_output" });
  });
});

describe("running once per debrief", () => {
  it("calls the AI only when nothing has been saved for the debrief yet", () => {
    expect(needsAiCall({ aiEnabled: true, savedSource: null })).toBe(true);
  });

  it("does not call again once a result, even a fallback, is saved", () => {
    expect(needsAiCall({ aiEnabled: true, savedSource: "ai" })).toBe(false);
    expect(needsAiCall({ aiEnabled: true, savedSource: "rules" })).toBe(false);
  });

  it("does not call when the AI is switched off", () => {
    expect(needsAiCall({ aiEnabled: false, savedSource: null })).toBe(false);
  });
});

describe("usage is counted per calendar month", () => {
  it("uses the first day of the month", () => {
    expect(usageMonth("2027-01-14")).toBe("2027-01-01");
    expect(usageMonth("2027-12-31")).toBe("2027-12-01");
  });
});
