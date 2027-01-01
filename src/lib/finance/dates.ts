// Month arithmetic for the Money module. Pure: no database or browser access.
// Dates are "YYYY-MM-DD" strings in the app's day, so comparing them as text is safe.

/** "2027-01-14" -> "2027-01-01". */
export function monthStartOf(dateKey: string): string {
  return `${dateKey.slice(0, 7)}-01`;
}

/** A number that rises by one each month, so months can be subtracted. */
export function monthIndex(dateKey: string): number {
  return Number(dateKey.slice(0, 4)) * 12 + (Number(dateKey.slice(5, 7)) - 1);
}

/** Whole months from one date's month to another's. Negative when `toKey` is earlier. */
export function monthsBetween(fromKey: string, toKey: string): number {
  return monthIndex(toKey) - monthIndex(fromKey);
}

export function sameMonth(dateKey: string, monthKey: string): boolean {
  return dateKey.slice(0, 7) === monthKey.slice(0, 7);
}

/** The first day of the month `months` after `monthKey` (negative goes back). */
export function addMonths(monthKey: string, months: number): string {
  const index = monthIndex(monthKey) + months;
  const year = Math.floor(index / 12);
  const month = ((index % 12) + 12) % 12 + 1;
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

/** Number of days in the month of `dateKey`. */
export function daysInMonthOf(dateKey: string): number {
  const year = Number(dateKey.slice(0, 4));
  const month = Number(dateKey.slice(5, 7));
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
