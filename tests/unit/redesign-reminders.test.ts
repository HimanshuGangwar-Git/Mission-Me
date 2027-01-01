import { describe, expect, it } from "vitest";
import {
  applyQuietHours,
  completeReminder,
  dueToSend,
  isInQuietHours,
  missedReminders,
  nextOccurrence,
  occurrenceKey,
  SEND_WINDOW_MS,
  snoozeTarget,
  type QuietHours,
  type Reminder,
  type Repeat,
} from "@/lib/reminderRules";

const TZ = "Asia/Kolkata";
const NY = "America/New_York";
const MIN = 60_000;
const QUIET: QuietHours = { start: "22:00", end: "07:00" };

/** UTC milliseconds for a wall-clock time in Asia/Kolkata (+05:30, no daylight saving). */
const ist = (y: number, month: number, d: number, h = 0, min = 0): number =>
  Date.UTC(y, month - 1, d, h, min) - 330 * MIN;
/** Shorthand for a time on a day of January 2027 in Kolkata. */
const jan = (d: number, h = 0, min = 0): number => ist(2027, 1, d, h, min);

function reminder(repeat: Repeat, dueAtMs: number, overrides: Partial<Reminder> = {}): Reminder {
  return { id: "r1", text: "Call the bank", dueAtMs, repeat, status: "open", ...overrides };
}

/** The next `count` due times after `afterMs`, each found from the one before. */
function upcoming(r: Reminder, afterMs: number, count: number, tz = TZ): number[] {
  const out: number[] = [];
  let after = afterMs;
  for (let i = 0; i < count; i++) {
    const next = nextOccurrence(r, after, tz);
    if (next === null) break;
    out.push(next);
    after = next;
  }
  return out;
}

describe("nextOccurrence", () => {
  it("returns a one-off due time only while it is still ahead", () => {
    const once = reminder({ kind: "none" }, jan(1, 9));
    expect(nextOccurrence(once, jan(1, 8), TZ)).toBe(jan(1, 9));
    expect(nextOccurrence(once, jan(1, 9), TZ)).toBeNull();
    expect(nextOccurrence(once, jan(1, 9, 30), TZ)).toBeNull();
  });

  it("repeats every day at the same local time", () => {
    const daily = reminder({ kind: "daily" }, jan(1, 9));
    expect(upcoming(daily, jan(1, 8), 7)).toEqual([1, 2, 3, 4, 5, 6, 7].map((d) => jan(d, 9)));
  });

  it("skips Saturday and Sunday for weekdays (1 January 2027 is a Friday)", () => {
    // Days: 0 = Monday ... 4 = Friday.
    const weekdays = reminder({ kind: "weekdays", days: [0, 1, 2, 3, 4] }, jan(1, 9));
    expect(upcoming(weekdays, jan(1, 8), 6)).toEqual([
      jan(1, 9),
      jan(4, 9),
      jan(5, 9),
      jan(6, 9),
      jan(7, 9),
      jan(8, 9),
    ]);
    expect(nextOccurrence(weekdays, jan(8, 9), TZ)).toBe(jan(11, 9));
  });

  it("repeats weekly on the chosen day", () => {
    // Day 2 is Wednesday. The first Wednesday on or after the due date is 6 January.
    const weekly = reminder({ kind: "weekly", day: 2 }, jan(1, 9));
    expect(upcoming(weekly, jan(1, 8), 3)).toEqual([jan(6, 9), jan(13, 9), jan(20, 9)]);
  });

  it("keeps the 31st for monthly, and uses the last day of shorter months", () => {
    // January 31 to February 28 (2027 is not a leap year), then March 31, April 30 (30 days), May 31.
    const monthly = reminder({ kind: "monthly" }, jan(31, 9));
    expect(upcoming(monthly, jan(1), 5)).toEqual([
      jan(31, 9),
      ist(2027, 2, 28, 9),
      ist(2027, 3, 31, 9),
      ist(2027, 4, 30, 9),
      ist(2027, 5, 31, 9),
    ]);
  });

  it("lands monthly on the 31st on 29 February in a leap year", () => {
    const monthly = reminder({ kind: "monthly" }, ist(2028, 1, 31, 9));
    expect(upcoming(monthly, ist(2028, 1, 31, 10), 2)).toEqual([ist(2028, 2, 29, 9), ist(2028, 3, 31, 9)]);
  });

  it("repeats yearly on 29 February, using 28 February in non-leap years", () => {
    // 2025, 2026 and 2027 are not leap years; 2028 is.
    const yearly = reminder({ kind: "yearly" }, ist(2024, 2, 29, 9));
    expect(upcoming(yearly, ist(2024, 3, 1), 5)).toEqual([
      ist(2025, 2, 28, 9),
      ist(2026, 2, 28, 9),
      ist(2027, 2, 28, 9),
      ist(2028, 2, 29, 9),
      ist(2029, 2, 28, 9),
    ]);
  });

  it("counts an afterDone repeat from the completion time, at the due time's local time", () => {
    const afterDone = reminder({ kind: "afterDone", everyDays: 3 }, jan(1, 9));
    expect(nextOccurrence(afterDone, jan(1, 20), TZ)).toBe(jan(4, 9));
  });

  it("keeps the local time across a daylight saving change", () => {
    // New York moves clocks forward on 14 March 2027. 09:00 is 14:00 UTC before and 13:00 UTC after.
    const daily = reminder({ kind: "daily" }, Date.UTC(2027, 2, 13, 14, 0));
    expect(nextOccurrence(daily, Date.UTC(2027, 2, 13, 14, 1), NY)).toBe(Date.UTC(2027, 2, 14, 13, 0));
  });

  it("returns null for a rule that never occurs", () => {
    const never = reminder({ kind: "weekdays", days: [] }, jan(1, 9));
    expect(nextOccurrence(never, jan(1, 9), TZ)).toBeNull();
  });
});

