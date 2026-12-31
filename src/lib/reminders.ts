// Reminder rules: which reminders are due right now. Pure logic. The scheduler calls this
// every few minutes, and it decides nothing about delivery.

export type ReminderKind = "morning" | "tasks" | "habits" | "debrief";

export const REMINDER_KINDS: ReminderKind[] = ["morning", "tasks", "habits", "debrief"];

/** How long after its time a reminder can still be sent. Matches how often the scheduler runs. */
export const REMINDER_WINDOW_MINUTES = 15;

export type ReminderSettings = {
  /** Only switched-on reminders are ever sent. Off by default. */
  enabled: Record<ReminderKind, boolean>;
  /** Minutes after midnight, for example 07:30 is 450. */
  times: Record<ReminderKind, number>;
  quietStart: number;
  quietEnd: number;
  /** At most this many reminders per day, across all kinds. */
  dailyMax: number;
};

export type ReminderFacts = {
  nowMinutes: number;
  /** Kinds already sent today. */
  sentToday: ReminderKind[];
  openTasks: number;
  habitsLeft: number;
  debriefDone: boolean;
};

/** True during quiet hours. Quiet hours can cross midnight, for example 22:00 to 07:00. */
export function inQuietHours(now: number, start: number, end: number): boolean {
  if (start === end) return false;
  if (start < end) return now >= start && now < end;
  return now >= start || now < end;
}

/** True within the window after a reminder's time. The end is not included. */
export function inReminderWindow(now: number, at: number): boolean {
  return now >= at && now < at + REMINDER_WINDOW_MINUTES;
}

/** A reminder is only sent when there is something to say. */
function hasContent(kind: ReminderKind, facts: ReminderFacts): boolean {
  switch (kind) {
    case "morning":
      return true;
    case "tasks":
      return facts.openTasks > 0;
    case "habits":
      return facts.habitsLeft > 0;
    case "debrief":
      return !facts.debriefDone;
  }
}

/**
 * The reminders to send now. Nothing is sent during quiet hours, after the daily maximum,
 * twice in one day, or when there is nothing to say.
 */
export function dueReminders(settings: ReminderSettings, facts: ReminderFacts): ReminderKind[] {
  if (inQuietHours(facts.nowMinutes, settings.quietStart, settings.quietEnd)) return [];
  const remaining = settings.dailyMax - facts.sentToday.length;
  if (remaining <= 0) return [];

  const due = REMINDER_KINDS.filter(
    (kind) =>
      settings.enabled[kind] &&
      !facts.sentToday.includes(kind) &&
      inReminderWindow(facts.nowMinutes, settings.times[kind]) &&
      hasContent(kind, facts),
  );
  return due.slice(0, remaining);
}
