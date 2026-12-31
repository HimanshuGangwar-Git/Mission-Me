// Overload check for a day's plan. Pure logic.
// "Free hours" means the awake time between wake-up and sleep. Tasks without an estimate are
// counted as zero, and the count of them is shown, so no time is invented.

export type PlanTask = {
  id: string;
  estimatedMinutes: number | null;
  isMission: boolean;
};

export type PlanLoad = {
  capacityMinutes: number;
  plannedMinutes: number;
  unestimated: number;
  overMinutes: number;
  /** Task ids to move so the plan fits. Empty when the plan fits. */
  suggestMove: string[];
};

const DAY = 1440;

/** Minutes between wake-up and sleep. Crosses midnight when sleep is earlier than wake-up. */
export function awakeMinutes(wake: number, sleep: number): number {
  const diff = (((sleep - wake) % DAY) + DAY) % DAY;
  return diff === 0 ? DAY : diff;
}

/**
 * Compares the planned time with the awake time. When the plan is too long, suggests tasks to move:
 * ordinary tasks first, biggest first, so the fewest moves bring the plan back within the day.
 */
export function planLoad(wake: number, sleep: number, tasks: PlanTask[]): PlanLoad {
  const capacityMinutes = awakeMinutes(wake, sleep);
  const plannedMinutes = tasks.reduce((sum, t) => sum + (t.estimatedMinutes ?? 0), 0);
  const unestimated = tasks.filter((t) => t.estimatedMinutes === null).length;
  const overMinutes = Math.max(0, plannedMinutes - capacityMinutes);

  const suggestMove: string[] = [];
  if (overMinutes > 0) {
    const candidates = tasks
      .filter((t) => t.estimatedMinutes !== null && t.estimatedMinutes > 0)
      .sort((a, b) => Number(a.isMission) - Number(b.isMission) || (b.estimatedMinutes ?? 0) - (a.estimatedMinutes ?? 0));
    let remainingOver = overMinutes;
    for (const task of candidates) {
      if (remainingOver <= 0) break;
      suggestMove.push(task.id);
      remainingOver -= task.estimatedMinutes ?? 0;
    }
  }

  return { capacityMinutes, plannedMinutes, unestimated, overMinutes, suggestMove };
}
