// Projects and goals: progress comes from the tasks linked to them. Pure logic.
// Goal chain: yearly goal → monthly milestone → weekly step → task.

export const GOAL_LEVELS = ["yearly", "monthly", "weekly"] as const;
export type GoalLevel = (typeof GOAL_LEVELS)[number];

/** The level that a goal can sit under. A yearly goal has no parent level, and a weekly step has no child goal. */
export function childLevel(parent: GoalLevel): GoalLevel | null {
  if (parent === "yearly") return "monthly";
  if (parent === "monthly") return "weekly";
  return null;
}

export type LinkedTask = { status: "open" | "done" };

export type Progress = { done: number; total: number; percent: number | null };

/** Done tasks out of all linked tasks. `percent` is null when nothing is linked yet, so no fake 0% is shown. */
export function progressOf(tasks: LinkedTask[]): Progress {
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === "done").length;
  return { done, total, percent: total > 0 ? Math.round((done / total) * 100) : null };
}
