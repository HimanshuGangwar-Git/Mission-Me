// Import and export of calendar events in iCalendar (.ics) format. Pure logic: no files, network or database.
// Exports write UTC times. Imports read TZID times in their own zone and floating times in the default zone.
// Bad events are skipped with a warning, so one broken event never stops the rest of a file.

import { DEFAULT_TIMEZONE, localDateKey, localTimeToIso, type Repeat, type RepeatKind } from "./calendarRules";

/** An event as it appears in a calendar file. `uid` identifies it across imports. */
export type IcsEvent = {
  uid: string;
  title: string;
  description: string;
  location: string;
  /** UTC ISO string. For an all-day event, the instant of local midnight in the timezone used for the import. */
  startsAt: string;
  /** UTC ISO string, or null. For an all-day event, the instant of local midnight that ends its last day. */
  endsAt: string | null;
  allDay: boolean;
  repeat: Repeat | null;
  /** UTC ISO string of the last instant a series may start, or null for no end. */
  until: string | null;
};

/** The result of reading a calendar file. Skipped or partly read events are explained in `warnings`. */
export type IcsParseResult = { events: IcsEvent[]; warnings: string[] };

/** Options for writing a calendar file. `now` sets DTSTAMP, so the output is the same for the same input. */
export type IcsSerializeOptions = { now: Date; timezone?: string; prodId?: string; calendarName?: string };

const DEFAULT_PRODID = "-//Mission Me//Calendar//EN";
const DAYS: readonly string[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const FREQS: Record<string, RepeatKind | undefined> = {
  DAILY: "daily",
  WEEKLY: "weekly",
  MONTHLY: "monthly",
  YEARLY: "yearly",
};
const RULE_KEYS_HANDLED = ["FREQ", "INTERVAL", "UNTIL", "COUNT", "BYDAY", "WKST"];
const LINE_OCTETS = 75;
const DAY_MS = 86_400_000;
const TIME_RE = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/;

/** One content line: its name in upper case, its parameters, and its raw value. */
type Prop = { name: string; params: Record<string, string>; value: string };

/** A date or date-time as written in the file, before it is turned into an instant. */
type IcsTime = { dateKey: string; seconds: number; hasTime: boolean; utc: boolean };

/** A start or end time turned into an instant. `zone` is the timezone it was written in. */
type ParsedTime = { iso: string; allDay: boolean; dateKey: string; zone: string };

/** Splits a content line into its name, parameters and value. The value starts after the first colon outside quotes. */
function parseLine(line: string): Prop | null {
  let inQuotes = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ":" && !inQuotes) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const [rawName = "", ...rawParams] = line.slice(0, colon).split(";");
  const name = rawName.trim().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (const part of rawParams) {
    const eq = part.indexOf("=");
    if (eq > 0) params[part.slice(0, eq).trim().toUpperCase()] = part.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name, params, value: line.slice(colon + 1) };
}

/** Joins folded lines. A line that starts with a space or a tab continues the line before it. */
function unfold(text: string): string[] {
  const lines: string[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const last = lines.length - 1;
    if ((raw.startsWith(" ") || raw.startsWith("\t")) && last >= 0) lines[last] = (lines[last] ?? "") + raw.slice(1);
    else lines.push(raw);
  }
  return lines;
}

/** Reverses text escaping: \\ gives a backslash, \; a semicolon, \, a comma, and \n a new line. */
function unescapeText(value: string): string {
  return value.replace(/\\(.)/g, (_match: string, ch: string) => (ch === "n" || ch === "N" ? "\n" : ch));
}

/** Escapes a text value for output. Line breaks become the two characters \n. */
function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
}

/** The number of UTF-8 bytes in one character (a code point). */
function octetsOf(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code < 0x10000) return 3;
  return 4;
}

/** Folds a content line so that no physical line is longer than 75 octets. Characters are never split. */
function foldLine(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const octets = octetsOf(ch);
    if (size + octets > LINE_OCTETS) {
      out.push(current);
      current = " ";
      size = 1;
    }
    current += ch;
    size += octets;
  }
  out.push(current);
  return out;
}

