import { describe, expect, it } from "vitest";
import { JOURNAL_LIMITS, PROMPTS, cleanBody, cleanGratitude, entryMatches, entryPreview, isEntryEmpty, promptFor, sortEntriesNewestFirst } from "@/lib/journal";
import { DEFAULT_UNIT, finishedOn, groupLearning, learningCounts, progressPercent, progressText, quickStep, startedOn, validateProgress } from "@/lib/learning";
import type { LearningItemRow } from "@/lib/types";

describe("journal: prompts", () => {
  it("offers a prompt for each day, and another one when asked", () => {
    expect(PROMPTS.length).toBeGreaterThanOrEqual(20);
    expect(PROMPTS).toContain(promptFor("2027-01-14"));
    expect(promptFor("2027-01-14", 1)).not.toBe(promptFor("2027-01-14", 0));
    expect(promptFor("2027-01-14")).toBe(promptFor("2027-01-14"));
  });
});

describe("journal: what is saved", () => {
  it("trims the text and keeps at most three gratitude items", () => {
    expect(cleanGratitude(["  Sunshine  ", "", "   ", "Tea", "Friends", "Extra"])).toEqual(["Sunshine", "Tea", "Friends"]);
    expect(cleanGratitude(["x".repeat(JOURNAL_LIMITS.gratitudeEach + 50)])[0]?.length).toBeLessThanOrEqual(JOURNAL_LIMITS.gratitudeEach);
  });

  it("caps the body at its limit", () => {
    expect(cleanBody("  hi  ")).toBe("hi");
    expect(cleanBody("x".repeat(JOURNAL_LIMITS.body + 50)).length).toBeLessThanOrEqual(JOURNAL_LIMITS.body);
  });

  it("treats an entry with only spaces as empty, and one with a photo as not empty", () => {
    expect(isEntryEmpty({ body: "", gratitude: [], photo_paths: [] })).toBe(true);
    expect(isEntryEmpty({ body: "", gratitude: [], photo_paths: ["a/b.jpg"] })).toBe(false);
    expect(isEntryEmpty({ body: "Hello", gratitude: [], photo_paths: [] })).toBe(false);
  });
});

describe("journal: search and previews", () => {
  const entry = { prompt: "What did you notice?", body: "Bought a Plant for the window", gratitude: ["Sunshine"] };

  it("matches words in the prompt, body or gratitude, ignoring case", () => {
    expect(entryMatches(entry, "plant")).toBe(true);
    expect(entryMatches(entry, "NOTICE")).toBe(true);
    expect(entryMatches(entry, "sunshine")).toBe(true);
    expect(entryMatches(entry, "bicycle")).toBe(false);
  });

  it("shows a short preview with the spaces tidied", () => {
    expect(entryPreview("a\n\n  b   c", 140)).toBe("a b c");
    expect(entryPreview("x".repeat(200), 20).length).toBeLessThanOrEqual(21);
  });

  it("sorts newest first without changing the original list", () => {
    const list = [{ entry_date: "2027-01-01" }, { entry_date: "2027-01-03" }, { entry_date: "2027-01-02" }];
    expect(sortEntriesNewestFirst(list).map((e) => e.entry_date)).toEqual(["2027-01-03", "2027-01-02", "2027-01-01"]);
    expect(list[0]?.entry_date).toBe("2027-01-01");
  });
});

function item(over: Partial<LearningItemRow>): LearningItemRow {
  return {
    id: over.id ?? "i",
    title: "Item",
    kind: "book",
    provider: "",
    status: "planned",
    progress_current: 0,
    progress_total: null,
    unit: "pages",
    target_date: null,
    started_on: null,
    finished_on: null,
    archived: false,
    deleted_at: null,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...over,
  };
}

describe("learning: progress", () => {
  it("works out the percentage, and has none without a total", () => {
    expect(progressPercent(120, 300)).toBe(40);
    expect(progressPercent(400, 300)).toBe(100);
    expect(progressPercent(5, null)).toBeNull();
  });

  it("reads progress in words", () => {
    expect(progressText({ progress_current: 120, progress_total: 300, unit: "pages" })).toBe("120 of 300 pages");
    expect(progressText({ progress_current: 45, progress_total: null, unit: "lessons" })).toBe("45 lessons so far");
  });

  it("refuses negative progress, progress past the total, and a zero total", () => {
    expect(validateProgress(-1, null)).not.toBeNull();
    expect(validateProgress(5, 3)).not.toBeNull();
    expect(validateProgress(0, 0)).not.toBeNull();
    expect(validateProgress(3, null)).toBeNull();
    expect(validateProgress(3, 10)).toBeNull();
  });

  it("uses a sensible default unit for each kind", () => {
    expect(DEFAULT_UNIT.book).toBe("pages");
    expect(DEFAULT_UNIT.course).toBe("lessons");
  });

  it("names the quick +1 button in words, singular, and the same words a screen reader hears", () => {
    expect(quickStep("pages")).toBe("+1 page");
    expect(quickStep("lessons")).toBe("+1 lesson");
    expect(quickStep("chapter")).toBe("+1 chapter");
  });
});

describe("learning: dates", () => {
  const today = "2027-01-14";

  it("sets the finish date when an item is done, and clears it when reopened", () => {
    expect(finishedOn("done", null, today)).toBe(today);
    expect(finishedOn("done", "2027-01-05", today)).toBe("2027-01-05");
    expect(finishedOn("in_progress", "2027-01-05", today)).toBeNull();
  });

  it("sets the start date when an item is first started, not when it is only planned", () => {
    expect(startedOn("planned", null, today)).toBeNull();
    expect(startedOn("in_progress", null, today)).toBe(today);
    expect(startedOn("done", "2026-12-01", today)).toBe("2026-12-01");
  });
});

describe("learning: groups and counts", () => {
  const items = [
    item({ id: "a", status: "in_progress", title: "A" }),
    item({ id: "b", status: "planned", title: "B" }),
    item({ id: "c", status: "done", title: "C" }),
    item({ id: "d", status: "in_progress", title: "D", archived: true }),
    item({ id: "e", status: "planned", title: "E", deleted_at: "2027-01-02T00:00:00Z" }),
  ];

  it("puts each live item in one group, and leaves out archived and deleted ones", () => {
    const groups = groupLearning(items);
    expect(groups.inProgress.map((i) => i.id)).toEqual(["a"]);
    expect(groups.planned.map((i) => i.id)).toEqual(["b"]);
    expect(groups.done.map((i) => i.id)).toEqual(["c"]);
  });

  it("counts the live items", () => {
    expect(learningCounts(items)).toEqual({ total: 3, inProgress: 1, done: 1 });
  });
});
