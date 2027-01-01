// Learning rules: progress, status, and how items are grouped. No database or screen code here.

import type { LearningItemRow, LearningKind, LearningStatus } from "./types";

export const LEARNING_LIMITS = { title: 160, provider: 120, unit: 20, progressMax: 1_000_000, note: 4000 } as const;

export const KIND_LABEL: Record<LearningKind, string> = { book: "Book", course: "Course", skill: "Skill", other: "Other" };
export const STATUS_LABEL: Record<LearningStatus, string> = { planned: "Planned", in_progress: "In progress", done: "Done" };

/** The unit a new item starts with. The user can change it. */
export const DEFAULT_UNIT: Record<LearningKind, string> = { book: "pages", course: "lessons", skill: "sessions", other: "units" };

/** The quick button's words, for example "+1 page" for a book. Screen readers hear the same words the button shows. */
export function quickStep(unit: string): string {
  return `+1 ${unit.replace(/s$/, "")}`;
}

/** Whole percent, rounded down, so 99.6% shows as 99 until it is really complete. Null without a total. */
export function progressPercent(current: number, total: number | null): number | null {
  if (total === null || total <= 0) return null;
  if (current >= total) return 100;
  return Math.max(0, Math.floor((current * 100) / total));
}

/** "120 of 300 pages", "45 lessons so far" when there is no total. */
export function progressText(item: Pick<LearningItemRow, "progress_current" | "progress_total" | "unit">): string {
  if (item.progress_total === null) return `${item.progress_current} ${item.unit} so far`;
  return `${item.progress_current} of ${item.progress_total} ${item.unit}`;
}

/** Returns the problem with a progress pair, or null when it is fine. */
export function validateProgress(current: number, total: number | null): string | null {
  if (!Number.isInteger(current) || current < 0) return "Progress is a whole number, 0 or more.";
  if (total !== null && (!Number.isInteger(total) || total < 1)) return "The total is a whole number, 1 or more. Leave it empty if there is no total.";
  if (total !== null && current > total) return "Progress cannot be more than the total.";
  return null;
}

/** When an item is marked done, its finish date is today unless one is already set. Reopening clears it. */
export function finishedOn(status: LearningStatus, existing: string | null, today: string): string | null {
  if (status !== "done") return null;
  return existing ?? today;
}

/** The start date is set the first time an item is started. */
export function startedOn(status: LearningStatus, existing: string | null, today: string): string | null {
  if (status === "planned") return existing;
  return existing ?? today;
}

export type LearningGroups = {
  inProgress: LearningItemRow[];
  planned: LearningItemRow[];
  done: LearningItemRow[];
};

/** In progress first (most recently touched), then planned (soonest target first), then done (newest first). */
export function groupLearning(items: readonly LearningItemRow[]): LearningGroups {
  const live = items.filter((i) => i.deleted_at === null && !i.archived);
  const byTouched = (a: LearningItemRow, b: LearningItemRow) => b.updated_at.localeCompare(a.updated_at);
  const byTarget = (a: LearningItemRow, b: LearningItemRow) => {
    if (a.target_date === b.target_date) return a.title.localeCompare(b.title);
    if (a.target_date === null) return 1;
    if (b.target_date === null) return -1;
    return a.target_date.localeCompare(b.target_date);
  };
  const byFinish = (a: LearningItemRow, b: LearningItemRow) => {
    const fa = a.finished_on ?? "";
    const fb = b.finished_on ?? "";
    return fb.localeCompare(fa) || a.title.localeCompare(b.title);
  };
  return {
    inProgress: live.filter((i) => i.status === "in_progress").sort(byTouched),
    planned: live.filter((i) => i.status === "planned").sort(byTarget),
    done: live.filter((i) => i.status === "done").sort(byFinish),
  };
}

/** Counts for the top of the screen. */
export function learningCounts(items: readonly LearningItemRow[]): { total: number; inProgress: number; done: number } {
  const groups = groupLearning(items);
  return { total: groups.inProgress.length + groups.planned.length + groups.done.length, inProgress: groups.inProgress.length, done: groups.done.length };
}