/** Reads "20270114", "20270114T090000" or "20270114T090000Z". Returns null when it is not a real date or time. */
function parseIcsTime(value: string): IcsTime | null {
  const m = TIME_RE.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  const hh = Number(m[4] ?? 0);
  const mm = Number(m[5] ?? 0);
  const ss = Number(m[6] ?? 0);
  if (hh > 23 || mm > 59 || ss > 59) return null;
  return {
    dateKey: `${m[1]}-${m[2]}-${m[3]}`,
    seconds: hh * 3600 + mm * 60 + ss,
    hasTime: m[4] !== undefined,
    utc: m[7] === "Z",
  };
}

/** The UTC ISO string for a date and a number of seconds after midnight UTC. */
function utcIso(dateKey: string, seconds: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + seconds * 1000).toISOString();
}

/** The date after a "YYYY-MM-DD" date, as the same kind of key. */
function nextDay(dateKey: string): string {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

/** Turns a DTSTART or DTEND property into an instant. Throws if its timezone is not known. */
function readTime(prop: Prop, tz: string): ParsedTime | null {
  const t = parseIcsTime(prop.value.trim().toUpperCase());
  if (!t) return null;
  // A date is a calendar day in the import's zone, whatever TZID says. Only a timed value uses its own zone.
  const allDay = prop.params.VALUE === "DATE" || !t.hasTime;
  const zone = allDay ? tz : (prop.params.TZID ?? tz);
  const iso = allDay
    ? localTimeToIso(t.dateKey, 0, zone)
    : t.utc
      ? utcIso(t.dateKey, t.seconds)
      : localTimeToIso(t.dateKey, t.seconds, zone);
  return { iso, allDay, dateKey: t.dateKey, zone };
}

/** Reads an RRULE value into a repeat and an until instant. Anything the app cannot represent is reported and dropped. */
function readRule(
  value: string,
  start: ParsedTime,
  where: string,
  warnings: string[],
): { repeat: Repeat | null; until: string | null } {
  const once = { repeat: null, until: null };
  const rule = new Map<string, string>();
  for (const part of value.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) rule.set(part.slice(0, eq).trim().toUpperCase(), part.slice(eq + 1).trim().toUpperCase());
  }
  const kind = FREQS[rule.get("FREQ") ?? ""];
  const interval = rule.has("INTERVAL") ? Number(rule.get("INTERVAL")) : 1;
  const byday = rule.get("BYDAY");
  const weekdays = byday === undefined ? undefined : byday.split(",").map((d) => DAYS.indexOf(d));
  const unknown = [...rule.keys()].filter((key) => !RULE_KEYS_HANDLED.includes(key));

  let reason: string | null = null;
  if (kind === undefined) reason = `FREQ=${rule.get("FREQ") ?? "(missing)"} is not supported`;
  else if (!Number.isInteger(interval) || interval < 1 || interval > 366) reason = "INTERVAL must be from 1 to 366";
  else if (unknown.length > 0) reason = `${unknown.join(", ")} is not supported`;
  else if (weekdays !== undefined && (kind !== "weekly" || weekdays.includes(-1))) {
    reason = "BYDAY is only supported on weekly repeats with plain day names";
  }
  if (reason !== null || kind === undefined) {
    warnings.push(`${where}: its repeat rule ${reason ?? "is not supported"}, so it was imported once.`);
    return once;
  }

  if (rule.has("COUNT")) warnings.push(`${where}: COUNT is ignored, so it repeats without an end.`);
  let until: string | null = null;
  const untilRaw = rule.get("UNTIL");
  if (untilRaw !== undefined) {
    const t = parseIcsTime(untilRaw);
    if (!t) warnings.push(`${where}: UNTIL is not a valid date, so the repeat has no end.`);
    else if (!t.hasTime) until = new Date(Date.parse(localTimeToIso(nextDay(t.dateKey), 0, start.zone)) - 1).toISOString();
    else until = t.utc ? utcIso(t.dateKey, t.seconds) : localTimeToIso(t.dateKey, t.seconds, start.zone);
  }
  const repeat: Repeat = weekdays !== undefined && kind === "weekly" ? { kind, interval, weekdays } : { kind, interval };
  return { repeat, until };
}

