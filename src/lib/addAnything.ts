// Rules-based classifier for the one-box "Add anything" input. Pure: the caller
// passes the current time (UTC ms) and the timezone, so the answer never depends
// on the machine's clock or zone. Offline, free, no network.

import { formatINR, parseRupeesToPaise } from "./money";
import { addDays, localParts, weekdayMondayFirst } from "./time";

export type AnythingKind =
  | "task"
  | "reminder"
  | "event"
  | "note"
  | "expense"
  | "work"
  | "health"
  | "content"
  | "timer"
  | "unclear";

export type AnythingResult = {
  kind: AnythingKind;
  title: string;
  /** Other kinds the UI may offer as one-tap changes. Never contains `kind`. */
  alternatives: AnythingKind[];
  /** One plain sentence for the user, e.g. "Saved as a reminder for tomorrow at 11:00 am." */
  explanation: string;
  whenMs?: number;
  endMs?: number;
  amountPaise?: number;
  minutes?: number;
  paymentMode?: string;
  category?: string;
};

type Extra = Partial<Pick<AnythingResult, "whenMs" | "endMs" | "amountPaise" | "minutes" | "paymentMode" | "category">>;
type Amount = { paise: number; raw: string; marked: boolean };

const DEFAULT_TIMER_MINUTES = 25;
const MAX_TIMER_MINUTES = 24 * 60;
const DEFAULT_START_MINUTES = 9 * 60;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WEEKDAY_SHORT = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/** The other kinds offered as one-tap changes, in order. */
const ALTERNATIVES: Record<AnythingKind, AnythingKind[]> = {
  task: ["reminder", "note", "event"],
  reminder: ["task", "event", "note"],
  event: ["reminder", "task", "note"],
  note: ["task", "reminder"],
  expense: ["task", "note"],
  work: ["timer", "task", "note"],
  health: ["note", "task"],
  content: ["note", "task"],
  timer: ["work", "task"],
  unclear: ["task", "note", "reminder", "expense"],
};

/** A one-word line with one of these words is a task; any other single word is "unclear". */
const KNOWN_WORDS = new Set([
  "call", "buy", "pay", "email", "mail", "text", "meet", "book", "order", "remind", "fix", "clean", "renew",
  "submit", "send", "check", "review", "reply", "cancel", "return", "collect", "visit", "read", "write", "study",
  "cook", "shop", "lunch", "dinner", "breakfast", "coffee", "tea", "milk", "rent", "bill", "doctor", "dentist",
  "gym", "walk", "run", "sleep", "water", "timer", "note", "idea", "reel", "post", "meeting", "work", "focus",
  "laundry", "plan", "apply", "pick", "wash", "nap",
]);

const CATEGORY_RULES: Array<[string, RegExp]> = [
  ["Food", /\b(lunch|dinner|breakfast|snacks?|coffee|tea|chai|groceries|grocery|meals?|zomato|swiggy)\b/i],
  ["Travel", /\b(metro|fuel|petrol|diesel|cab|taxi|uber|ola|auto|rickshaw|bus|train|parking|toll)\b/i],
  ["Bills", /\b(recharge|bills?|rent|electricity|wifi|internet|emi|subscriptions?|netflix|spotify)\b/i],
  ["Shopping", /\b(bought|shop|shopping|clothes|shoes|amazon|flipkart|myntra)\b/i],
];

const PAYMENT_MODES: Array<[string, RegExp]> = [
  ["UPI", /\b(upi|gpay|phonepe|paytm)\b/i],
  ["Cash", /\bcash\b/i],
  ["Card", /\b(card|credit|debit)\b/i],
  ["Bank", /\b(bank|netbanking|neft|imps)\b/i],
  ["Wallet", /\bwallet\b/i],
];

// Words that make a bare number an expense ("lunch 250").
const EXPENSE_WORD_RE =
  /\b(lunch|dinner|breakfast|snacks?|coffee|tea|chai|bought|paid|spent|expense|upi|cash|card|rent|groceries|fuel|petrol|metro|cab|uber|auto|recharge|bills?|electricity|wifi|emi|subscription|netflix|spotify|medicines?)\b/i;
