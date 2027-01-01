/**
 * Clock logic for the Clock screen: timer, stopwatch, alarms and world clock.
 *
 * All instants are UTC milliseconds. Timers and stopwatches store timestamps,
 * not ticks, so they stay right after a reload or while the phone is locked.
 * Time zones are always passed in. Nothing here reads the machine's zone.
 */

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const ALARM_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** A countdown. Running stores when it ends. Paused stores the time left. */
export type TimerState =
  | { status: "idle" }
  | { status: "running"; endsAtMs: number }
  | { status: "paused"; remainingMs: number };

/** A stopwatch. `laps` holds the total elapsed time at each lap. */
export type StopwatchState = {
  /** When the current run started, or null when stopped. */
  runningSinceMs: number | null;
  /** Time counted in earlier runs. */
  accumulatedMs: number;
  laps: number[];
};

/** An alarm. `days` uses 0 = Monday ... 6 = Sunday. Empty means every day. */
export type Alarm = { time: string; days: number[]; enabled: boolean };

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number, got ${value}`);
  }
}

function assertNonNegative(name: string, value: number): void {
  assertFinite(name, value);
  if (value < 0) throw new RangeError(`${name} must not be negative, got ${value}`);
}

/**
 * Starts a countdown that ends `durationMs` after `nowMs`.
 * A zero duration is finished at once.
 * @param durationMs Length of the timer in ms, zero or more.
 * @param nowMs Current time, UTC ms.
 * @returns A running timer.
 */
export function startTimer(durationMs: number, nowMs: number): TimerState {
  assertNonNegative("durationMs", durationMs);
  assertFinite("nowMs", nowMs);
  return { status: "running", endsAtMs: nowMs + durationMs };
}

/**
 * Pauses a running timer and stores the time left. A timer that is not
 * running, or that has already finished, is returned unchanged.
 * @param state Current timer.
 * @param nowMs Current time, UTC ms.
 * @returns The paused timer, or the same state.
 */
export function pauseTimer(state: TimerState, nowMs: number): TimerState {
  if (state.status !== "running") return state;
  const remainingMs = state.endsAtMs - nowMs;
  if (remainingMs <= 0) return state;
  return { status: "paused", remainingMs };
}

/**
 * Resumes a paused timer from the time it stored. Other states are returned unchanged.
 * @param state Current timer.
 * @param nowMs Current time, UTC ms.
 * @returns The running timer, or the same state.
 */
export function resumeTimer(state: TimerState, nowMs: number): TimerState {
  if (state.status !== "paused") return state;
  return { status: "running", endsAtMs: nowMs + state.remainingMs };
}

/**
 * Time left on the timer. Never negative, and 0 when idle.
 * @param state Current timer.
 * @param nowMs Current time, UTC ms.
 * @returns Remaining time in ms.
 */
export function timerRemainingMs(state: TimerState, nowMs: number): number {
  switch (state.status) {
    case "idle":
      return 0;
    case "running":
      return Math.max(0, state.endsAtMs - nowMs);
    case "paused":
      return Math.max(0, state.remainingMs);
  }
}

/**
 * True once a running timer has reached its end. Idle and paused timers are never finished.
 * @param state Current timer.
 * @param nowMs Current time, UTC ms.
 * @returns Whether the timer has finished.
 */
export function timerFinished(state: TimerState, nowMs: number): boolean {
  return state.status === "running" && nowMs >= state.endsAtMs;
}

/**
 * A stopped stopwatch at zero, with no laps.
 * @returns The initial stopwatch state.
 */
export function resetStopwatch(): StopwatchState {
  return { runningSinceMs: null, accumulatedMs: 0, laps: [] };
}

/**
 * Starts or resumes the stopwatch. A running stopwatch is returned unchanged.
 * @param state Current stopwatch.
 * @param nowMs Current time, UTC ms.
 * @returns The running stopwatch.
 */
export function startStopwatch(state: StopwatchState, nowMs: number): StopwatchState {
  if (state.runningSinceMs !== null) return state;
  return { ...state, runningSinceMs: nowMs };
}

/**
 * Pauses the stopwatch and adds the current run to the total. A stopped
 * stopwatch is returned unchanged.
 * @param state Current stopwatch.
 * @param nowMs Current time, UTC ms.
 * @returns The stopped stopwatch.
 */
export function pauseStopwatch(state: StopwatchState, nowMs: number): StopwatchState {
  if (state.runningSinceMs === null) return state;
  return {
    ...state,
    runningSinceMs: null,
    accumulatedMs: state.accumulatedMs + Math.max(0, nowMs - state.runningSinceMs),
  };
}

/**
 * Total time on the stopwatch. Includes the current run if it is running.
 * @param state Current stopwatch.
 * @param nowMs Current time, UTC ms.
 * @returns Elapsed time in ms.
 */
export function stopwatchElapsedMs(state: StopwatchState, nowMs: number): number {
  const current = state.runningSinceMs === null ? 0 : Math.max(0, nowMs - state.runningSinceMs);
  return state.accumulatedMs + current;
}

/**
 * Records a lap as the total elapsed time now. Laps are taken only while
 * running. A stopped stopwatch is returned unchanged.
 * @param state Current stopwatch.
 * @param nowMs Current time, UTC ms.
 * @returns The stopwatch with one more lap.
 */
export function lapStopwatch(state: StopwatchState, nowMs: number): StopwatchState {
  if (state.runningSinceMs === null) return state;
  return { ...state, laps: [...state.laps, stopwatchElapsedMs(state, nowMs)] };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Whole seconds as "mm:ss", or "h:mm:ss" from one hour on. */
function clockBody(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0
    ? `${hours}:${pad2(minutes)}:${pad2(seconds)}`
    : `${pad2(minutes)}:${pad2(seconds)}`;
}

/**
 * Formats time left on a countdown as "mm:ss", or "h:mm:ss" from one hour on.
 * Rounds up to whole seconds, so 59.2 s shows 01:00 and 00:00 means finished.
 * @param ms Time left in ms.
 * @returns The display text.
 */
export function formatCountdown(ms: number): string {
  assertFinite("ms", ms);
  return clockBody(Math.max(0, Math.ceil(ms / 1000)));
}

/**
 * Formats a stopwatch reading as "mm:ss.t" (tenths), or "h:mm:ss.t" from one
 * hour on. Tenths are rounded down, as a stopwatch shows them.
 * @param ms Elapsed time in ms.
 * @returns The display text.
 */
export function formatStopwatch(ms: number): string {
  assertFinite("ms", ms);
  const tenths = Math.max(0, Math.floor(ms / 100));
  return `${clockBody(Math.floor(tenths / 10))}.${tenths % 10}`;
}

type WallClock = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const formatters = new Map<string, Intl.DateTimeFormat>();

/** A cached formatter that reads wall-clock parts in one zone. */
function formatterFor(tz: string): Intl.DateTimeFormat {
  const cached = formatters.get(tz);
  if (cached) return cached;
  const created = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  formatters.set(tz, created);
  return created;
}

/** The wall-clock time in `tz` at an instant. Throws RangeError for an unknown zone. */
function wallClock(instantMs: number, tz: string): WallClock {
  const parts = formatterFor(tz).formatToParts(new Date(instantMs));
  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour") % 24,
    minute: read("minute"),
    second: read("second"),
  };
}

/** Offset of `tz` from UTC at an instant, in ms. Positive when the zone is ahead of UTC. */
function zoneOffsetMs(instantMs: number, tz: string): number {
  const w = wallClock(instantMs, tz);
  const wallAsUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return wallAsUtc - Math.floor(instantMs / 1000) * 1000;
}

/**
 * Every UTC instant at which a clock in `tz` reads `wallMs`. `wallMs` is the
 * wall time written as if it were UTC. Normally there is one instant. During a
 * repeated hour there are two. In a skipped hour there are none, so the result
 * is moved later by the length of the gap (02:30 becomes 03:30), as java.time does.
 */
function instantsForWallTime(wallMs: number, tz: string): number[] {
  const before = zoneOffsetMs(wallMs - DAY_MS, tz);
  const after = zoneOffsetMs(wallMs + DAY_MS, tz);
  const offsets = before === after ? [before] : [before, after];
  const found: number[] = [];
  for (const offset of offsets) {
    const instant = wallMs - offset;
    if (zoneOffsetMs(instant, tz) === offset) found.push(instant);
  }
  if (found.length === 0) found.push(wallMs - before);
  return found;
}

function parseAlarmTime(time: string): { hour: number; minute: number } {
  const match = ALARM_TIME_RE.exec(time);
  if (!match) throw new RangeError(`Alarm time must be HH:MM (24-hour), got "${time}"`);
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function assertAlarmDays(days: ReadonlyArray<number>): void {
  for (const day of days) {
    if (!Number.isInteger(day) || day < 0 || day > 6) {
      throw new RangeError(`Alarm day must be 0 (Monday) to 6 (Sunday), got ${day}`);
    }
  }
}

/**
 * The next time an alarm fires, strictly after `nowMs`.
 * The time and the days are read in `tz`, so the alarm keeps its wall-clock
 * time across daylight-saving changes. A time in a skipped hour fires one gap
 * later (02:30 fires at 03:30). A time in a repeated hour fires on its first
 * pass after `nowMs`.
 * @param alarm The alarm. `time` is "HH:MM" (24-hour). `days` is 0 = Monday ... 6 = Sunday, empty for every day.
 * @param nowMs Current time, UTC ms.
 * @param tz IANA time zone, such as "Asia/Kolkata".
 * @returns The UTC ms when the alarm next fires, or null when it is disabled.
 * @throws RangeError when `time`, a day, or `nowMs` is invalid.
 */
export function nextAlarmAt(alarm: Alarm, nowMs: number, tz: string): number | null {
  assertFinite("nowMs", nowMs);
  const { hour, minute } = parseAlarmTime(alarm.time);
  assertAlarmDays(alarm.days);
  if (!alarm.enabled) return null;

  const today = wallClock(nowMs, tz);
  let next: number | null = null;
  // Today plus eight more days always includes a full week, so every weekday is checked.
  for (let daysAhead = 0; daysAhead <= 8; daysAhead++) {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + daysAhead));
    const weekday = (date.getUTCDay() + 6) % 7;
    if (alarm.days.length > 0 && !alarm.days.includes(weekday)) continue;
    const wallMs = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour, minute);
    for (const instant of instantsForWallTime(wallMs, tz)) {
      if (instant > nowMs && (next === null || instant < next)) next = instant;
    }
  }
  return next;
}

/**
 * How far `otherTz` is ahead of or behind `myTz` now, for the world clock.
 * Examples: "3h 30m ahead", "5h behind", "30m ahead", "Same time".
 * Offsets are read at `nowMs`, so daylight saving is included.
 * @param myTz The user's zone, such as "Asia/Kolkata".
 * @param otherTz The zone being compared.
 * @param nowMs Current time, UTC ms.
 * @returns The label, describing `otherTz` relative to `myTz`.
 */
export function worldClockOffsetLabel(myTz: string, otherTz: string, nowMs: number): string {
  assertFinite("nowMs", nowMs);
  const diffMinutes = Math.round(
    (zoneOffsetMs(nowMs, otherTz) - zoneOffsetMs(nowMs, myTz)) / MINUTE_MS,
  );
  if (diffMinutes === 0) return "Same time";
  const total = Math.abs(diffMinutes);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const amount =
    hours === 0 ? `${minutes}m` : minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
  return `${amount} ${diffMinutes > 0 ? "ahead" : "behind"}`;
}
