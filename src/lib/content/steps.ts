// Production steps and the Plan tasks they become. Pure.
// A step is due a number of days before the idea's publish date. While a step has a Plan task, the task
// holds the date and the done state. Changing the publish date moves every linked task.

import { addDays } from "../time";
import type { ContentStepRow, TaskRow } from "../types";

/** The life area given to every task a content step makes. */
export const CONTENT_LIFE_AREA = "content";

/** Every Plan task made by a step starts with this, so the tasks are easy to find. */
export const CONTENT_TASK_PREFIX = "Content: ";

/** The due date of a step: lead days before the publish date. Null when the idea has no publish date. */
export function dueDateFor(publishDate: string | null, leadDays: number): string | null {
  return publishDate ? addDays(publishDate, -leadDays) : null;
}

/** The title of the Plan task for a step. It names the idea, so the task is clear on its own in Plan. */
export function taskTitleFor(ideaName: string, stepTitle: string): string {
  return `${CONTENT_TASK_PREFIX}${ideaName} · ${stepTitle}`;
}

type PlanTaskState = Pick<TaskRow, "status" | "planned_date" | "deleted_at">;

export type StepView = { done: boolean; plannedDate: string | null; inPlan: boolean };

/**
 * What the board shows for one step. While the step has a live Plan task, the task gives the date and
 * the done state. Otherwise the step uses its own done flag and its computed due date.
 */
export function stepView(
  step: Pick<ContentStepRow, "done" | "lead_days" | "task_id">,
  publishDate: string | null,
  task: PlanTaskState | null,
): StepView {
  if (step.task_id !== null && task !== null && task.deleted_at === null) {
    return { done: task.status === "done", plannedDate: task.planned_date, inPlan: true };
  }
  return { done: step.done, plannedDate: dueDateFor(publishDate, step.lead_days), inPlan: false };
}

export type TaskPatch = { taskId: string; title?: string; planned_date?: string | null };

/**
 * The changes that keep live Plan tasks in step with their idea.
 * - Titles name the idea and the step, so they follow renames. Pass syncTitles when a name changed.
 * - Dates come from the publish date and the lead time. Pass syncDates only when one of those changed,
 *   so a task moved by hand in Plan keeps its date until then.
 */
export function taskPatchesFor(
  idea: { name: string; publish_date: string | null },
  steps: readonly Pick<ContentStepRow, "title" | "lead_days" | "task_id" | "deleted_at">[],
  tasks: ReadonlyMap<string, Pick<TaskRow, "title" | "planned_date" | "deleted_at">>,
  options: { syncTitles: boolean; syncDates: boolean },
): TaskPatch[] {
  const patches: TaskPatch[] = [];
  for (const step of steps) {
    if (step.deleted_at !== null || step.task_id === null) continue;
    const task = tasks.get(step.task_id);
    if (!task || task.deleted_at !== null) continue;
    const patch: TaskPatch = { taskId: step.task_id };
    if (options.syncTitles) {
      const title = taskTitleFor(idea.name, step.title);
      if (task.title !== title) patch.title = title;
    }
    if (options.syncDates) {
      const planned_date = dueDateFor(idea.publish_date, step.lead_days);
      if (task.planned_date !== planned_date) patch.planned_date = planned_date;
    }
    if (patch.title !== undefined || patch.planned_date !== undefined) patches.push(patch);
  }
  return patches;
}

/** The fields of the Plan task that a new step makes. */
export function newTaskFor(ideaName: string, stepTitle: string, publishDate: string | null, leadDays: number) {
  return {
    title: taskTitleFor(ideaName, stepTitle),
    notes: "Made from the content board.",
    life_area: CONTENT_LIFE_AREA,
    planned_date: dueDateFor(publishDate, leadDays),
  };
}