// A number with a money sign or word before or after it: "₹80", "Rs 500", "250 rs".
const AMOUNT_BEFORE = /(?:₹|\b(?:rs|inr)\.?\s*)(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i;
const AMOUNT_AFTER = /(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:₹|\b(?:rs|inr|rupees?)\b)/i;
// A plain number that is not a time, date, distance, volume, duration or part of a word.
const BARE_NUMBER =
  /(?<![\w.:,])(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\w:]|\.\d)(?!\s*(?:am|pm|hours?|hrs?|h|mins?|minutes?|km|kms|k|ml|l|litres?|liters?|glass(?:es)?|kg|miles?|m|st|nd|rd|th)\b)(?!\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)/gi;

const COLON_RE = /(?<!\d):|:(?!\d)/; // a colon that is not part of a clock time such as 11:30
const TIME_RE = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|\b([01]?\d|2[0-3]):([0-5]\d)\b/i;
const TIME_RANGE_RE = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:to|-|–)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i;
const WEEKDAY_RE = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)\b/i;
const DURATION_RE = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|min|m)\b/i;
const MEETING_RE = /\bmeeting\b/i;
const WITH_NAME_RE = /\bwith\s+[a-z]/i;
const CONTENT_WORD_RE = /\b(reels?|youtube|videos?|shorts?|posts?)\b/i;
const IDEA_RE = /\bideas?\b/i;
const WORK_RE = /\b(worked|work|working|focus|focused)\b/i;
const HEALTH_RE =
  /\b(km|kms|kilomet(?:re|er)s?|gym|ran|run|running|walk|walked|jog|jogged|cycl(?:e|ed|ing)|swam|swim|yoga|workout|slept|sleep|meal|mood|energy|tired|exhausted|happy|sad|stressed|anxious|headache|unwell|sick)\b/i;
const WATER_RE = /\bwater\b/i;

/**
 * Classifies one line typed into "Add anything". `nowMs` is a UTC timestamp and `tz` an
 * IANA zone (the app uses Asia/Kolkata); "tomorrow", "today" and weekdays are read in `tz`.
 * Never throws on user text. Returns "unclear" when it cannot tell, so the UI shows the type buttons.
 */
