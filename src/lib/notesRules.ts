// Note rules for the redesign: saving without losing someone else's edit, the 30-day trash, titles,
// checklists, turning a line into a task, and search. Notes are plain text with light markup:
// "# heading", "- bullet", "- [ ] item", "- [x] item", and **bold** inline. Pure logic.

import { localParts, minutesToTime } from "./time";

export type NoteCategory = "general" | "ideas" | "lists" | "work";
export type NoteTab = "all" | "ideas" | "lists" | "work";

/** The fields of a note that search and sorting use. */
export type NoteSummary = {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  updatedAtMs: number;
  category: NoteCategory;
};

export type MergeInput = {
  /** The note's current title. A conflict copy's title starts with it. */
  title: string;
  /** The version the editor opened. */
  baseVersion: number;
  /** The version the server holds now. */
  serverVersion: number;
  /** The text the server holds now. */
  serverText: string;
  /** The text the editor wants to save. */
  newText: string;
  nowMs: number;
  /** Zone for the time in the copy's title, for example "Asia/Kolkata". */
  tz: string;
};

export type MergeResult =
  | { action: "save"; version: number }
  | { action: "keepBoth"; serverKeeps: string; copyTitle: string; copyText: string };

export type LineKind = "task" | "reminder" | "content";

export type ChecklistItem = { lineIndex: number; text: string; checked: boolean };

const DAY_MS = 86_400_000;
const TRASH_DAYS = 30;
const TITLE_MAX = 80;
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A checkbox line: "- [ ]", "- [x]" or "- [X]", with optional indent. Group 1 is the mark. */
const CHECKBOX_RE = /^\s*-\s+\[([ xX])\]/;
const BULLET_RE = /^\s*-(?:\s+|$)/;
/** "Remind me to", "Reminder:" and similar at the start of a line. */
const REMINDER_CUE_RE = /^remind(?:er)?\b(?:\s+me)?(?:\s+to)?\s*:?\s*/i;

/** "14 Jan 10:32" for an instant, read in `tz`. The day has no leading zero and the time is 24-hour. */
function stampOf(nowMs: number, tz: string): string {
  const { date, minutes } = localParts(new Date(nowMs), tz);
  const day = Number(date.slice(8, 10));
  const month = MONTHS_SHORT[Number(date.slice(5, 7)) - 1] ?? "";
  return `${day} ${month} ${minutesToTime(minutes)}`;
}

/**
 * Decides how to save an edit without silently overwriting someone else's change.
 * - Save when the server is still at the version the editor opened, or when the server already holds
 *   exactly the text being saved. The caller then writes `newText` as version `serverVersion + 1`.
 * - Otherwise keep both. The original note keeps `serverText`, unchanged. `newText` is saved as a new
 *   conflict copy titled "<title> (conflict copy, 14 Jan 10:32)", where the time is local time in `tz`.
 *   An empty title becomes "Untitled". The caller must not write `newText` over the original.
 */
export function mergeSave(input: MergeInput): MergeResult {
  if (input.serverVersion === input.baseVersion || input.serverText === input.newText) {
    return { action: "save", version: input.serverVersion + 1 };
  }
  const title = input.title.trim() || "Untitled";
  return {
    action: "keepBoth",
    serverKeeps: input.serverText,
    copyTitle: `${title} (conflict copy, ${stampOf(input.nowMs, input.tz)})`,
    copyText: input.newText,
  };
}

/** When a note trashed at `trashedAtMs` is purged: 30 days later. */
export function trashDeadlineMs(trashedAtMs: number): number {
  return trashedAtMs + TRASH_DAYS * DAY_MS;
}

/** True once the trash deadline has passed. On the deadline itself the note is still kept. */
export function isPurgeable(trashedAtMs: number, nowMs: number): boolean {
  return nowMs > trashDeadlineMs(trashedAtMs);
}

/** Removes inline **bold** markers and surrounding whitespace. */
function stripInline(text: string): string {
  return text.replace(/\*\*/g, "").trim();
}

/** A line without its heading, bullet, checkbox or bold markers, trimmed. */
function plainLine(line: string): string {
  const withoutBlockMarkup = line
    .replace(/^\s*#{1,6}(?:\s+|$)/, "")
    .replace(/^\s*-(?:\s+|$)/, "")
    .replace(/^\s*\[[ xX]\](?:\s+|$)/, "");
  return stripInline(withoutBlockMarkup);
}

/**
 * A title taken from the body: the first line that has text once its markup is removed, trimmed,
 * and cut to 80 characters (code points). "Untitled" when no line has text.
 */
export function deriveTitle(body: string): string {
  for (const line of body.split("\n")) {
    const text = plainLine(line);
    if (text !== "") return Array.from(text).slice(0, TITLE_MAX).join("").trimEnd();
  }
  return "Untitled";
}

/** Every checkbox line in the body, in order. `text` is the item without its checkbox, as plain text. */
export function parseChecklist(body: string): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  body.split("\n").forEach((line, lineIndex) => {
    const match = CHECKBOX_RE.exec(line);
    if (match === null) return;
    items.push({ lineIndex, text: stripInline(line.slice(match[0].length)), checked: match[1] !== " " });
  });
  return items;
}

/**
 * Flips one checkbox line between "- [ ]" and "- [x]". Every other character of the body stays as it
 * was, line endings included. Returns the body unchanged when `lineIndex` is not a checkbox line.
 */
export function toggleChecklistLine(body: string, lineIndex: number): string {
  const lines = body.split("\n");
  const line = lines[lineIndex];
  const match = line === undefined ? null : CHECKBOX_RE.exec(line);
  if (line === undefined || match === null) return body;
  const markAt = match[0].length - 2; // the mark sits just before the closing "]"
  const mark = match[1] === " " ? "x" : " ";
  lines[lineIndex] = line.slice(0, markAt) + mark + line.slice(markAt + 1);
  return lines.join("\n");
}

/**
 * Suggests what one line could become: a task, a reminder, or content (an idea). The text is plain.
 * - A line that starts with "Remind me to", "Reminder:" or similar is a reminder. The cue is removed.
 * - A bullet or checkbox line is a task.
 * - Anything else, including headings and plain lines, is content.
 * Returns content with empty text when `lineIndex` is out of range. The body is not changed.
 */
export function lineAsTask(body: string, lineIndex: number): { kind: LineKind; text: string } {
  const line = body.split("\n")[lineIndex];
  if (line === undefined) return { kind: "content", text: "" };
  const text = plainLine(line);
  const cue = REMINDER_CUE_RE.exec(text);
  const cueLength = cue === null ? 0 : (cue[0] ?? "").length;
  if (cue !== null && text.length > cueLength) {
    return { kind: "reminder", text: text.slice(cueLength).trim() };
  }
  return { kind: BULLET_RE.test(line) ? "task" : "content", text };
}

/**
 * The notes that match `query` in the given tab, pinned notes first and then the most recently updated.
 * The query is trimmed and matched without case, in the title or the body. An empty query matches every
 * note. "all" includes every category, including "general". Each other tab shows one category.
 * Returns a new array. The input is not changed.
 */
export function searchNotes<T extends NoteSummary>(notes: readonly T[], query: string, tab: NoteTab): T[] {
  const needle = query.trim().toLowerCase();
  return notes
    .filter((note) => tab === "all" || note.category === tab)
    .filter(
      (note) =>
        needle === "" || note.title.toLowerCase().includes(needle) || note.body.toLowerCase().includes(needle),
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAtMs - a.updatedAtMs);
}
