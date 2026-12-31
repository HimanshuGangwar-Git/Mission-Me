// Habit logic: which habits are due, and streaks with 2 rest passes a month,
// so one bad day does not break everything.

import { addDays, dayOfMonth, weekdayMondayFirst } from "./time";

export type HabitForLogic = {
  id: string;
  frequency: "daily" | "weekly" | "times_per_week";
  times_per_week: number | null;
};

/** Monday of the week containing `dateKey`. */
export function weekStart(dateKey: string): string {
  return addDays(dateKey, -weekdayMondayFirst(dateKey));
}

/**
 * Habits due on `today`. Daily habits are always due. A times-per-week habit is due
 * until it has been done as often as its target this week.
 */
export function dueToday<T extends HabitForLogic>(
  habits: T[],
  logs: Array<{ habit_id: string; log_date: string; done: boolean }>,
  today: string,
): T[] {
  const start = weekStart(today);
  return habits.filter((h) => {
    if (h.frequency === "daily") return true;
    if (h.frequency === "weekly") {
      return !logs.some((l) => l.habit_id === h.id && l.done && l.log_date >= start && l.log_date <= today);
    }
    const target = h.times_per_week ?? 1;
    const doneThisWeek = logs.filter((l) => l.habit_id === h.id && l.done && l.log_date >= start && l.log_date <= today).length;
    return doneThisWeek < target;
  });
}

/**
 * Current streak in days for a daily habit. A missed day uses one of the 2 rest passes
 * of its calendar month. Once passes run out, a miss ends the streak.
 */
export function dailyStreak(doneDates: Set<string>, today: string, lookbackDays = 120): number {
  // Walk back from today. A miss only counts once a done day is found further back,
  // so trailing misses never inflate the streak.
  let streak = 0;
  let pendingMisses = 0;
  const passesUsed = new Map<string, number>(); // "YYYY-MM" -> passes used
  for (let i = 0; i < lookbackDays; i++) {
    const date = addDays(today, -i);
    if (doneDates.has(date)) {
      streak += pendingMisses + 1;
      pendingMisses = 0;
      continue;
    }
    if (i === 0) continue; // today is not over yet, so an empty today does not break the streak
    const month = date.slice(0, 7);
    const used = passesUsed.get(month) ?? 0;
    if (used >= 2) break;
    passesUsed.set(month, used + 1);
    pendingMisses++;
  }
  return streak;
}

export { dayOfMonth };