describe("completeReminder", () => {
  it("marks a one-off reminder done and keeps its due time", () => {
    const once = reminder({ kind: "none" }, jan(1, 9));
    expect(completeReminder(once, jan(1, 9, 5), TZ)).toEqual({ ...once, status: "done" });
  });

  it("moves a daily reminder to its next occurrence and keeps it open", () => {
    const daily = reminder({ kind: "daily" }, jan(1, 9));
    expect(completeReminder(daily, jan(1, 9, 3), TZ)).toMatchObject({ status: "open", dueAtMs: jan(2, 9) });
  });

  it("does not leave the same occurrence due when it is completed early", () => {
    // Completed at 07:00 for the 09:00 occurrence, so the next one is tomorrow at 09:00.
    const daily = reminder({ kind: "daily" }, jan(1, 9));
    expect(completeReminder(daily, jan(1, 7), TZ).dueAtMs).toBe(jan(2, 9));
  });

  it("counts a late completion from now, not from the missed due time", () => {
    const daily = reminder({ kind: "daily" }, jan(1, 9));
    expect(completeReminder(daily, jan(4, 10), TZ).dueAtMs).toBe(jan(5, 9));
  });

  it("measures an afterDone reminder from the completion time", () => {
    const afterDone = reminder({ kind: "afterDone", everyDays: 2 }, jan(1, 9));
    expect(completeReminder(afterDone, jan(5, 18, 30), TZ).dueAtMs).toBe(jan(7, 9));
  });

  it("restarts the afterDone gap at each late completion", () => {
    // Each completion is late, so the gap is counted from when it was done, not from the due date.
    let afterDone = reminder({ kind: "afterDone", everyDays: 2 }, jan(1, 9));
    const dues: number[] = [];
    for (const doneAt of [jan(1, 10), jan(3, 9, 30), jan(6, 12)]) {
      afterDone = completeReminder(afterDone, doneAt, TZ);
      dues.push(afterDone.dueAtMs);
    }
    expect(dues).toEqual([jan(3, 9), jan(5, 9), jan(8, 9)]);
  });

  it("skips the weekend for weekdays and keeps the paused flag", () => {
    const weekdays = reminder({ kind: "weekdays", days: [0, 1, 2, 3, 4] }, jan(1, 9), { paused: true });
    expect(completeReminder(weekdays, jan(1, 9, 1), TZ)).toMatchObject({
      dueAtMs: jan(4, 9),
      paused: true,
      status: "open",
    });
  });

  it("keeps the 31st through month-end clamps when a monthly reminder is completed each month", () => {
    let monthly = reminder({ kind: "monthly" }, jan(31, 9));
    const dues: number[] = [];
    for (let i = 0; i < 4; i++) {
      monthly = completeReminder(monthly, monthly.dueAtMs + 5 * MIN, TZ);
      dues.push(monthly.dueAtMs);
    }
    expect(dues).toEqual([ist(2027, 2, 28, 9), ist(2027, 3, 31, 9), ist(2027, 4, 30, 9), ist(2027, 5, 31, 9)]);
  });

  it("keeps 29 February through non-leap years when a yearly reminder is completed each year", () => {
    let yearly = reminder({ kind: "yearly" }, ist(2028, 2, 29, 9));
    const dues: number[] = [];
    for (let i = 0; i < 4; i++) {
      yearly = completeReminder(yearly, yearly.dueAtMs + 5 * MIN, TZ);
      dues.push(yearly.dueAtMs);
    }
    expect(dues).toEqual([ist(2029, 2, 28, 9), ist(2030, 2, 28, 9), ist(2031, 2, 28, 9), ist(2032, 2, 29, 9)]);
  });

  it("ends a repeat that has no next occurrence", () => {
    const never = reminder({ kind: "weekly", day: 9 }, jan(1, 9));
    expect(completeReminder(never, jan(1, 9, 1), TZ).status).toBe("done");
  });
});

