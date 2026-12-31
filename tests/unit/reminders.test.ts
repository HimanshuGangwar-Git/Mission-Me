import { describe, expect, it } from "vitest";
import { dueReminders, inQuietHours, inReminderWindow, type ReminderSettings } from "@/lib/reminders";

const at = (h: number, m = 0) => h * 60 + m;

const allOn: ReminderSettings = {
  enabled: { morning: true, tasks: true, habits: true, debrief: true },
  times: { morning: at(7, 30), tasks: at(9), habits: at(20), debrief: at(21, 30) },
  quietStart: at(22),
  quietEnd: at(7),
  dailyMax: 3,
};

const facts = (nowMinutes: number, overrides: Partial<Parameters<typeof dueReminders>[1]> = {}) => ({
  nowMinutes,
  sentToday: [],
  openTasks: 2,
  habitsLeft: 1,
  debriefDone: false,
  ...overrides,
});

describe("quiet hours", () => {
  it("handles a window that crosses midnight, 22:00 to 07:00", () => {
    expect(inQuietHours(at(23), at(22), at(7))).toBe(true);
    expect(inQuietHours(at(2), at(22), at(7))).toBe(true);
    expect(inQuietHours(at(7), at(22), at(7))).toBe(false);
    expect(inQuietHours(at(12), at(22), at(7))).toBe(false);
  });

  it("handles a window inside one day, such as 13:00 to 14:00", () => {
    expect(inQuietHours(at(13, 30), at(13), at(14))).toBe(true);
    expect(inQuietHours(at(14), at(13), at(14))).toBe(false);
  });

  it("treats equal start and end as no quiet hours", () => {
    expect(inQuietHours(at(3), at(5), at(5))).toBe(false);
  });

  it("sends nothing during quiet hours, even when a reminder is due", () => {
    expect(dueReminders(allOn, facts(at(6, 55), { openTasks: 5 }))).toEqual([]);
  });
});

describe("reminder windows", () => {
  it("is open from the reminder time for 15 minutes, and closed at the end", () => {
    expect(inReminderWindow(at(9), at(9))).toBe(true);
    expect(inReminderWindow(at(9, 14), at(9))).toBe(true);
    expect(inReminderWindow(at(9, 15), at(9))).toBe(false);
    expect(inReminderWindow(at(8, 59), at(9))).toBe(false);
  });
});

describe("which reminders are due", () => {
  it("sends the reminder whose time has come", () => {
    expect(dueReminders(allOn, facts(at(9, 5)))).toEqual(["tasks"]);
  });

  it("never sends a switched-off kind", () => {
    const off = { ...allOn, enabled: { ...allOn.enabled, tasks: false } };
    expect(dueReminders(off, facts(at(9, 5)))).toEqual([]);
  });

  it("never sends the same kind twice in a day", () => {
    expect(dueReminders(allOn, facts(at(9, 5), { sentToday: ["tasks"] }))).toEqual([]);
  });

  it("does not send a tasks reminder when there are no open tasks", () => {
    expect(dueReminders(allOn, facts(at(9, 5), { openTasks: 0 }))).toEqual([]);
  });

  it("does not send a habits reminder when every habit is done", () => {
    expect(dueReminders(allOn, facts(at(20, 5), { habitsLeft: 0 }))).toEqual([]);
  });

  it("does not send a debrief reminder once the debrief is done", () => {
    expect(dueReminders(allOn, facts(at(21, 35), { debriefDone: true }))).toEqual([]);
    expect(dueReminders(allOn, facts(at(21, 35), { debriefDone: false }))).toEqual(["debrief"]);
  });

  it("always has something to say in the morning", () => {
    expect(dueReminders(allOn, facts(at(7, 35), { openTasks: 0, habitsLeft: 0 }))).toEqual(["morning"]);
  });
});

describe("daily maximum", () => {
  it("stops at the daily maximum across all kinds, even when several are due together", () => {
    const sameTime = { ...allOn, times: { morning: at(9), tasks: at(9), habits: at(9), debrief: at(9) } };
    expect(dueReminders({ ...sameTime, dailyMax: 1 }, facts(at(9, 5)))).toEqual(["morning"]);
    expect(dueReminders({ ...sameTime, dailyMax: 2 }, facts(at(9, 5)))).toEqual(["morning", "tasks"]);
  });

  it("counts reminders already sent today", () => {
    expect(dueReminders(allOn, facts(at(9, 5), { sentToday: ["morning", "habits"] }))).toEqual(["tasks"]);
    expect(dueReminders({ ...allOn, dailyMax: 2 }, facts(at(9, 5), { sentToday: ["morning", "habits"] }))).toEqual([]);
  });

  it("sends nothing when the daily maximum is zero", () => {
    expect(dueReminders({ ...allOn, dailyMax: 0 }, facts(at(9, 5)))).toEqual([]);
  });
});
