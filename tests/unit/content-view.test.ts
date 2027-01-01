import { describe, expect, it } from "vitest";
import { dropIndexFor } from "@/lib/content/board";
import { parseCount, engagementRate } from "@/lib/content/performance";
import { parseStepInput, STEP_TITLE_MAX, TEMPLATE_MAX_LEAD_DAYS } from "@/lib/content/templates";
import { liveOnly, performanceRows, stepProgress, stepsForIdea, tasksRemovedWith, versionsForIdea, viewOfStep } from "@/lib/content/view";
import type { ContentItemRow, ContentPerformanceRow, ContentStepRow, ContentVersionRow, TaskRow } from "@/lib/types";

const T0 = "2027-01-01T00:00:00.000Z";

function step(over: Partial<ContentStepRow> = {}): ContentStepRow {
  return {
    id: "s1",
    item_id: "i1",
    title: "Write the script",
    lead_days: 0,
    sort_order: 0,
    task_id: null,
    done: false,
    deleted_at: null,
    created_at: T0,
    updated_at: T0,
    ...over,
  };
}

function version(over: Partial<ContentVersionRow> = {}): ContentVersionRow {
  return {
    id: "v1",
    item_id: "i1",
    format: "short",
    publish_date: null,
    status: "planned",
    posted_on: null,
    deleted_at: null,
    created_at: T0,
    updated_at: T0,
    ...over,
  };
}

function task(over: Partial<TaskRow> = {}): TaskRow {
  return {
    id: "t1",
    title: "Content: Idea · Write the script",
    notes: "",
    life_area: "content",
    priority: 2,
    planned_date: "2027-01-10",
    planned_time: null,
    estimated_minutes: null,
    mission_date: null,
    move_count: 0,
    repeat_kind: "none",
    repeat_days: [],
    repeat_interval: null,
    repeat_day: null,
    status: "open",
    completed_at: null,
    deleted_at: null,
    created_at: T0,
    updated_at: T0,
    ...over,
  } as TaskRow;
}

function idea(over: Partial<ContentItemRow> = {}): ContentItemRow {
  return {
    id: "i1",
    name: "Idea",
    stage: "idea",
    sort_order: 0,
    format: "reel",
    topic: "",
    publish_date: "2027-01-20",
    hook: "",
    script: "",
    shot_list: "",
    caption: "",
    hashtags: "",
    publish_title: "",
    description: "",
    reference_links: "",
    cover_path: null,
    template_id: null,
    deleted_at: null,
    created_at: T0,
    updated_at: T0,
    ...over,
  };
}

describe("liveOnly", () => {
  it("drops rows with a deleted_at", () => {
    expect(liveOnly([{ id: "a", deleted_at: null }, { id: "b", deleted_at: T0 }]).map((r) => r.id)).toEqual(["a"]);
  });
});

describe("stepsForIdea", () => {
  it("returns only live steps of the idea, in sort order, then creation order", () => {
    const rows = [
      step({ id: "late", sort_order: 1, created_at: "2027-01-01T00:00:01Z" }),
      step({ id: "early", sort_order: 1, created_at: "2027-01-01T00:00:00Z" }),
      step({ id: "first", sort_order: 0 }),
      step({ id: "gone", sort_order: 0, deleted_at: T0 }),
      step({ id: "other", item_id: "i2", sort_order: 0 }),
    ];
    expect(stepsForIdea(rows, "i1").map((s) => s.id)).toEqual(["first", "early", "late"]);
  });
});

describe("versionsForIdea", () => {
  it("puts dated versions first by date, then undated ones, and skips deleted rows", () => {
    const rows = [
      version({ id: "undated", publish_date: null }),
      version({ id: "later", publish_date: "2027-02-01" }),
      version({ id: "sooner", publish_date: "2027-01-15" }),
      version({ id: "removed", publish_date: "2027-01-02", deleted_at: T0 }),
      version({ id: "elsewhere", item_id: "i2", publish_date: "2027-01-03" }),
    ];
    expect(versionsForIdea(rows, "i1").map((v) => v.id)).toEqual(["sooner", "later", "undated"]);
  });
});

