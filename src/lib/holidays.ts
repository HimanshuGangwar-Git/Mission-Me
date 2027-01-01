// Public holidays for the calendar's optional holiday layer. Pure data and lookups: no network, no database.
//
// Source: the Government of India's list of gazetted (public) holidays for central government offices in
// Delhi and New Delhi: Annexure-I of the Department of Personnel and Training (DoPT) holiday memorandum.
//   - 2026: DoPT office memorandum F. No. 12/2/2023-JCA dated 3 July 2025. Id-ul-Zuha (Bakrid) was moved
//     from 27 May to 28 May 2026 for Delhi by office memorandum F. No. 12/3/2023-JCA dated 22 May 2026.
//   - 2027: DoPT office memorandum F. No. 12/2/2023-JCA dated 16 July 2026.
// Years covered: 2026 and 2027 only. A year is added here only once its official list is published.
// Checks: the 2027 dates match a text copy of the list in a news article that cites the same memorandum.
// The 2026 dates were read from the scanned notice, and the Bakrid change and several other dates were
// confirmed against secondary reports. Festival dates depend on the moon, and the notices say the
// government may move them. Restricted holidays and state holidays are not included.
//
// The 2026 spelling of "Janmashtami (Vaishnav)" was hard to read in the scan, so the 2027 spelling is used.

/** One public holiday: its local date ("YYYY-MM-DD") and the name the notice gives it. */
export type Holiday = { date: string; name: string };

/** The years this list covers. Dates in other years show no holiday. */
export const HOLIDAY_YEARS: readonly number[] = [2026, 2027];

/** Where the list comes from, for display and for the build notes. */
export const HOLIDAY_SOURCE =
  "Government of India list of public holidays for central government offices in Delhi (DoPT memorandums of 3 July 2025 with the 22 May 2026 amendment, and 16 July 2026).";

/** In date order. Two names can share a date (15 August 2027). */
export const HOLIDAYS: readonly Holiday[] = [
  // 2026
  { date: "2026-01-26", name: "Republic Day" },
  { date: "2026-03-04", name: "Holi" },
  { date: "2026-03-21", name: "Id-ul-Fitr" },
  { date: "2026-03-26", name: "Ram Navami" },
  { date: "2026-03-31", name: "Mahavir Jayanti" },
  { date: "2026-04-03", name: "Good Friday" },
  { date: "2026-05-01", name: "Buddha Purnima" },
  { date: "2026-05-28", name: "Id-ul-Zuha (Bakrid)" },
  { date: "2026-06-26", name: "Muharram" },
  { date: "2026-08-15", name: "Independence Day" },
  { date: "2026-08-26", name: "Milad-un-Nabi or Id-e-Milad (Birthday of Prophet Mohammad)" },
  { date: "2026-09-04", name: "Janmashtami (Vaishnav)" },
  { date: "2026-10-02", name: "Mahatma Gandhi's Birthday" },
  { date: "2026-10-20", name: "Dussehra" },
  { date: "2026-11-08", name: "Diwali (Deepavali)" },
  { date: "2026-11-24", name: "Guru Nanak's Birthday" },
  { date: "2026-12-25", name: "Christmas Day" },
  // 2027
  { date: "2027-01-26", name: "Republic Day" },
  { date: "2027-03-10", name: "Id-ul-Fitr" },
  { date: "2027-03-23", name: "Holi" },
  { date: "2027-03-26", name: "Good Friday" },
  { date: "2027-04-15", name: "Ram Navami" },
  { date: "2027-04-19", name: "Mahavir Jayanti" },
  { date: "2027-05-17", name: "Id-ul-Zuha (Bakrid)" },
  { date: "2027-05-20", name: "Buddha Purnima" },
  { date: "2027-06-16", name: "Muharram" },
  { date: "2027-08-15", name: "Independence Day" },
  { date: "2027-08-15", name: "Milad-un-Nabi or Id-e-Milad (Birthday of Prophet Mohammad)" },
  { date: "2027-08-25", name: "Janmashtami (Vaishnav)" },
  { date: "2027-10-02", name: "Mahatma Gandhi's Birthday" },
  { date: "2027-10-09", name: "Dussehra (Vijaya Dashmi)" },
  { date: "2027-10-29", name: "Diwali (Deepavali)" },
  { date: "2027-11-14", name: "Guru Nanak's Birthday" },
  { date: "2027-12-25", name: "Christmas Day" },
];

/** True when the list has a year for this date. */
export function holidayYearCovered(dateKey: string): boolean {
  return HOLIDAY_YEARS.includes(Number(dateKey.slice(0, 4)));
}

/** The public holidays on one local date, in list order. Empty when there are none. */
export function holidaysOn(dateKey: string): Holiday[] {
  return HOLIDAYS.filter((h) => h.date === dateKey);
}

/** The public holidays from `from` to `to`, both dates included, in date order. */
export function holidaysBetween(from: string, to: string): Holiday[] {
  return HOLIDAYS.filter((h) => h.date >= from && h.date <= to);
}
