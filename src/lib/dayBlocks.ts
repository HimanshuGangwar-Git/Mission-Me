// Turns a day's tasks and the profile's sleep times into the blocks shown on the day dial.
// Pure functions only: no React, no network.

/** One block on the day dial. `inPills` blocks get a button under the dial; sleep does not. */
export type DialEntry = {
  id: string;
  name: string;
  /** Fractional hours from midnight, 0 to 24. */
  startHour: number;
  /** Fractional hours. Below startHour when sleep crosses midnight; above 24 when a task runs past midnight. */
  endHour: number;
  /** A CSS colour, for example var(--arc-work). */
  color: string;
  inPills: boolean;
};

/** The task fields the dial needs. */
export type DayTask = {
  id: string;
  title: string;
  life_area: string | null;
  planned_time: string | null;
  estimated_minutes: number | null;
};

/** A task with a time but no length is drawn this long. */
export const DEFAULT_BLOCK_MINUTES = 30;

/**
 * "HH:MM" or "HH:MM:SS" to fractional hours (10:30 becomes 10.5).
 * @returns null when the text is not a valid time.
 */
export function hourOfTime(text: string | null | undefined): number | null {
  if (!text) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(text.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours + minutes / 60;
}

/**
 * The arc colour for a block. Work, health and content have their own colours.
 * Money, personal and anything else share the personal and money colour.
 */
export function blockColour(lifeArea: string | null): string {
  // Case does not matter: "Work" and "work" get the same colour.
  switch (lifeArea?.toLowerCase() ?? null) {
    case "work":
      return "var(--arc-work)";
    case "health":
      return "var(--arc-health)";
    case "content":
      return "var(--arc-content)";
    default:
      return "var(--arc-money)";
  }
}

/**
 * Builds the day's dial entries: sleep (from the wake and sleep times) and one block per task
 * that has a planned time. Tasks without a time are not on the dial.
 * @param input.tasks The day's tasks.
 * @param input.wakeTime The wake-up time from the profile, or null.
 * @param input.sleepTime The bedtime from the profile, or null.
 * @returns The entries in the order: sleep first, then tasks by their start time.
 */
export function buildDayEntries(input: { tasks: ReadonlyArray<DayTask>; wakeTime: string | null; sleepTime: string | null }): DialEntry[] {
  const entries: DialEntry[] = [];
  const sleepStart = hourOfTime(input.sleepTime);
  const wakeUp = hourOfTime(input.wakeTime);
  if (sleepStart !== null && wakeUp !== null) {
    entries.push({ id: "sleep", name: "Sleep", startHour: sleepStart, endHour: wakeUp, color: "var(--arc-sleep)", inPills: false });
  }
  const timed: DialEntry[] = [];
  for (const task of input.tasks) {
    const start = hourOfTime(task.planned_time);
    if (start === null) continue;
    const minutes = task.estimated_minutes !== null && task.estimated_minutes > 0 ? task.estimated_minutes : DEFAULT_BLOCK_MINUTES;
    timed.push({ id: task.id, name: task.title, startHour: start, endHour: start + minutes / 60, color: blockColour(task.life_area), inPills: true });
  }
  timed.sort((a, b) => a.startHour - b.startHour || a.id.localeCompare(b.id));
  return [...entries, ...timed];
}

/**
 * The Today title, for example "Friday 1 January" (en-IN, as in the design).
 * @param dateKey A calendar date as "YYYY-MM-DD" (already in the user's timezone).
 * @returns The formatted date. Noon UTC is used so the date never shifts.
 */
export function formatDayTitle(dateKey: string): string {
  const noonUtc = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(noonUtc.getTime())) return dateKey;
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(noonUtc);
  // Built from parts: the en-IN pattern puts a comma after the weekday, and the design has none.
  return `${part({ weekday: "long" })} ${part({ day: "numeric" })} ${part({ month: "long" })}`;
}