describe("quiet hours", () => {
  it("moves a time inside the window to the window end on the correct day", () => {
    expect(applyQuietHours(jan(1, 23), QUIET, TZ)).toBe(jan(2, 7));
    expect(applyQuietHours(jan(2, 2), QUIET, TZ)).toBe(jan(2, 7));
  });

  it("includes the start of the window and excludes its end", () => {
    expect(applyQuietHours(jan(1, 22), QUIET, TZ)).toBe(jan(2, 7));
    expect(applyQuietHours(jan(1, 21, 59), QUIET, TZ)).toBe(jan(1, 21, 59));
    expect(applyQuietHours(jan(2, 7), QUIET, TZ)).toBe(jan(2, 7));
  });

  it("handles a window inside one day", () => {
    expect(applyQuietHours(jan(1, 13, 30), { start: "13:00", end: "14:00" }, TZ)).toBe(jan(1, 14));
  });

  it("does nothing without quiet hours, when start equals end, or when a time is invalid", () => {
    expect(applyQuietHours(jan(1, 23), null, TZ)).toBe(jan(1, 23));
    expect(applyQuietHours(jan(1, 23), { start: "05:00", end: "05:00" }, TZ)).toBe(jan(1, 23));
    expect(applyQuietHours(jan(1, 23), { start: "25:00", end: "07:00" }, TZ)).toBe(jan(1, 23));
  });

  it("reports whether a time is inside the window", () => {
    expect(isInQuietHours(jan(1, 23), QUIET, TZ)).toBe(true);
    expect(isInQuietHours(jan(1, 12), QUIET, TZ)).toBe(false);
    expect(isInQuietHours(jan(1, 23), null, TZ)).toBe(false);
  });
});

