// People rules: birthdays, catch-up reminders and gift ideas. No database or screen code here.
// Birthdays are stored as a month and a day, with an optional year.

import { addDays, diffDays, yearOf } from "./time";
import type { PersonRow } from "./types";

export const PEOPLE_LIMITS = { name: 120, relationship: 60, gift: 120, gifts: 30, notes: 2000 } as const;

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Returns the problem with a birthday, or null. A 29 February birthday is allowed. */
export function validBirthday(month: number | null, day: number | null): string | null {
  if (month === null && day === null) return null;
  if (month === null || day === null) return "Enter both the day and the month, or leave both empty.";
  if (!Number.isInteger(month) || month < 1 || month > 12) return "Choose a month.";
  if (!Number.isInteger(day) || day < 1 || day > DAYS_IN_MONTH[month - 1]!) return "That day does not exist in that month.";
  return null;
}

/** The date of a birthday in a given year. 29 February falls on 28 February in years without one. */
export function birthdayIn(year: number, month: number, day: number): string {
  const actualDay = month === 2 && day === 29 && !isLeapYear(year) ? 28 : day;
  return `${year}-${String(month).padStart(2, "0")}-${String(actualDay).padStart(2, "0")}`;
}

/** The next birthday on or after today, and how many days away it is. Null when no birthday is set. */
export function nextBirthday(person: Pick<PersonRow, "birth_month" | "birth_day">, today: string): { date: string; daysUntil: number } | null {
  if (person.birth_month === null || person.birth_day === null) return null;
  const year = yearOf(today);
  let date = birthdayIn(year, person.birth_month, person.birth_day);
  if (date < today) date = birthdayIn(year + 1, person.birth_month, person.birth_day);
  return { date, daysUntil: diffDays(today, date) };
}

/** The age a person turns on their next birthday, when the birth year is known. */
export function turningAge(person: Pick<PersonRow, "birth_year">, birthdayDate: string): number | null {
  if (person.birth_year === null) return null;
  return yearOf(birthdayDate) - person.birth_year;
}

/** Birthdays from today up to `days` ahead, soonest first. */
export function birthdaysWithin(people: readonly PersonRow[], today: string, days: number): Array<{ person: PersonRow; date: string; daysUntil: number }> {
  const out: Array<{ person: PersonRow; date: string; daysUntil: number }> = [];
  for (const person of people) {
    if (person.deleted_at !== null || person.archived) continue;
    const next = nextBirthday(person, today);
    if (next && next.daysUntil <= days) out.push({ person, ...next });
  }
  return out.sort((a, b) => a.daysUntil - b.daysUntil || a.person.name.localeCompare(b.person.name));
}

export type CatchUp =
  | { state: "off" }
  | { state: "never" }
  | { state: "due"; dueOn: string; daysLate: number }
  | { state: "later"; dueOn: string; daysLeft: number };

/**
 * A catch-up is due when the last contact plus the chosen interval has arrived.
 * Someone never contacted, with an interval set, is due straight away.
 */
export function catchUpStatus(person: Pick<PersonRow, "catch_up_days" | "last_contact_on">, today: string): CatchUp {
  if (person.catch_up_days === null) return { state: "off" };
  if (person.last_contact_on === null) return { state: "never" };
  const dueOn = addDays(person.last_contact_on, person.catch_up_days);
  if (dueOn <= today) return { state: "due", dueOn, daysLate: diffDays(dueOn, today) };
  return { state: "later", dueOn, daysLeft: diffDays(today, dueOn) };
}

/** People to get in touch with now: the most overdue first, then those never contacted, by name. */
export function catchUpDue(people: readonly PersonRow[], today: string): PersonRow[] {
  const due: Array<{ person: PersonRow; rank: number; late: number }> = [];
  for (const person of people) {
    if (person.deleted_at !== null || person.archived) continue;
    const status = catchUpStatus(person, today);
    if (status.state === "due") due.push({ person, rank: 0, late: status.daysLate });
    if (status.state === "never") due.push({ person, rank: 1, late: 0 });
  }
  return due
    .sort((a, b) => a.rank - b.rank || b.late - a.late || a.person.name.localeCompare(b.person.name))
    .map((d) => d.person);
}

/** A gift idea trimmed and capped. Empty text gives null. */
export function cleanGiftIdea(text: string): string | null {
  const cleaned = text.trim().replace(/\s+/g, " ").slice(0, PEOPLE_LIMITS.gift);
  return cleaned === "" ? null : cleaned;
}

/** Names sorted without regard to case, for the full list. */
export function peopleByName(people: readonly PersonRow[]): PersonRow[] {
  return people
    .filter((p) => p.deleted_at === null && !p.archived)
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

/** "14 Jan" for a birthday, without the year. */
export function birthdayLabel(month: number | null, day: number | null): string | null {
  if (month === null || day === null) return null;
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${day} ${names[month - 1]}`;
}
