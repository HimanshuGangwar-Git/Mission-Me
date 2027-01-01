import { describe, expect, it } from "vitest";
import {
  formatCountdown,
  formatStopwatch,
  lapStopwatch,
  nextAlarmAt,
  pauseStopwatch,
  pauseTimer,
  resetStopwatch,
  resumeTimer,
  startStopwatch,
  startTimer,
  stopwatchElapsedMs,
  timerFinished,
  timerRemainingMs,
  worldClockOffsetLabel,
  type Alarm,
  type StopwatchState,
  type TimerState,
} from "@/lib/clockLogic";

const IST = "Asia/Kolkata"; // UTC+5:30, no daylight saving
const NY = "America/New_York"; // UTC-5 in winter (EST), UTC-4 in summer (EDT)

/** 14 Jan 2027, 10:00 IST. */
const T0 = Date.UTC(2027, 0, 14, 4, 30);

/** Saves a state as JSON and reads it back, the way a reload or a restored tab would. */
function roundTrip<T>(state: T): T {
  return JSON.parse(JSON.stringify(state)) as T;
}

describe("timer", () => {
  it("counts down from the start and is finished at the end", () => {
    const timer = startTimer(60_000, T0);
    expect(timerRemainingMs(timer, T0)).toBe(60_000);
    expect(timerRemainingMs(timer, T0 + 15_000)).toBe(45_000);
    expect(timerFinished(timer, T0 + 59_999)).toBe(false);
    expect(timerFinished(timer, T0 + 60_000)).toBe(true);
  });

  it("never reports negative time", () => {
    expect(timerRemainingMs(startTimer(1_000, T0), T0 + 90_000)).toBe(0);
  });

  it("pauses with the time left, and paused time does not run down", () => {
    const paused = pauseTimer(startTimer(60_000, T0), T0 + 20_000);
    expect(paused).toEqual({ status: "paused", remainingMs: 40_000 });
    expect(timerRemainingMs(paused, T0 + 500_000)).toBe(40_000);
  });

  it("resumes from the stored time", () => {
    const running = resumeTimer({ status: "paused", remainingMs: 40_000 }, T0 + 500_000);
    expect(running).toEqual({ status: "running", endsAtMs: T0 + 540_000 });
    expect(timerRemainingMs(running, T0 + 530_000)).toBe(10_000);
    expect(timerFinished(running, T0 + 540_000)).toBe(true);
  });

  it("gives the same remaining time after JSON round trip and a later read (running)", () => {
    const timer = startTimer(300_000, T0);
    const restored = roundTrip(timer);
    const later = T0 + 120_000;
    expect(restored).toEqual(timer);
    expect(timerRemainingMs(restored, later)).toBe(timerRemainingMs(timer, later));
    expect(timerRemainingMs(restored, later)).toBe(180_000);
  });

  it("gives the same remaining time after JSON round trip and a later read (paused)", () => {
    const paused = pauseTimer(startTimer(300_000, T0), T0 + 100_000);
    const restored = roundTrip(paused);
    const later = T0 + 9_000_000;
    expect(timerRemainingMs(restored, later)).toBe(200_000);
    expect(timerRemainingMs(restored, later)).toBe(timerRemainingMs(paused, later));
  });

  it("is finished after a locked phone, when the saved timer ran out while away", () => {
    const saved = roundTrip(startTimer(600_000, T0));
    const threeHoursLater = T0 + 3 * 3_600_000;
    expect(timerRemainingMs(saved, threeHoursLater)).toBe(0);
    expect(timerFinished(saved, threeHoursLater)).toBe(true);
  });

  it("is idle with no time left and is never finished", () => {
    const idle: TimerState = { status: "idle" };
    expect(timerRemainingMs(idle, T0)).toBe(0);
    expect(timerFinished(idle, T0)).toBe(false);
  });

  it("a zero-length timer is finished at once", () => {
    expect(timerFinished(startTimer(0, T0), T0)).toBe(true);
  });

  it("a finished timer stays finished when pause is pressed late", () => {
    const finished = startTimer(1_000, T0);
    expect(pauseTimer(finished, T0 + 5_000)).toBe(finished);
    expect(timerFinished(pauseTimer(finished, T0 + 5_000), T0 + 5_000)).toBe(true);
  });

  it("leaves a state unchanged when the action does not apply to it", () => {
    const running = startTimer(60_000, T0);
    const paused: TimerState = { status: "paused", remainingMs: 5_000 };
    expect(resumeTimer(running, T0)).toBe(running);
    expect(pauseTimer(paused, T0)).toBe(paused);
    expect(pauseTimer({ status: "idle" }, T0)).toEqual({ status: "idle" });
  });

  it("rejects negative or non-finite durations", () => {
    expect(() => startTimer(-1, T0)).toThrow(RangeError);
    expect(() => startTimer(Number.NaN, T0)).toThrow(RangeError);
  });
});