export function classifyAnything(text: string, nowMs: number, tz: string): AnythingResult {
  const input = collapse(text);
  if (input.length === 0) {
    return { kind: "unclear", title: "", alternatives: [], explanation: "Nothing to save yet. Choose a type below." };
  }
  const { date: today, minutes: nowMinutes } = localParts(new Date(nowMs), tz);

  // Notes and ideas typed with a prefix: "note: gift for Riya".
  const prefix = /^(?:note:|note\s|idea:)\s*/i.exec(input);
  if (prefix) {
    const body = input.slice(prefix[0].length);
    if (body.length === 0) return build("unclear", "", "Add some words after the note prefix.");
    return build("note", capitalise(body), "Saved as a note.");
  }

  // Content ideas: "reel idea: morning routine", "youtube idea how I budget".
  if (CONTENT_WORD_RE.test(input) && (IDEA_RE.test(input) || COLON_RE.test(input))) {
    return build("content", contentTitle(input), "Saved as a content idea.");
  }

  // Timers: "timer 25", "timer 2 hours".
  if (/^timer\b/i.test(input) || (/\btimer\b/i.test(input) && /\d/.test(input))) {
    const minutes = timerMinutes(input);
    return build("timer", "Timer", `Timer set for ${minutesLabel(minutes)}.`, { minutes });
  }

  const range = findTimeRange(input);
  const single = findTime(input);
  const weekday = findWeekday(input);
  const parts = [range?.raw, single?.raw, weekday?.raw];

  // Events: a meeting or "with <name>", plus a weekday or a time range.
  if ((MEETING_RE.test(input) || WITH_NAME_RE.test(input)) && (weekday || range)) {
    const start = range?.startMinutes ?? single?.minutes ?? DEFAULT_START_MINUTES;
    const end = range && range.endMinutes > start ? range.endMinutes : start + 60;
    const date = resolveDate(input, today, start, nowMinutes, weekday?.index ?? null);
    return build(
      "event",
      timedTitle(input, parts, "Event"),
      `Saved as an event on ${dayLabel(date, today)} from ${formatClock(start)} to ${formatClock(end)}.`,
      { whenMs: wallClockToUtcMs(date, start, tz), endMs: wallClockToUtcMs(date, end, tz) },
    );
  }

  // Reminders: a clock time, on the day named in the text (default: today if still ahead, else tomorrow).
  const clockStart = range?.startMinutes ?? single?.minutes;
  if (clockStart !== undefined) {
    const date = resolveDate(input, today, clockStart, nowMinutes, weekday?.index ?? null);
    return build(
      "reminder",
      timedTitle(input, parts, "Reminder"),
      `Saved as a reminder for ${dayLabel(date, today)} at ${formatClock(clockStart)}.`,
      { whenMs: wallClockToUtcMs(date, clockStart, tz) },
    );
  }

  // Expenses: an amount with a money sign or word, or a bare number next to an expense word.
  const amount = findAmount(input);
  if (amount && (amount.marked || EXPENSE_WORD_RE.test(input))) {
    const payment = findPaymentMode(input);
    const paidBy = payment ? ` paid by ${payment.mode}` : "";
    return build(
      "expense",
      expenseTitle(input, amount.raw, payment?.raw),
      `Saved as an expense of ${formatINR(amount.paise)}${paidBy}.`,
      { amountPaise: amount.paise, category: findCategory(input), paymentMode: payment?.mode },
    );
  }

  // Work sessions: "worked on budget report 2h", "focus 45 min".
  if (WORK_RE.test(input)) {
    const minutes = findDuration(input);
    return build(
      "work",
      workTitle(input),
      minutes === undefined ? "Saved as work." : `Saved as work for ${minutesLabel(minutes)}.`,
      minutes === undefined ? {} : { minutes },
    );
  }

  // Health: exercise, sleep, water with an amount, meals and moods.
  if (HEALTH_RE.test(input) || (WATER_RE.test(input) && /\d/.test(input))) {
    const minutes = findDuration(input);
    return build("health", capitalise(input), "Saved as a health entry.", minutes === undefined ? {} : { minutes });
  }

  // Anything else is a task, unless it has no letters or is one word we do not know.
  const bareWord = input.toLowerCase().replace(/[^\p{L}]/gu, "");
  if (!/\p{L}/u.test(input) || (!input.includes(" ") && !KNOWN_WORDS.has(bareWord))) {
    return build("unclear", capitalise(input), "Not sure what this is. Choose a type below.");
  }
  return build("task", capitalise(input), "Saved as a task.");
}

function build(kind: AnythingKind, title: string, explanation: string, extra: Extra = {}): AnythingResult {
  return { kind, title, explanation, alternatives: ALTERNATIVES[kind].filter((k) => k !== kind), ...extra };
}