describe("snoozeTarget", () => {
  it("adds 10 minutes or 1 hour, across midnight", () => {
    expect(snoozeTarget(jan(1, 23, 55), "10m", TZ, null)).toBe(jan(2, 0, 5));
    expect(snoozeTarget(jan(1, 23, 30), "1h", TZ, null)).toBe(jan(2, 0, 30));
  });

  it("applies quiet hours to a snooze that lands inside them", () => {
    expect(snoozeTarget(jan(1, 23, 55), "10m", TZ, QUIET)).toBe(jan(2, 7));
    expect(snoozeTarget(jan(1, 23, 30), "1h", TZ, QUIET)).toBe(jan(2, 7));
  });

  it("sets tonight to 21:00 today, or 21:00 tomorrow once that time has passed", () => {
    expect(snoozeTarget(jan(1, 10), "tonight", TZ, null)).toBe(jan(1, 21));
    expect(snoozeTarget(jan(1, 21, 30), "tonight", TZ, null)).toBe(jan(2, 21));
    expect(snoozeTarget(jan(1, 21), "tonight", TZ, null)).toBe(jan(2, 21));
  });

  it("moves tonight out of a quiet window that covers 21:00", () => {
    expect(snoozeTarget(jan(1, 10), "tonight", TZ, { start: "20:00", end: "22:00" })).toBe(jan(1, 22));
  });

  it("sets tomorrow to 09:00 the next day, also when it is already after midnight", () => {
    expect(snoozeTarget(jan(1, 10), "tomorrow", TZ, null)).toBe(jan(2, 9));
    expect(snoozeTarget(jan(1, 23, 30), "tomorrow", TZ, null)).toBe(jan(2, 9));
  });

  it("works in the timezone it is given", () => {
    // 10:00 on 14 January in New York (UTC-5) is 15:00 UTC. Tonight is 21:00 there: 02:00 UTC on 15 January.
    expect(snoozeTarget(Date.UTC(2027, 0, 14, 15), "tonight", NY, null)).toBe(Date.UTC(2027, 0, 15, 2));
  });
});

describe("dueToSend", () => {
  const due = jan(1, 9);
  const once = reminder({ kind: "none" }, due);

  it("sends a reminder from its due time, and not before", () => {
    expect(dueToSend([once], due - MIN, new Set(), TZ, QUIET)).toEqual([]);
    expect(dueToSend([once], due, new Set(), TZ, QUIET)).toEqual([
      { reminderId: "r1", dueAtMs: due, key: `r1:${due}` },
    ]);
  });

  it("stops after the 15-minute send window, and the reminder then shows as missed", () => {
    expect(SEND_WINDOW_MS).toBe(15 * MIN);
    expect(dueToSend([once], due + SEND_WINDOW_MS - 1, new Set(), TZ, QUIET)).toHaveLength(1);
    expect(dueToSend([once], due + SEND_WINDOW_MS, new Set(), TZ, QUIET)).toEqual([]);
  });

  it("never sends done or paused reminders", () => {
    expect(dueToSend([{ ...once, status: "done" }], due, new Set(), TZ, null)).toEqual([]);
    expect(dueToSend([{ ...once, paused: true }], due, new Set(), TZ, null)).toEqual([]);
  });

  it("does not send a key that is already in the sent log", () => {
    expect(dueToSend([once], due, new Set([occurrenceKey("r1", due)]), TZ, null)).toEqual([]);
  });

  it("returns a key once per call, even when the same reminder is listed twice", () => {
    expect(dueToSend([once, once], due, new Set(), TZ, null)).toHaveLength(1);
  });

  it("sends nothing during quiet hours, even when a reminder is due", () => {
    expect(dueToSend([once], jan(1, 23), new Set(), TZ, QUIET)).toEqual([]);
    expect(dueToSend([reminder({ kind: "none" }, jan(2, 6, 50))], jan(2, 6, 55), new Set(), TZ, QUIET)).toEqual([]);
  });

  it("holds a reminder due in quiet hours until the window ends, then sends it once", () => {
    const late = reminder({ kind: "none" }, jan(1, 23));
    const key = `r1:${jan(1, 23)}`;
    expect(dueToSend([late], jan(2, 6, 59), new Set(), TZ, QUIET)).toEqual([]);
    expect(dueToSend([late], jan(2, 7), new Set(), TZ, QUIET)).toEqual([
      { reminderId: "r1", dueAtMs: jan(1, 23), key },
    ]);
    expect(dueToSend([late], jan(2, 7, 14), new Set([key]), TZ, QUIET)).toEqual([]);
    expect(dueToSend([late], jan(2, 7, 15), new Set(), TZ, QUIET)).toEqual([]);
  });

  it("never sends the same occurrence twice across ticks", () => {
    const sent = new Set<string>();
    const delivered: string[] = [];
    for (let t = due - 5 * MIN; t <= due + 30 * MIN; t += MIN) {
      for (const item of dueToSend([once], t, sent, TZ, QUIET)) {
        delivered.push(item.key);
        sent.add(item.key);
      }
    }
    expect(delivered).toEqual([`r1:${due}`]);
  });

  it("sends each occurrence of a daily reminder exactly once", () => {
    let daily = reminder({ kind: "daily" }, due);
    const sent = new Set<string>();
    const delivered: string[] = [];
    for (let t = due; t < due + 3 * 24 * 60 * MIN; t += 5 * MIN) {
      for (const item of dueToSend([daily], t, sent, TZ, QUIET)) {
        delivered.push(item.key);
        sent.add(item.key);
        daily = completeReminder(daily, t, TZ);
      }
    }
    expect(delivered).toEqual([jan(1, 9), jan(2, 9), jan(3, 9)].map((t) => `r1:${t}`));
  });

  it("returns the due items sorted by due time", () => {
    const later = reminder({ kind: "none" }, due + 2 * MIN, { id: "a" });
    const earlier = reminder({ kind: "none" }, due, { id: "b" });
    expect(dueToSend([later, earlier], due + 3 * MIN, new Set(), TZ, null).map((i) => i.reminderId)).toEqual(["b", "a"]);
  });
});