/** Builds one event from its properties. Returns null, with a warning, when it cannot be used. */
function readEvent(props: Map<string, Prop>, label: string, tz: string, warnings: string[]): IcsEvent | null {
  const uid = unescapeText(props.get("UID")?.value ?? "");
  if (!uid.trim()) {
    warnings.push(`${label} skipped: it has no UID.`);
    return null;
  }
  const where = `${label} (${uid})`;
  if (props.has("RECURRENCE-ID")) {
    warnings.push(`${where} skipped: a change to one occurrence is not supported.`);
    return null;
  }
  const startProp = props.get("DTSTART");
  const start = startProp ? readTime(startProp, tz) : null;
  if (!start) {
    warnings.push(`${where} skipped: its start time is missing or not valid.`);
    return null;
  }
  const endProp = props.get("DTEND");
  const end = endProp ? readTime(endProp, tz) : null;
  if (endProp && !end) warnings.push(`${where}: its end time is not valid, so it has no end.`);
  const endsAt = end && Date.parse(end.iso) > Date.parse(start.iso) ? end.iso : null;
  if (end && endsAt === null && Date.parse(end.iso) < Date.parse(start.iso)) {
    warnings.push(`${where}: its end is before its start, so it has no end.`);
  }
  const rule = props.has("RRULE") ? readRule(props.get("RRULE")?.value ?? "", start, where, warnings) : null;
  if (props.has("EXDATE")) warnings.push(`${where}: excluded dates (EXDATE) are ignored, so they still show.`);

  const summary = unescapeText(props.get("SUMMARY")?.value ?? "");
  return {
    uid,
    title: summary.trim() ? summary : "Untitled event",
    description: unescapeText(props.get("DESCRIPTION")?.value ?? ""),
    location: unescapeText(props.get("LOCATION")?.value ?? ""),
    startsAt: start.iso,
    endsAt,
    allDay: start.allDay,
    repeat: rule?.repeat ?? null,
    until: rule?.until ?? null,
  };
}

/** Wraps readEvent so that a timezone or time that cannot be read skips only that event. */
function buildEvent(props: Map<string, Prop>, label: string, tz: string, warnings: string[]): IcsEvent | null {
  try {
    return readEvent(props, label, tz, warnings);
  } catch {
    warnings.push(`${label} skipped: its times or timezone could not be read.`);
    return null;
  }
}

/**
 * Reads the events in an .ics file. Only VEVENT blocks are used. Alarms, timezone definitions and other
 * blocks are ignored, and so are unknown properties. A broken event adds a warning and is skipped.
 * @param defaultTimezone the zone for floating times, and for all-day dates, for example "Asia/Kolkata".
 */
export function parseIcs(text: string, defaultTimezone: string = DEFAULT_TIMEZONE): IcsParseResult {
  const events: IcsEvent[] = [];
  const warnings: string[] = [];
  const stack: string[] = [];
  let current: Map<string, Prop> | null = null;
  let count = 0;

  for (const line of unfold(text)) {
    const prop = parseLine(line);
    if (!prop) continue;
    if (prop.name === "BEGIN") {
      const what = prop.value.trim().toUpperCase();
      stack.push(what);
      if (what === "VEVENT") {
        count++;
        if (current) warnings.push(`Event ${count - 1} skipped: a new event starts before it ends.`);
        current = new Map();
      }
    } else if (prop.name === "END") {
      const what = prop.value.trim().toUpperCase();
      const top = stack.pop();
      if (what === "VEVENT" && current) {
        if (top === "VEVENT") {
          const ev = buildEvent(current, `Event ${count}`, defaultTimezone, warnings);
          if (ev) events.push(ev);
        } else {
          warnings.push(`Event ${count} skipped: its blocks do not close in order.`);
        }
        current = null;
      }
    } else if (current && stack[stack.length - 1] === "VEVENT" && !current.has(prop.name)) {
      current.set(prop.name, prop);
    }
  }
  if (current) warnings.push(`Event ${count} skipped: it has no END:VEVENT.`);
  return { events, warnings };
}