describe("stopwatch", () => {
  it("adds up the runs and leaves out the time it was paused", () => {
    let watch: StopwatchState = startStopwatch(resetStopwatch(), T0);
    watch = pauseStopwatch(watch, T0 + 5_000);
    expect(stopwatchElapsedMs(watch, T0 + 9_000)).toBe(5_000);
    watch = startStopwatch(watch, T0 + 10_000);
    expect(stopwatchElapsedMs(watch, T0 + 12_000)).toBe(7_000);
  });

  it("records laps as running totals", () => {
    let watch = startStopwatch(resetStopwatch(), T0);
    watch = lapStopwatch(watch, T0 + 3_000);
    watch = lapStopwatch(watch, T0 + 7_500);
    expect(watch.laps).toEqual([3_000, 7_500]);
  });

  it("ignores laps while stopped", () => {
    const stopped = pauseStopwatch(startStopwatch(resetStopwatch(), T0), T0 + 1_000);
    expect(lapStopwatch(stopped, T0 + 5_000)).toBe(stopped);
    expect(lapStopwatch(resetStopwatch(), T0)).toEqual(resetStopwatch());
  });

  it("starting a running stopwatch or pausing a stopped one changes nothing", () => {
    const running = startStopwatch(resetStopwatch(), T0);
    expect(startStopwatch(running, T0 + 1_000)).toBe(running);
    const stopped = resetStopwatch();
    expect(pauseStopwatch(stopped, T0)).toBe(stopped);
  });

  it("reset clears the time and the laps", () => {
    const used = lapStopwatch(startStopwatch(resetStopwatch(), T0), T0 + 2_000);
    expect(resetStopwatch()).toEqual({ runningSinceMs: null, accumulatedMs: 0, laps: [] });
    expect(used.laps).toHaveLength(1);
  });

  it("gives the same elapsed time after JSON round trip and a later read", () => {
    const watch = startStopwatch(pauseStopwatch(startStopwatch(resetStopwatch(), T0), T0 + 4_000), T0 + 10_000);
    const restored = roundTrip(watch);
    const later = T0 + 25_000;
    expect(stopwatchElapsedMs(restored, later)).toBe(stopwatchElapsedMs(watch, later));
    expect(stopwatchElapsedMs(restored, later)).toBe(19_000);
  });
});

describe("formatCountdown", () => {
  it("shows mm:ss under an hour", () => {
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(-500)).toBe("00:00");
    expect(formatCountdown(59_000)).toBe("00:59");
    expect(formatCountdown(60_000)).toBe("01:00");
    expect(formatCountdown(599_999)).toBe("10:00");
  });

  it("rounds partial seconds up", () => {
    expect(formatCountdown(1)).toBe("00:01");
    expect(formatCountdown(59_001)).toBe("01:00");
    expect(formatCountdown(59_200)).toBe("01:00");
  });

  it("shows h:mm:ss from one hour on", () => {
    expect(formatCountdown(3_600_000)).toBe("1:00:00");
    expect(formatCountdown(3_599_999)).toBe("1:00:00");
    expect(formatCountdown(3_661_000)).toBe("1:01:01");
    expect(formatCountdown(36_000_000)).toBe("10:00:00");
  });
});

describe("formatStopwatch", () => {
  it("shows tenths of a second, rounded down", () => {
    expect(formatStopwatch(0)).toBe("00:00.0");
    expect(formatStopwatch(99)).toBe("00:00.0");
    expect(formatStopwatch(100)).toBe("00:00.1");
    expect(formatStopwatch(61_234)).toBe("01:01.2");
  });

  it("shows h:mm:ss.t from one hour on", () => {
    expect(formatStopwatch(3_600_000)).toBe("1:00:00.0");
    expect(formatStopwatch(3_723_456)).toBe("1:02:03.4");
  });
});

/** An alarm with no days chosen (every day) unless overridden. */
function alarmAt(time: string, overrides: Partial<Alarm> = {}): Alarm {
  return { time, days: [], enabled: true, ...overrides };
}

