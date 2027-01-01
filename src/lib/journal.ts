// Journal rules that do not touch the screen or the database.
// One entry per day. The prompt is picked from a fixed list by date, and it is saved with the entry.

import { dayNumber } from "./time";

export const JOURNAL_LIMITS = {
  body: 10_000,
  gratitudeItems: 3,
  gratitudeEach: 200,
  photos: 4,
} as const;

export const PROMPTS: readonly string[] = [
  "What made you smile today, even briefly?",
  "What is one thing you learned this week?",
  "Who did you appreciate today, and why?",
  "What felt hard today, and what helped a little?",
  "What would make tomorrow a good day?",
  "What are you looking forward to this month?",
  "Describe a small moment you want to remember.",
  "What did you do today that your future self will thank you for?",
  "Where did your energy go today?",
  "What is something you are proud of this week?",
  "What is a worry you can set down for tonight?",
  "What did you notice outside today?",
  "Which habit helped you most recently?",
  "What would you tell a friend who had today?",
  "What is one small kindness you did or received?",
  "What did you postpone, and what is the smallest next step?",
  "What surprised you this week?",
  "When did you feel most like yourself today?",
  "What do you want more of in your days?",
  "What is one thing you would change about this week?",
  "Who or what helped you get through a tough moment recently?",
  "What did you eat, drink or move today that felt good?",
  "What is a place that calms you down?",
  "What is a goal you moved forward a little this week?",
  "What did you create, fix or finish recently?",
  "Which conversation stayed with you?",
  "What is one thing you are curious about right now?",
  "What did today teach you about your limits?",
  "What would a perfect ordinary evening look like?",
  "What is one thing you can let go of this weekend?",
];

/** The prompt for a date. `skip` moves to another prompt, for the "Another prompt" button. */
export function promptFor(dateKey: string, skip = 0): string {
  const count = PROMPTS.length;
  const index = (((dayNumber(dateKey) + skip) % count) + count) % count;
  return PROMPTS[index]!;
}

/** Trims gratitude lines, drops empty ones, and keeps at most three. */
export function cleanGratitude(items: readonly string[]): string[] {
  return items
    .map((item) => item.trim().replace(/\s+/g, " ").slice(0, JOURNAL_LIMITS.gratitudeEach))
    .filter((item) => item.length > 0)
    .slice(0, JOURNAL_LIMITS.gratitudeItems);
}

/** Trims the entry body and caps its length. Line breaks are kept. */
export function cleanBody(text: string): string {
  return text.replace(/\r\n/g, "\n").trim().slice(0, JOURNAL_LIMITS.body);
}

export function isEntryEmpty(entry: { body: string; gratitude: readonly string[]; photo_paths: readonly string[] }): boolean {
  return entry.body.trim() === "" && entry.gratitude.length === 0 && entry.photo_paths.length === 0;
}

/** Case-insensitive search across the prompt, the body and the gratitude lines. */
export function entryMatches(entry: { prompt: string; body: string; gratitude: readonly string[] }, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  return [entry.prompt, entry.body, ...entry.gratitude].some((text) => text.toLowerCase().includes(needle));
}

/** The first line or so of an entry, for lists. */
export function entryPreview(body: string, maxChars = 140): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > maxChars ? `${flat.slice(0, maxChars).trimEnd()}…` : flat;
}

/** Newest entry date first. Returns a new array. */
export function sortEntriesNewestFirst<T extends { entry_date: string }>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => b.entry_date.localeCompare(a.entry_date));
}
