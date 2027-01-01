// Derived lists for the Content screens: live rows only, in a stable order. Pure.

import type { ContentItemRow, ContentPerformanceRow, ContentStepRow, ContentVersionRow, TaskRow } from "../types";
import type { PerformancePost } from "./performance";
import { stepView, type StepView } from "./steps";

type Deletable = { deleted_at: string | null };

export function liveOnly<T extends Deletable>(rows: readonly T[]): T[] {
  return rows.filter((row) => row.deleted_at === null);
}

function byCreation(a: { created_at: string; id: string }, b: { created_at: string; id: string }): number {
  return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
}

/** The live steps of one idea, in the order they were written. */
export function stepsForIdea(steps: readonly ContentStepRow[], itemId: string): ContentStepRow[] {
  return liveOnly(steps)
    .filter((step) => step.item_id === itemId)
    .sort((a, b) => a.sort_order - b.sort_order || byCreation(a, b));
}

/** The live platform versions of one idea: dated ones first by date, then undated ones in the order they were added. */
export function versionsForIdea(versions: readonly ContentVersionRow[], itemId: string): ContentVersionRow[] {
  return liveOnly(versions)
    .filter((version) => version.item_id === itemId)
    .sort((a, b) => {
      if (a.publish_date !== b.publish_date) {
        if (a.publish_date === null) return 1;
        if (b.publish_date === null) return -1;
        return a.publish_date.localeCompare(b.publish_date);
      }
      return byCreation(a, b);
    });
}

/** What the screen shows for one step, taking its Plan task into account. */
export function viewOfStep(step: ContentStepRow, idea: Pick<ContentItemRow, "publish_date">, tasks: ReadonlyMap<string, TaskRow>): StepView {
  const task = step.task_id ? (tasks.get(step.task_id) ?? null) : null;
  return stepView(step, idea.publish_date, task);
}

/** How many of an idea's live steps are done. */
export function stepProgress(steps: readonly ContentStepRow[], idea: Pick<ContentItemRow, "publish_date">, tasks: ReadonlyMap<string, TaskRow>) {
  const done = steps.filter((step) => viewOfStep(step, idea, tasks).done).length;
  return { done, total: steps.length };
}

/**
 * The Plan tasks that were removed together with a deleted idea: the ones whose deleted_at matches the idea's.
 * Tasks removed earlier by hand in Plan have other timestamps, so they are not restored by mistake.
 */
export function tasksRemovedWith(
  item: Pick<ContentItemRow, "id" | "deleted_at">,
  steps: readonly ContentStepRow[],
  tasks: ReadonlyMap<string, TaskRow>,
): string[] {
  if (item.deleted_at === null) return [];
  const ids: string[] = [];
  for (const step of steps) {
    if (step.item_id !== item.id || !step.task_id) continue;
    const task = tasks.get(step.task_id);
    if (task && task.deleted_at === item.deleted_at) ids.push(task.id);
  }
  return [...new Set(ids)];
}

/** Live performance rows, newest post first. */
export function performanceRows(rows: readonly ContentPerformanceRow[]): ContentPerformanceRow[] {
  return liveOnly(rows).sort((a, b) => b.posted_on.localeCompare(a.posted_on) || byCreation(b, a));
}

export function toPerformancePost(row: ContentPerformanceRow): PerformancePost {
  return {
    topic: row.topic,
    format: row.format,
    views: row.views,
    likes: row.likes,
    comments: row.comments,
    saves: row.saves,
    followers_gained: row.followers_gained,
  };
}