function collapse(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Collapses spaces and trims separators (commas, colons, dashes) from both ends. */
function trimTitle(s: string): string {
  return collapse(s).replace(/^[\s,:;–-]+|[\s,:;–-]+$/g, "");
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Drops "at", "on", "by", "from" or "to" left at either end once a time or date has been removed. */
function stripConnectors(s: string): string {
  return s.replace(/^(?:at|on|by|from|to)\s+/i, "").replace(/\s+(?:at|on|by|from|to)$/i, "");
}

/** Removes the first occurrence of `part` from `text`, leaving a space in its place. */
function removeOnce(text: string, part: string): string {
  const at = text.indexOf(part);
  return at < 0 ? text : `${text.slice(0, at)} ${text.slice(at + part.length)}`;
}

/** The title with its time, weekday and date words taken out, or `fallback` if nothing is left. */
function timedTitle(text: string, parts: Array<string | undefined>, fallback: string): string {
  let rest = text;
  for (const part of parts) if (part) rest = removeOnce(rest, part);
  rest = rest.replace(/\b(day after tomorrow|tomorrow|tmrw|today)\b/gi, " ");
  return capitalise(stripConnectors(trimTitle(rest))) || fallback;
}

function contentTitle(input: string): string {
  const colon = COLON_RE.exec(input);
  const rest = colon
    ? input.slice(colon.index + 1)
    : input.replace(/\b(reels?|youtube|videos?|shorts?|posts?|ideas?)\b/gi, " ");
  return capitalise(trimTitle(rest)) || capitalise(trimTitle(input));
}

/** Minutes for "timer 25", "timer 2 hours" or "25 min timer". Falls back to 25 if the number is unusable. */
function timerMinutes(text: string): number {
  const fromDuration = findDuration(text);
  const bare = /\d+(?:\.\d+)?/.exec(text);
  const minutes = fromDuration ?? (bare ? Math.round(Number(bare[0])) : 0);
  return minutes >= 1 && minutes <= MAX_TIMER_MINUTES ? minutes : DEFAULT_TIMER_MINUTES;
}

/** Minutes after midnight for an hour, a minute and an optional am/pm, or null when that is not a time. */
function parseClock(hour: string, minute: string | undefined, meridiem: string | undefined): number | null {
  const h = Number(hour);
  const m = Number(minute ?? "0");
  if (m > 59) return null;
  if (meridiem === undefined) return h <= 23 ? h * 60 + m : null;
  if (h < 1 || h > 12) return null;
  const pm = meridiem.toLowerCase() === "pm";
  return ((h % 12) + (pm ? 12 : 0)) * 60 + m;
}

/** The first clock time in the text: "11am", "9:30 pm" or "14:30". */
function findTime(text: string): { minutes: number; raw: string } | null {
  const m = TIME_RE.exec(text);
  if (!m) return null;
  const minutes = m[3] !== undefined ? parseClock(m[1] ?? "", m[2], m[3]) : parseClock(m[4] ?? "", m[5], undefined);
  return minutes === null ? null : { minutes, raw: m[0] };
}

/**
 * A range such as "3 to 4pm" or "3-4pm". The start takes the end's am/pm,
 * unless that would make it later than the end; then it is am.
 */
function findTimeRange(text: string): { startMinutes: number; endMinutes: number; raw: string } | null {
  const m = TIME_RANGE_RE.exec(text);
  if (!m) return null;
  const end = parseClock(m[4] ?? "", m[5], m[6]);
  let start = parseClock(m[1] ?? "", m[2], m[3] ?? m[6]);
  if (end === null || start === null) return null;
  if (m[3] === undefined && start > end) start = parseClock(m[1] ?? "", m[2], "am");
  return start === null ? null : { startMinutes: start, endMinutes: end, raw: m[0] };
}

/** The weekday named in the text (0 = Monday), with the word that named it. */
function findWeekday(text: string): { index: number; raw: string } | null {
  const m = WEEKDAY_RE.exec(text);
  if (!m) return null;
  return { index: WEEKDAY_SHORT.indexOf((m[1] ?? "").slice(0, 3).toLowerCase()), raw: m[0] };
}

/**
 * The date a time belongs to: "day after tomorrow", "tomorrow", "today", or a weekday.
 * With no date word, today if the time is still ahead, else tomorrow. A weekday that is
 * today counts as today only if the time is still ahead; otherwise it is a week later.
 */
function resolveDate(text: string, today: string, startMinutes: number, nowMinutes: number, weekday: number | null): string {
  if (/\bday after tomorrow\b/i.test(text)) return addDays(today, 2);
  if (/\b(tomorrow|tmrw)\b/i.test(text)) return addDays(today, 1);
  if (/\btoday\b/i.test(text)) return today;
  const ahead = startMinutes > nowMinutes;
  if (weekday !== null) {
    const delta = (weekday - weekdayMondayFirst(today) + 7) % 7;
    return addDays(today, delta === 0 && !ahead ? 7 : delta);
  }
  return ahead ? today : addDays(today, 1);
}

/** The first amount in the text as whole paise: a marked one ("₹80", "Rs 500") first, else a bare number. */
function findAmount(text: string): Amount | null {
  const marked = AMOUNT_BEFORE.exec(text) ?? AMOUNT_AFTER.exec(text);
  if (marked) {
    const paise = parseRupeesToPaise(marked[1] ?? "");
    if (paise !== null && paise > 0) return { paise, raw: marked[0], marked: true };
  }
  for (const m of text.matchAll(BARE_NUMBER)) {
    const paise = parseRupeesToPaise(m[1] ?? "");
    if (paise !== null && paise > 0) return { paise, raw: m[0], marked: false };
  }
  return null;
}

function findPaymentMode(text: string): { mode: string; raw: string } | null {
  for (const [mode, re] of PAYMENT_MODES) {
    const m = re.exec(text);
    if (m) return { mode, raw: m[0] };
  }
  return null;
}

function findCategory(text: string): string {
  return CATEGORY_RULES.find(([, re]) => re.test(text))?.[0] ?? "Other";
}

/** The expense title: the text without the amount, the payment mode and the spend words. */
function expenseTitle(text: string, amountRaw: string, paymentRaw: string | undefined): string {
  let rest = removeOnce(text, amountRaw);
  if (paymentRaw) rest = removeOnce(rest, paymentRaw);
  rest = rest.replace(/^\s*(?:spent|paid|bought|expense)\b/i, " ").replace(/^\s*(?:on|for)\b/i, " ");
  return capitalise(trimTitle(rest)) || "Expense";
}

/** The work title: the text without the duration and the leading "worked on" style words. */
function workTitle(text: string): string {
  const duration = DURATION_RE.exec(text)?.[0];
  const rest = duration ? removeOnce(text, duration) : text;
  const cleaned = rest.replace(/^\s*(?:worked|working|work|focused|focus)(?:\s+on)?\b/i, " ");
  return capitalise(trimTitle(cleaned)) || "Work";
}

/** Minutes for "2h", "1.5 hours" or "45 min"; undefined when the text has no positive duration. */
function findDuration(text: string): number | undefined {
  const m = DURATION_RE.exec(text);
  if (!m) return undefined;
  const value = Number(m[1]);
  const minutes = Math.round((m[2] ?? "").toLowerCase().startsWith("h") ? value * 60 : value);
  return minutes > 0 ? minutes : undefined;
}

/** "11:00 am" for minutes after midnight. */
function formatClock(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = String(minutes % 60).padStart(2, "0");
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "am" : "pm"}`;
}

/** "today", "tomorrow", or "Monday 18 Jan". */
function dayLabel(date: string, today: string): string {
  if (date === today) return "today";
  if (date === addDays(today, 1)) return "tomorrow";
  const month = MONTH_NAMES[Number(date.slice(5, 7)) - 1] ?? "";
  const weekday = WEEKDAY_NAMES[weekdayMondayFirst(date)] ?? "";
  return `${weekday} ${Number(date.slice(8, 10))} ${month}`;
}

function minutesLabel(minutes: number): string {
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

/** The UTC timestamp of a wall-clock time on a date in `tz`. Minutes past midnight roll into the next day. */
function wallClockToUtcMs(dateKey: string, minutes: number, tz: string): number {
  const [y = 1970, mo = 1, d = 1] = dateKey.split("-").map(Number);
  const wanted = Date.UTC(y, mo - 1, d, 0, minutes);
  let utc = wanted;
  for (let pass = 0; pass < 2; pass++) {
    const seen = localParts(new Date(utc), tz);
    const [sy = 1970, sm = 1, sd = 1] = seen.date.split("-").map(Number);
    utc += wanted - Date.UTC(sy, sm - 1, sd, 0, seen.minutes);
  }
  return utc;
}
