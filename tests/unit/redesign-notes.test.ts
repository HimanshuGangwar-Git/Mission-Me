import { describe, expect, it } from "vitest";
import {
  deriveTitle,
  isPurgeable,
  lineAsTask,
  mergeSave,
  parseChecklist,
  searchNotes,
  toggleChecklistLine,
  trashDeadlineMs,
  type NoteSummary,
} from "@/lib/notesRules";

const DAY = 86_400_000;
const KOLKATA = "Asia/Kolkata";
/** 14 January 2027 at 10:32 in Kolkata, which is 05:02 UTC. */
const NOW = Date.UTC(2027, 0, 14, 5, 2);

const base = {
  title: "Groceries",
  baseVersion: 3,
  serverVersion: 3,
  serverText: "Oats",
  newText: "Oats\nPaneer",
  nowMs: NOW,
  tz: KOLKATA,
};

describe("mergeSave", () => {
  it("saves when the server is still at the version the editor opened", () => {
    expect(mergeSave(base)).toEqual({ action: "save", version: 4 });
  });

  it("saves when the server already holds exactly the text being saved", () => {
    expect(mergeSave({ ...base, serverVersion: 5, serverText: "Oats\nPaneer" })).toEqual({
      action: "save",
      version: 6,
    });
  });

  it("keeps both on a conflict: the original keeps the server text and the edit becomes a copy", () => {
    expect(mergeSave({ ...base, serverVersion: 4, serverText: "Oats\nRice" })).toEqual({
      action: "keepBoth",
      serverKeeps: "Oats\nRice",
      copyTitle: "Groceries (conflict copy, 14 Jan 10:32)",
      copyText: "Oats\nPaneer",
    });
  });

  it("never reports a save on a conflict, so the server text cannot be overwritten", () => {
    const result = mergeSave({ ...base, serverVersion: 9, serverText: "Rice" });
    expect(result.action).toBe("keepBoth");
    expect(result).toMatchObject({ serverKeeps: "Rice" });
  });

  it("writes the copy time in the given timezone, including across a date line", () => {
    // 19:00 UTC on 14 January is 00:30 on 15 January in Kolkata, but still 14 January in New York (14:00 EST).
    const overnight = Date.UTC(2027, 0, 14, 19, 0);
    const kolkata = mergeSave({ ...base, serverVersion: 4, serverText: "Rice", nowMs: overnight });
    expect(kolkata).toMatchObject({ copyTitle: "Groceries (conflict copy, 15 Jan 00:30)" });
    const newYork = mergeSave({ ...base, serverVersion: 4, serverText: "Rice", nowMs: overnight, tz: "America/New_York" });
    expect(newYork).toMatchObject({ copyTitle: "Groceries (conflict copy, 14 Jan 14:00)" });
  });

  it("titles the copy of an untitled note 'Untitled'", () => {
    const result = mergeSave({ ...base, title: "   ", serverVersion: 4, serverText: "Rice" });
    expect(result).toMatchObject({ copyTitle: "Untitled (conflict copy, 14 Jan 10:32)" });
  });
});

describe("trash", () => {
  const trashedAt = Date.UTC(2027, 0, 1, 8, 0);

  it("sets the purge deadline exactly 30 days after the note was trashed", () => {
    expect(trashDeadlineMs(trashedAt)).toBe(trashedAt + 30 * DAY);
    expect(trashDeadlineMs(trashedAt)).toBe(Date.UTC(2027, 0, 31, 8, 0));
  });

  it("keeps a note until its deadline passes, and purges it after", () => {
    const deadline = trashDeadlineMs(trashedAt);
    expect(isPurgeable(trashedAt, trashedAt + 29 * DAY)).toBe(false);
    expect(isPurgeable(trashedAt, deadline - 1)).toBe(false);
    expect(isPurgeable(trashedAt, deadline)).toBe(false);
    expect(isPurgeable(trashedAt, deadline + 1)).toBe(true);
  });
});

describe("deriveTitle", () => {
  it("takes the first line and drops the heading and checkbox markup", () => {
    expect(deriveTitle("# Groceries\n- [ ] Oats")).toBe("Groceries");
    expect(deriveTitle("- [x] **Call** the bank")).toBe("Call the bank");
    expect(deriveTitle("- **Bold** item")).toBe("Bold item");
  });

  it("skips lines that are empty once their markup is removed", () => {
    expect(deriveTitle("\n \n## Budget review\nbody")).toBe("Budget review");
    expect(deriveTitle("# \n- [ ]\nFirst real line")).toBe("First real line");
  });

  it("is 'Untitled' when no line has text", () => {
    expect(deriveTitle("")).toBe("Untitled");
    expect(deriveTitle("  \n\t\n")).toBe("Untitled");
    expect(deriveTitle("# \n- [ ] **")).toBe("Untitled");
  });

  it("ignores the carriage return of a Windows line ending", () => {
    expect(deriveTitle("Line one\r\nLine two")).toBe("Line one");
  });

  it("cuts a long title to 80 characters", () => {
    expect(deriveTitle("a".repeat(120))).toBe("a".repeat(80));
    expect(deriveTitle("😀".repeat(100))).toBe("😀".repeat(80));
  });

  it("does not leave a space at the end of a cut title", () => {
    expect(deriveTitle(`${"a".repeat(79)} b`)).toBe("a".repeat(79));
  });
});