describe("viewOfStep and stepProgress", () => {
  it("takes the date and done state from the linked Plan task while it is live", () => {
    const linked = step({ task_id: "t1", done: false, lead_days: 3 });
    const tasks = new Map([["t1", task({ status: "done", planned_date: "2027-01-12" })]]);
    expect(viewOfStep(linked, idea(), tasks)).toEqual({ done: true, plannedDate: "2027-01-12", inPlan: true });
  });

  it("falls back to the step's own flag and computed date when the task is gone", () => {
    const linked = step({ task_id: "t1", done: true, lead_days: 3 });
    const removed = new Map([["t1", task({ deleted_at: T0 })]]);
    expect(viewOfStep(linked, idea({ publish_date: "2027-01-20" }), removed)).toEqual({
      done: true,
      plannedDate: "2027-01-17",
      inPlan: false,
    });
  });

  it("counts done steps for the board card", () => {
    const steps = [step({ id: "a", task_id: "t1" }), step({ id: "b", done: true }), step({ id: "c" })];
    const tasks = new Map([["t1", task({ status: "done" })]]);
    expect(stepProgress(steps, idea(), tasks)).toEqual({ done: 2, total: 3 });
  });

  it("gives no date for a step when the idea has no publish date", () => {
    expect(viewOfStep(step({ lead_days: 2 }), idea({ publish_date: null }), new Map())).toEqual({
      done: false,
      plannedDate: null,
      inPlan: false,
    });
  });
});

describe("tasksRemovedWith", () => {
  it("returns only the tasks removed with the idea, by matching timestamp", () => {
    const stamp = "2027-01-05T10:00:00.000Z";
    const item = idea({ deleted_at: stamp });
    const steps = [step({ id: "a", task_id: "t1" }), step({ id: "b", task_id: "t2" }), step({ id: "c", task_id: "t3" })];
    const tasks = new Map([
      ["t1", task({ id: "t1", deleted_at: stamp })],
      ["t2", task({ id: "t2", deleted_at: "2027-01-02T00:00:00.000Z" })],
      ["t3", task({ id: "t3", deleted_at: null })],
    ]);
    expect(tasksRemovedWith(item, steps, tasks)).toEqual(["t1"]);
  });

  it("returns nothing for an idea that is not deleted", () => {
    const steps = [step({ task_id: "t1" })];
    expect(tasksRemovedWith(idea(), steps, new Map([["t1", task({ deleted_at: T0 })]]))).toEqual([]);
  });
});

describe("performanceRows", () => {
  it("lists live posts newest first", () => {
    const row = (id: string, posted: string, extra: Partial<ContentPerformanceRow> = {}): ContentPerformanceRow => ({
      id,
      item_id: null,
      version_id: null,
      format: "reel",
      topic: "t",
      posted_on: posted,
      views: 0,
      likes: 0,
      comments: 0,
      saves: 0,
      followers_gained: 0,
      note: "",
      deleted_at: null,
      created_at: T0,
      updated_at: T0,
      ...extra,
    });
    const rows = [row("old", "2027-01-01"), row("new", "2027-01-09"), row("gone", "2027-01-10", { deleted_at: T0 })];
    expect(performanceRows(rows).map((r) => r.id)).toEqual(["new", "old"]);
  });
});

describe("dropIndexFor", () => {
  it("counts the cards whose middle is above the pointer", () => {
    expect(dropIndexFor([], 500)).toBe(0);
    expect(dropIndexFor([100, 200, 300], 50)).toBe(0);
    expect(dropIndexFor([100, 200, 300], 150)).toBe(1);
    expect(dropIndexFor([100, 200, 300], 250)).toBe(2);
    expect(dropIndexFor([100, 200, 300], 999)).toBe(3);
  });
});

describe("parseCount", () => {
  it("reads whole numbers with or without Indian commas", () => {
    expect(parseCount("1,250")).toBe(1250);
    expect(parseCount(" 0 ")).toBe(0);
  });

  it("refuses blanks, decimals, words and negatives unless allowed", () => {
    expect(parseCount("")).toBeNull();
    expect(parseCount("1.5")).toBeNull();
    expect(parseCount("lots")).toBeNull();
    expect(parseCount("-3")).toBeNull();
    expect(parseCount("-3", { allowNegative: true })).toBe(-3);
  });
});

describe("engagementRate with little data", () => {
  it("has no rate without views, so nothing shows NaN or Infinity", () => {
    expect(engagementRate(0, 0)).toBeNull();
    expect(engagementRate(0, 5)).toBeNull();
    expect(engagementRate(200, 7)).toBe(3.5);
  });
});

describe("parseStepInput", () => {
  it("accepts a title and a lead time, and treats a blank lead time as the publish day", () => {
    expect(parseStepInput("  Shoot the B-roll  ", "")).toEqual({ ok: true, title: "Shoot the B-roll", lead_days: 0 });
    expect(parseStepInput("Edit", "2")).toEqual({ ok: true, title: "Edit", lead_days: 2 });
  });

  it("explains each problem in plain words", () => {
    expect(parseStepInput("   ", "1")).toEqual({ ok: false, message: "Every step needs a title." });
    expect(parseStepInput("Edit", "two")).toEqual({ ok: false, message: "Days before publishing must be a whole number." });
    expect(parseStepInput("Edit", String(TEMPLATE_MAX_LEAD_DAYS + 1))).toMatchObject({ ok: false });
    expect(parseStepInput("x".repeat(STEP_TITLE_MAX + 1), "0")).toMatchObject({ ok: false });
  });
});