describe("nextAlarmAt", () => {
  it("fires later the same day when the time has not passed yet", () => {
    // 09:00 IST = 03:30 UTC. The alarm is 10:00 IST = 04:30 UTC, the same day.
    expect(nextAlarmAt(alarmAt("10:00"), Date.UTC(2027, 0, 14, 3, 30), IST)).toBe(Date.UTC(2027, 0, 14, 4, 30));
  });

  it("rolls over midnight to the next day", () => {
    // 23:30 IST on 14 Jan = 18:00 UTC. The alarm is 07:00 IST on 15 Jan = 01:30 UTC.
    expect(nextAlarmAt(alarmAt("07:00"), Date.UTC(2027, 0, 14, 18, 0), IST)).toBe(Date.UTC(2027, 0, 15, 1, 30));
  });

  it("finds an alarm just after midnight from the evening before", () => {
    // 23:45 IST on 14 Jan = 18:15 UTC. The alarm is 00:30 IST on 15 Jan = 19:00 UTC on 14 Jan.
    expect(nextAlarmAt(alarmAt("00:30"), Date.UTC(2027, 0, 14, 18, 15), IST)).toBe(Date.UTC(2027, 0, 14, 19, 0));
  });

  it("is strictly after now, at the exact minute", () => {
    const sevenAmIst = Date.UTC(2027, 0, 14, 1, 30); // 07:00 IST on 14 Jan
    expect(nextAlarmAt(alarmAt("07:00"), sevenAmIst, IST)).toBe(Date.UTC(2027, 0, 15, 1, 30));
    expect(nextAlarmAt(alarmAt("07:00"), sevenAmIst - 1, IST)).toBe(sevenAmIst);
  });

  it("moves to the next chosen weekday across a week", () => {
    // Thursday 14 Jan 2027, 11:30 IST. A Monday alarm (0) at 07:00 IST is Monday 18 Jan = 01:30 UTC.
    expect(nextAlarmAt(alarmAt("07:00", { days: [0] }), Date.UTC(2027, 0, 14, 6, 0), IST)).toBe(
      Date.UTC(2027, 0, 18, 1, 30),
    );
  });

  it("counts Monday as 0 and Sunday as 6", () => {
    // Thursday 14 Jan: the Sunday (6) alarm is Sunday 17 Jan 07:00 IST = 01:30 UTC.
    expect(nextAlarmAt(alarmAt("07:00", { days: [6] }), Date.UTC(2027, 0, 14, 6, 0), IST)).toBe(
      Date.UTC(2027, 0, 17, 1, 30),
    );
    // Sunday 17 Jan 12:00 IST = 06:30 UTC. The Monday (0) alarm is Monday 18 Jan 07:00 IST = 01:30 UTC.
    expect(nextAlarmAt(alarmAt("07:00", { days: [0] }), Date.UTC(2027, 0, 17, 6, 30), IST)).toBe(
      Date.UTC(2027, 0, 18, 1, 30),
    );
  });

  it("reads the weekday in the alarm's own zone, not in UTC", () => {
    // 18 Jan 01:00 UTC is Sunday 17 Jan 20:00 in New York. The Sunday 21:00 EST alarm is 18 Jan 02:00 UTC.
    // A UTC weekday would see Monday and skip to the following Sunday.
    expect(nextAlarmAt(alarmAt("21:00", { days: [6] }), Date.UTC(2027, 0, 18, 1, 0), NY)).toBe(
      Date.UTC(2027, 0, 18, 2, 0),
    );
  });

  it("fires every day when no days are chosen", () => {
    // 10:00 IST on 14 Jan is past the 09:00 alarm, so the next one is 09:00 IST on 15 Jan = 03:30 UTC.
    expect(nextAlarmAt(alarmAt("09:00"), Date.UTC(2027, 0, 14, 4, 30), IST)).toBe(Date.UTC(2027, 0, 15, 3, 30));
  });

  it("returns null when the alarm is disabled", () => {
    expect(nextAlarmAt(alarmAt("07:00", { enabled: false }), T0, IST)).toBeNull();
  });

  it("rejects malformed times and invalid days", () => {
    expect(() => nextAlarmAt(alarmAt("25:00"), T0, IST)).toThrow(RangeError);
    expect(() => nextAlarmAt(alarmAt("7:00"), T0, IST)).toThrow(RangeError);
    expect(() => nextAlarmAt(alarmAt("07:00", { days: [7] }), T0, IST)).toThrow(RangeError);
  });

  it("keeps the wall-clock time across the US daylight-saving start", () => {
    // 07:00 EST on 13 Mar = 12:00 UTC. That is now, so it is not strictly after.
    // The next 07:00 is EDT on 14 Mar = 11:00 UTC, only 23 hours later.
    expect(nextAlarmAt(alarmAt("07:00"), Date.UTC(2027, 2, 13, 12, 0), NY)).toBe(Date.UTC(2027, 2, 14, 11, 0));
  });

  it("moves a time in the skipped hour later by the gap (02:30 fires at 03:30 EDT)", () => {
    // 02:00 EST jumps to 03:00 EDT on 14 Mar, at 07:00 UTC. 03:30 EDT is 07:30 UTC.
    expect(nextAlarmAt(alarmAt("02:30"), Date.UTC(2027, 2, 13, 12, 0), NY)).toBe(Date.UTC(2027, 2, 14, 7, 30));
  });

  it("uses the first pass of a repeated hour, then the second", () => {
    // On 7 Nov 2027, 01:30 happens twice in New York: 05:30 UTC (EDT) and 06:30 UTC (EST).
    const alarm = alarmAt("01:30");
    expect(nextAlarmAt(alarm, Date.UTC(2027, 10, 7, 4, 0), NY)).toBe(Date.UTC(2027, 10, 7, 5, 30));
    expect(nextAlarmAt(alarm, Date.UTC(2027, 10, 7, 5, 45), NY)).toBe(Date.UTC(2027, 10, 7, 6, 30));
  });
});