describe("missedReminders", () => {
  const due = jan(1, 10);
  const open = reminder({ kind: "none" }, due);

  it("lists an open reminder that was never sent and is older than the grace period", () => {
    expect(missedReminders([open], jan(1, 10, 20), new Set(), 15 * MIN)).toEqual([open]);
  });

  it("does not list it while it is still within the grace period", () => {
    expect(missedReminders([open], jan(1, 10, 20), new Set(), 30 * MIN)).toEqual([]);
  });

  it("treats exactly the grace period as not yet missed", () => {
    expect(missedReminders([open], due + 15 * MIN, new Set(), 15 * MIN)).toEqual([]);
    expect(missedReminders([open], due + 15 * MIN + 1, new Set(), 15 * MIN)).toEqual([open]);
  });

  it("with no grace, any reminder that is overdue and unsent is missed", () => {
    expect(missedReminders([open], due + 1, new Set(), 0)).toEqual([open]);
  });

  it("never marks a reminder that is not yet due as missed, even with a negative grace", () => {
    expect(missedReminders([open], due - 1, new Set(), -60 * MIN)).toEqual([]);
  });

  it("does not list a reminder whose occurrence was sent", () => {
    expect(missedReminders([open], jan(1, 11), new Set([occurrenceKey("r1", due)]), 0)).toEqual([]);
  });

  it("ignores done, paused and future reminders", () => {
    const list = [
      { ...open, id: "done", status: "done" as const },
      { ...open, id: "paused", paused: true },
      { ...open, id: "future", dueAtMs: jan(2, 10) },
    ];
    expect(missedReminders(list, jan(1, 11), new Set(), 0)).toEqual([]);
  });

  it("lists missed reminders by due time and does not change the input", () => {
    const older = { ...open, id: "older", dueAtMs: jan(1, 8) };
    const list = [open, older];
    expect(missedReminders(list, jan(1, 11), new Set(), 0).map((r) => r.id)).toEqual(["older", "r1"]);
    expect(list.map((r) => r.id)).toEqual(["r1", "older"]);
  });
});
