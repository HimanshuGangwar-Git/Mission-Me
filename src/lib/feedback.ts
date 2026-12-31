// Rules-based feedback (Phase 1). Built only from real entries. No invented numbers.
// The structure is always: summary, what went well, what slipped, one pattern (7+ days), one action.

import type { FeedbackBlock } from "./types";

export type DayFacts = {
  missionsChosen: number;
  missionsDone: number;
  missionTitlesDone: string[];
  missionTitlesOpen: string[];
  otherTasksDone: number;
  habitsDone: number;
  habitsDue: number;
  waterMl: number | null;
  waterTargetMl: number;
  sleepMinutes: number | null;
  spendLogged: boolean;
  expenseCount: number;
  workMinutes: number;
  debriefCompleted: boolean;
  score: number | null;
};

export type HistoryPoint = { date: string; score: number | null; restDay: boolean };

export function buildFeedback(day: DayFacts, history: HistoryPoint[]): FeedbackBlock {
  const wentWell: string[] = [];
  const slipped: string[] = [];

  if (day.missionsDone > 0) {
    wentWell.push(
      day.missionsDone === day.missionsChosen
        ? `You finished all ${day.missionsChosen} missions.`
        : `You finished ${day.missionsDone} of ${day.missionsChosen} missions: ${day.missionTitlesDone.join(", ")}.`,
    );
  }
  if (day.otherTasksDone > 0) wentWell.push(`${day.otherTasksDone} other task${day.otherTasksDone === 1 ? "" : "s"} done.`);
  if (day.habitsDue > 0 && day.habitsDone === day.habitsDue) wentWell.push("Every habit due today was done.");
  if (day.waterMl !== null && day.waterMl >= day.waterTargetMl) wentWell.push("You reached your water target.");
  if (day.workMinutes > 0) wentWell.push(`You logged ${formatMinutes(day.workMinutes)} of work.`);
  if (day.spendLogged) wentWell.push("You logged your spending.");

  if (day.missionTitlesOpen.length > 0) slipped.push(`Not finished: ${day.missionTitlesOpen.join(", ")}.`);
  if (day.habitsDue > day.habitsDone) slipped.push(`${day.habitsDue - day.habitsDone} habit${day.habitsDue - day.habitsDone === 1 ? "" : "s"} not done.`);
  if (day.waterMl !== null && day.waterMl < day.waterTargetMl) slipped.push(`Water was ${day.waterMl} ml of your ${day.waterTargetMl} ml target.`);
  if (day.sleepMinutes !== null && day.sleepMinutes < 360) slipped.push("Sleep was under 6 hours.");
  if (!day.spendLogged) slipped.push("No spending logged and no 'no spend' confirmed.");

  const summary =
    day.score === null
      ? "Not enough logged today to describe the day. Log a few things tomorrow to get feedback."
      : day.missionsChosen > 0 && day.missionsDone === day.missionsChosen
        ? "A day where you delivered what you set out to do."
        : day.missionsDone > 0
          ? "A mixed day: some missions moved forward, some did not."
          : "A quiet day with little finished against your missions.";

  // Pattern: only with at least 7 scored days in the history.
  const scored = history.filter((h) => h.score !== null && !h.restDay);
  let pattern: string | null = null;
  if (scored.length >= 7) {
    const avg = Math.round(scored.reduce((a, h) => a + (h.score ?? 0), 0) / scored.length);
    const byWeekday = new Map<number, number[]>();
    for (const h of scored) {
      const d = new Date(`${h.date}T00:00:00Z`).getUTCDay();
      byWeekday.set(d, [...(byWeekday.get(d) ?? []), h.score ?? 0]);
    }
    const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    let worst: { day: number; avg: number; n: number } | null = null;
    for (const [d, list] of byWeekday) {
      if (list.length < 2) continue;
      const a = list.reduce((x, y) => x + y, 0) / list.length;
      if (!worst || a < worst.avg) worst = { day: d, avg: a, n: list.length };
    }
    if (worst && worst.avg < avg - 10) {
      pattern = `${names[worst.day]}s are your lowest days: average ${Math.round(worst.avg)} against ${avg} overall, over ${worst.n} days.`;
    }
  }

  let tomorrowAction: string;
  if (day.missionTitlesOpen.length > 0) {
    tomorrowAction = `Start with "${day.missionTitlesOpen[0]}" before anything else.`;
  } else if (day.sleepMinutes !== null && day.sleepMinutes < 360) {
    tomorrowAction = "Set your wind-down 30 minutes earlier tonight.";
  } else if (day.waterMl !== null && day.waterMl < day.waterTargetMl) {
    tomorrowAction = "Keep a water bottle on your desk and log each refill.";
  } else {
    tomorrowAction = "Pick the three missions for tomorrow before you start your day.";
  }

  return { summary, wentWell, slipped, pattern, tomorrowAction };
}

export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
