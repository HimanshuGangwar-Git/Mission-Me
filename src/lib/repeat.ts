// Repeat rules for tasks. Dates are "YYYY-MM-DD" in the app's day.

import { addDays, daysInMonth, dayOfMonth, weekdayMondayFirst } from "./time";

export type RepeatRule =
  | { kind: "none" }
  | { kind: "daily" }
  | { kind: "weekly"; days: number[] } // 0 = Monday ... 6 = Sunday, at least one day
  | { kind: "monthly"; day: number } // 1..31, short months use their last day
  | { kind: "every_days"; interval: number }; // 2..365

export function dayDifference(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = to.split("-").map(Number) as [number, number, number];
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

/** True when a task that starts on `startDate` with this rule falls on `date`. */
export function occursOn(rule: RepeatRule, startDate: string, date: string): boolean {
  if (rule.kind === "none") return date === startDate;
  if (dayDifference(startDate, date) < 0) return false;

  switch (rule.kind) {
    case "daily":
      return true;
    case "weekly":
      return rule.days.includes(weekdayMondayFirst(date));
    case "monthly": {
      const target = Math.min(rule.day, daysInMonth(date));
      return dayOfMonth(date) === target;
    }
    case "every_days":
      return dayDifference(startDate, date) % rule.interval === 0;
  }
}

/** The next date after `after` on which the rule occurs, or null for a one-off task. */
export function nextOccurrence(rule: RepeatRule, startDate: string, after: string): string | null {
  if (rule.kind === "none") return null;
  let candidate = addDays(after, 1);
  // Every rule repeats within 366 days, so this bound always finds a date.
  for (let i = 0; i < 400; i++) {
    if (occursOn(rule, startDate, candidate)) return candidate;
    candidate = addDays(candidate, 1);
  }
  return null;
}

export function describeRepeat(rule: RepeatRule): string {
  switch (rule.kind) {
    case "none":
      return "Does not repeat";
    case "daily":
      return "Every day";
    case "weekly": {
      const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
      return `Every ${rule.days.map((d) => names[d]).join(", ")}`;
    }
    case "monthly":
      return `Monthly on day ${rule.day}`;
    case "every_days":
      return `Every ${rule.interval} days`;
  }
}