/** The UTC basic format used in .ics files, for example 20270114T043000Z. Milliseconds are dropped. */
function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
}

/** The RRULE value for a repeat, with UNTIL in UTC. */
function ruleOf(repeat: Repeat, until: string | null): string {
  const parts = [`FREQ=${repeat.kind.toUpperCase()}`];
  if (repeat.interval !== 1) parts.push(`INTERVAL=${repeat.interval}`);
  if (repeat.kind === "weekly" && repeat.weekdays) {
    parts.push(`BYDAY=${repeat.weekdays.map((d) => DAYS[d] ?? "MO").join(",")}`);
  }
  if (until) parts.push(`UNTIL=${utcStamp(Date.parse(until))}`);
  return parts.join(";");
}

/**
 * Writes events as an .ics calendar, with CRLF line endings. Timed events use UTC. All-day events use
 * the dates in `timezone` (default Asia/Kolkata). Text is escaped and lines are folded at 75 octets.
 */
export function serializeIcs(events: readonly IcsEvent[], options: IcsSerializeOptions): string {
  const tz = options.timezone ?? DEFAULT_TIMEZONE;
  const stamp = utcStamp(options.now.getTime());
  const dateOnly = (iso: string): string => localDateKey(iso, tz).replace(/-/g, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:${escapeText(options.prodId ?? DEFAULT_PRODID)}`, "CALSCALE:GREGORIAN"];
  if (options.calendarName) lines.push(`X-WR-CALNAME:${escapeText(options.calendarName)}`);

  for (const ev of events) {
    lines.push("BEGIN:VEVENT", `UID:${escapeText(ev.uid)}`, `DTSTAMP:${stamp}`);
    if (ev.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${dateOnly(ev.startsAt)}`);
      if (ev.endsAt) lines.push(`DTEND;VALUE=DATE:${dateOnly(ev.endsAt)}`);
    } else {
      lines.push(`DTSTART:${utcStamp(Date.parse(ev.startsAt))}`);
      if (ev.endsAt) lines.push(`DTEND:${utcStamp(Date.parse(ev.endsAt))}`);
    }
    lines.push(`SUMMARY:${escapeText(ev.title)}`);
    if (ev.location) lines.push(`LOCATION:${escapeText(ev.location)}`);
    if (ev.description) lines.push(`DESCRIPTION:${escapeText(ev.description)}`);
    if (ev.repeat) lines.push(`RRULE:${ruleOf(ev.repeat, ev.until)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.flatMap(foldLine).map((line) => `${line}\r\n`).join("");
}

/**
 * Decides what an import writes. An event whose UID is already stored goes to `toUpdate`, never to `toInsert`,
 * so importing the same file twice inserts nothing the second time. If a UID appears twice in one file,
 * the last copy is used.
 */
export function planImport(
  incoming: readonly IcsEvent[],
  existingUids: ReadonlySet<string>,
): { toInsert: IcsEvent[]; toUpdate: IcsEvent[] } {
  const byUid = new Map<string, IcsEvent>();
  for (const ev of incoming) byUid.set(ev.uid, ev);
  const toInsert: IcsEvent[] = [];
  const toUpdate: IcsEvent[] = [];
  for (const ev of byUid.values()) {
    if (existingUids.has(ev.uid)) toUpdate.push(ev);
    else toInsert.push(ev);
  }
  return { toInsert, toUpdate };
}