describe("worldClockOffsetLabel", () => {
  const WINTER_NOON = Date.UTC(2027, 0, 15, 12, 0);
  const SUMMER_NOON = Date.UTC(2027, 6, 15, 12, 0);

  it("Dubai (UTC+4) is 1h 30m behind Kolkata (UTC+5:30), not ahead", () => {
    expect(worldClockOffsetLabel(IST, "Asia/Dubai", WINTER_NOON)).toBe("1h 30m behind");
    expect(worldClockOffsetLabel("Asia/Dubai", IST, WINTER_NOON)).toBe("1h 30m ahead");
  });

  it("New York in winter (UTC-5) is 10h 30m behind Kolkata", () => {
    expect(worldClockOffsetLabel(IST, NY, WINTER_NOON)).toBe("10h 30m behind");
    expect(worldClockOffsetLabel(NY, IST, WINTER_NOON)).toBe("10h 30m ahead");
  });

  it("New York in summer (UTC-4) is 9h 30m behind Kolkata", () => {
    expect(worldClockOffsetLabel(IST, NY, SUMMER_NOON)).toBe("9h 30m behind");
  });

  it("drops the minutes when the gap is whole hours (Adelaide is UTC+10:30 in January, UTC+9:30 in July)", () => {
    expect(worldClockOffsetLabel(IST, "Australia/Adelaide", WINTER_NOON)).toBe("5h ahead");
    expect(worldClockOffsetLabel(IST, "Australia/Adelaide", SUMMER_NOON)).toBe("4h ahead");
  });

  it("drops the hours when the gap is under an hour (Dhaka is UTC+6)", () => {
    expect(worldClockOffsetLabel(IST, "Asia/Dhaka", WINTER_NOON)).toBe("30m ahead");
  });

  it("says 'Same time' for two names of one zone", () => {
    expect(worldClockOffsetLabel(IST, "Asia/Calcutta", WINTER_NOON)).toBe("Same time");
  });

  it("compares with UTC", () => {
    expect(worldClockOffsetLabel(IST, "UTC", WINTER_NOON)).toBe("5h 30m behind");
    expect(worldClockOffsetLabel("UTC", IST, WINTER_NOON)).toBe("5h 30m ahead");
  });

  it("uses the offsets in force at the given instant (London and New York on either side of the UK change)", () => {
    // 20 Mar 2027: New York has moved to EDT (UTC-4) but London is still on GMT (UTC+0).
    expect(worldClockOffsetLabel("Europe/London", NY, Date.UTC(2027, 2, 20, 12, 0))).toBe("4h behind");
    // 1 Apr 2027: London is on BST (UTC+1), so the gap is 5 hours.
    expect(worldClockOffsetLabel("Europe/London", NY, Date.UTC(2027, 3, 1, 12, 0))).toBe("5h behind");
  });
});
