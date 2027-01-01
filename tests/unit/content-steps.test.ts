import { describe, expect, it } from "vitest";
import { dueDateFor, newTaskFor, stepView, taskPatchesFor, taskTitleFor } from "@/lib/content/steps";
import type { ContentStepRow, TaskRow } from "@/lib/types";

type StepLike = Pick<ContentStepRow, "lead_days" | "task_id" | "deleted_at" | "done" | "title">;

const step = (extra: Partial<StepLike> = {}): StepLike => ({
  title: "Script",
  lead_days: 3,
  task_id: null,
  deleted_at: null,
  done: false,
  ...extra,
});
const task = (planned_date: string | null, extra: Partial<Pick<TaskRow, "status" | "deleted_at" | "title">> = {}) => ({
  title: "Content: Morning routine · Script",
  planned_date,
  status: "open" as const,
  deleted_at: null,
  ...extra,
});

describe("due dates", () => {
  it("counts back from the publish date", () => {
    expect(dueDateFor("2027-01-10", 3)).toBe("2027-01-07");
  });

  it("crosses a month and a year boundary", () => {
    expect(dueDateFor("2027-01-02", 3)).toBe("2026-12-30");
    expect(dueDateFor("2027-03-01", 1)).toBe("2027-02-28");
  });

  it("a lead time of zero is the publish date itself", () => {
    expect(dueDateFor("2027-01-10", 0)).toBe("2027-01-10");
  });

  it("an idea with no publish date has no due date, so its tasks go to the Plan inbox", () => {
    expect(dueDateFor(null, 5)).toBeNull();
  });

  it("names the Plan task after the idea and the step", () => {
    expect(taskTitleFor("Morning routine", "Script")).toBe("Content: Morning routine · Script");
  });

  it("gives a new task the computed date, the content life area, and a note", () => {
    expect(newTaskFor("Morning routine", "Script", "2027-01-10", 3)).toEqual({
      title: "Content: Morning routine · Script",
      notes: "Made from the content board.",
      life_area: "content",
      planned_date: "2027-01-07",
    });
  });
});

describe("what the board shows for a step", () => {
  it("while the task exists, the task gives the date and the done state", () => {
    const view = stepView(step({ task_id: "t1" }), "2027-01-10", task("2027-01-09"));
    expect(view).toEqual({ done: false, plannedDate: "2027-01-09", inPlan: true });
  });

  it("a task completed in Plan shows the step as done", () => {
    const view = stepView(step({ task_id: "t1" }), "2027-01-10", task("2027-01-07", { status: "done" }));
    expect(view.done).toBe(true);
  });

  it("a task deleted in Plan means the step is no longer in Plan, and keeps its own done flag", () => {
    const view = stepView(step({ task_id: "t1", done: true }), "2027-01-10", task("2027-01-07", { deleted_at: "2027-01-02T00:00:00Z" }));
    expect(view).toEqual({ done: true, plannedDate: "2027-01-07", inPlan: false });
  });

  it("a step with no task uses its own done flag and its computed date", () => {
    expect(stepView(step({ lead_days: 2 }), "2027-01-10", null)).toEqual({ done: false, plannedDate: "2027-01-08", inPlan: false });
  });

  it("a step with no publish date and no task has no date", () => {
    expect(stepView(step(), null, null).plannedDate).toBeNull();
  });
});

describe("keeping Plan tasks in step with their idea", () => {
  const idea = { name: "Morning routine", publish_date: "2027-01-12" };
  const both = { syncTitles: true, syncDates: true };

  it("moves only the tasks whose date is now wrong", () => {
    const steps = [
      step({ lead_days: 3, task_id: "t1" }),
      step({ lead_days: 1, task_id: "t2" }),
      step({ lead_days: 0, task_id: null }),
      step({ lead_days: 2, task_id: "t4" }),
      step({ lead_days: 2, task_id: "t5", deleted_at: "2027-01-02T00:00:00Z" }),
    ];
    const tasks = new Map([
      ["t1", task("2027-01-05")],
      ["t2", task("2027-01-11")],
      ["t4", task("2027-01-06", { deleted_at: "2027-01-02T00:00:00Z" })],
      ["t5", task("2027-01-06")],
    ]);
    // The publish date is now 2027-01-12. Only t1 is out of date (it should be 2027-01-09).
    expect(taskPatchesFor(idea, steps, tasks, { syncTitles: false, syncDates: true })).toEqual([
      { taskId: "t1", planned_date: "2027-01-09" },
    ]);
  });

  it("moves every linked task when the publish date changes by a month", () => {
    const steps = [step({ lead_days: 3, task_id: "t1" }), step({ lead_days: 0, task_id: "t2" })];
    const tasks = new Map([
      ["t1", task("2027-01-07")],
      ["t2", task("2027-01-10")],
    ]);
    expect(taskPatchesFor({ name: "Morning routine", publish_date: "2027-02-10" }, steps, tasks, { syncTitles: false, syncDates: true })).toEqual([
      { taskId: "t1", planned_date: "2027-02-07" },
      { taskId: "t2", planned_date: "2027-02-10" },
    ]);
  });

  it("removing the publish date sends the linked tasks back to the Plan inbox (no date)", () => {
    const steps = [step({ lead_days: 3, task_id: "t1" })];
    const tasks = new Map([["t1", task("2027-01-07")]]);
    expect(taskPatchesFor({ name: "Morning routine", publish_date: null }, steps, tasks, { syncTitles: false, syncDates: true })).toEqual([
      { taskId: "t1", planned_date: null },
    ]);
  });

  it("renaming the idea renames its tasks, and leaves their dates alone", () => {
    const steps = [step({ lead_days: 3, task_id: "t1" })];
    const tasks = new Map([["t1", task("2027-01-03")]]);
    // The date is wrong for this publish date, but the date is not synced on a rename: a task moved by hand keeps its date.
    expect(taskPatchesFor({ name: "Evening routine", publish_date: "2027-01-12" }, steps, tasks, { syncTitles: true, syncDates: false })).toEqual([
      { taskId: "t1", title: "Content: Evening routine · Script" },
    ]);
  });

  it("a task moved by hand keeps its date when only the title is synced", () => {
    const steps = [step({ lead_days: 3, task_id: "t1" })];
    const tasks = new Map([["t1", task("2027-02-20", { title: "Content: Morning routine · Script" })]]);
    expect(taskPatchesFor(idea, steps, tasks, { syncTitles: true, syncDates: false })).toEqual([]);
  });

  it("changes nothing when every title and date is already right", () => {
    const steps = [step({ lead_days: 3, task_id: "t1" })];
    const tasks = new Map([["t1", task("2027-01-09", { title: "Content: Morning routine · Script" })]]);
    expect(taskPatchesFor(idea, steps, tasks, both)).toEqual([]);
  });

  it("changes nothing when there are no steps", () => {
    expect(taskPatchesFor(idea, [], new Map(), both)).toEqual([]);
  });
});