describe("checklists", () => {
  const body = "Groceries\n- [ ] Oats\n- [x] Coffee\nnot a box\n  - [X] Tea\n[ ] no dash";

  it("lists every checkbox line with its index, text and state", () => {
    expect(parseChecklist(body)).toEqual([
      { lineIndex: 1, text: "Oats", checked: false },
      { lineIndex: 2, text: "Coffee", checked: true },
      { lineIndex: 4, text: "Tea", checked: true },
    ]);
  });

  it("returns plain text for items with bold markup", () => {
    expect(parseChecklist("- [ ] **Buy** milk")).toEqual([{ lineIndex: 0, text: "Buy milk", checked: false }]);
  });

  it("toggles a box between unchecked and checked, and leaves the other lines alone", () => {
    const text = "# Groceries\n- [ ] Oats\n- [x] Coffee\nnote";
    expect(toggleChecklistLine(text, 1)).toBe("# Groceries\n- [x] Oats\n- [x] Coffee\nnote");
    expect(toggleChecklistLine(text, 2)).toBe("# Groceries\n- [ ] Oats\n- [ ] Coffee\nnote");
    expect(toggleChecklistLine(toggleChecklistLine(text, 1), 1)).toBe(text);
  });

  it("unticks an uppercase X", () => {
    expect(toggleChecklistLine("- [X] Tea", 0)).toBe("- [ ] Tea");
  });

  it("keeps Windows line endings when it toggles", () => {
    expect(toggleChecklistLine("- [ ] a\r\nnote\r\n", 0)).toBe("- [x] a\r\nnote\r\n");
  });

  it("returns the body unchanged for a line that is not a checkbox, or for a line that does not exist", () => {
    const text = "# Groceries\n- [ ] Oats\nnote";
    expect(toggleChecklistLine(text, 0)).toBe(text);
    expect(toggleChecklistLine(text, 2)).toBe(text);
    expect(toggleChecklistLine(text, 9)).toBe(text);
    expect(toggleChecklistLine(text, -1)).toBe(text);
  });
});

describe("lineAsTask", () => {
  const body = [
    "Groceries",
    "- [ ] Call the bank",
    "- Water the plants",
    "# Video idea",
    "Remind me to pay the card bill",
    "Reminders are fun",
    "- [ ] Remind me to call Mum",
  ].join("\n");

  it("turns checkbox and bullet lines into tasks, without the markup", () => {
    expect(lineAsTask(body, 1)).toEqual({ kind: "task", text: "Call the bank" });
    expect(lineAsTask(body, 2)).toEqual({ kind: "task", text: "Water the plants" });
  });

  it("turns a line that starts with a reminder cue into a reminder, without the cue", () => {
    expect(lineAsTask(body, 4)).toEqual({ kind: "reminder", text: "pay the card bill" });
    expect(lineAsTask(body, 6)).toEqual({ kind: "reminder", text: "call Mum" });
  });

  it("turns headings and plain lines into content, and does not read 'Reminders' as a cue", () => {
    expect(lineAsTask(body, 0)).toEqual({ kind: "content", text: "Groceries" });
    expect(lineAsTask(body, 3)).toEqual({ kind: "content", text: "Video idea" });
    expect(lineAsTask(body, 5)).toEqual({ kind: "content", text: "Reminders are fun" });
  });

  it("returns empty content for a line that does not exist", () => {
    expect(lineAsTask(body, 99)).toEqual({ kind: "content", text: "" });
  });
});

describe("searchNotes", () => {
  const notes: NoteSummary[] = [
    { id: "a", title: "Reel hooks", body: "Start with the mistake.", pinned: true, updatedAtMs: 100, category: "ideas" },
    { id: "b", title: "Groceries", body: "- [ ] Oats\n- [ ] Paneer", pinned: false, updatedAtMs: 300, category: "lists" },
    { id: "c", title: "Budget review", body: "Ask for actual TRAVEL spend.", pinned: false, updatedAtMs: 200, category: "work" },
    { id: "d", title: "Inbox", body: "Misc thoughts", pinned: false, updatedAtMs: 400, category: "general" },
    { id: "e", title: "Video idea", body: "Seven days, one clip each morning.", pinned: true, updatedAtMs: 50, category: "ideas" },
  ];
  const ids = (found: NoteSummary[]): string[] => found.map((n) => n.id);

  it("shows pinned notes first, then the most recently updated", () => {
    expect(ids(searchNotes(notes, "", "all"))).toEqual(["a", "e", "d", "b", "c"]);
  });

  it("matches the body, without case, and trims the query", () => {
    expect(ids(searchNotes(notes, "  oats  ", "all"))).toEqual(["b"]);
    expect(ids(searchNotes(notes, "travel", "all"))).toEqual(["c"]);
  });

  it("matches the title", () => {
    expect(ids(searchNotes(notes, "REEL", "all"))).toEqual(["a"]);
  });

  it("filters by tab, and 'all' includes notes in the general category", () => {
    expect(ids(searchNotes(notes, "morning", "ideas"))).toEqual(["e"]);
    expect(ids(searchNotes(notes, "morning", "work"))).toEqual([]);
    expect(ids(searchNotes(notes, "misc", "all"))).toEqual(["d"]);
    expect(ids(searchNotes(notes, "misc", "ideas"))).toEqual([]);
    expect(ids(searchNotes(notes, "", "lists"))).toEqual(["b"]);
  });

  it("does not change the list it is given", () => {
    const before = ids(notes);
    searchNotes(notes, "", "all");
    expect(ids(notes)).toEqual(before);
  });
});
