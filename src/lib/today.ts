import { appToday, DEFAULT_DAY_END } from "./time";
import type { ProfileRow } from "./types";

/** The app's "today" for this profile: its timezone and day-end time. */
export function todayFor(profile: Pick<ProfileRow, "timezone" | "day_end_time">, now: Date = new Date()): string {
  return appToday(now, profile.day_end_time || DEFAULT_DAY_END, profile.timezone || "Asia/Kolkata");
}

export const MODULES = [
  { key: "money", label: "Money", href: "/life/money", note: "Spending, income and safe to spend" },
  { key: "health", label: "Health", href: "/life/health", note: "Sleep, water, workouts, mood and energy" },
  { key: "work", label: "Work", href: "/life/work", note: "Work log and focus timer" },
  { key: "habits", label: "Habits", href: "/life/habits", note: "Daily and weekly habits" },
  { key: "content", label: "Content", href: "/life/content", note: "Ideas, scripts, calendar and results" },
  { key: "journal", label: "Journal", href: "/life/journal", note: "Daily entries, prompts, gratitude and photos" },
  { key: "learning", label: "Learning", href: "/life/learning", note: "Books, courses, skills and progress" },
  { key: "people", label: "People", href: "/life/people", note: "Birthdays, catch-ups and gift ideas" },
  { key: "home", label: "Home & Documents", href: "/life/home", note: "Renewals, warranties, chores, shopping and files" },
] as const;

export type ModuleKey = (typeof MODULES)[number]["key"];

export function isModuleOn(profile: Pick<ProfileRow, "disabled_modules">, key: ModuleKey): boolean {
  return !profile.disabled_modules.includes(key);
}
