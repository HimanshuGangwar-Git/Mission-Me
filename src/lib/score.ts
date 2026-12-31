// Daily score (0 to 100). Pure function, no AI, no database access.
// Parts with no data (switched off, or nothing due) are left out and the
// remaining weights are rescaled to 100.

export type PartKey = "missions" | "tasks" | "habits" | "health" | "money" | "debrief";

export type ScoreInputs = {
  restDay: boolean;
  /** null when no missions were chosen for the day. */
  missions: { chosen: number; completed: number } | null;
  /** Tasks planned for today that are not missions. null when none planned. */
  otherTasks: { planned: number; completed: number } | null;
  /** null when no habits were due today. */
  habits: { due: number; completed: number } | null;
  /** Progress 0..1 for each of sleep, water and movement that has logged data. null when none. */
  healthProgress: number[] | null;
  money: {
    enabled: boolean;
    /** true when spending was logged today or "no spend" was confirmed. */
    spendLoggedOrNoSpend: boolean;
    /** null when safe to spend cannot be worked out (no income set). */
    withinSafeToSpend: boolean | null;
  } | null;
  debriefCompleted: boolean;
};

export type ScorePart = {
  key: PartKey;
  label: string;
  weight: number;
  included: boolean;
  /** 0..1. null when the part is not included. */
  fraction: number | null;
  /** Points this part contributed to the final score (0 when not included). */
  points: number;
  detail: string;
};

export type ScoreResult =
  | { status: "rest_day"; score: null; parts: ScorePart[] }
  | { status: "not_enough_data"; score: null; parts: ScorePart[] }
  | { status: "scored"; score: number; parts: ScorePart[] };

export const MIN_PARTS_FOR_SCORE = 3;

const WEIGHTS: Record<PartKey, number> = {
  missions: 30,
  tasks: 15,
  habits: 20,
  health: 15,
  money: 10,
  debrief: 10,
};

const LABELS: Record<PartKey, string> = {
  missions: "Top 3 missions",
  tasks: "Other tasks planned",
  habits: "Habits",
  health: "Health",
  money: "Money",
  debrief: "Debrief",
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function calculateDailyScore(input: ScoreInputs): ScoreResult {
  const raw: Record<PartKey, { included: boolean; fraction: number | null; detail: string }> = {
    missions: { included: false, fraction: null, detail: "No missions chosen" },
    tasks: { included: false, fraction: null, detail: "No other tasks planned" },
    habits: { included: false, fraction: null, detail: "No habits due" },
    health: { included: false, fraction: null, detail: "No health data logged" },
    money: { included: false, fraction: null, detail: "Money is switched off" },
    debrief: { included: false, fraction: null, detail: "Debrief not completed" },
  };

  if (input.missions && input.missions.chosen > 0) {
    const f = clamp01(input.missions.completed / input.missions.chosen);
    raw.missions = {
      included: true,
      fraction: f,
      detail: `${input.missions.completed} of ${input.missions.chosen} missions done`,
    };
  }

  if (input.otherTasks && input.otherTasks.planned > 0) {
    const f = clamp01(input.otherTasks.completed / input.otherTasks.planned);
    raw.tasks = {
      included: true,
      fraction: f,
      detail: `${input.otherTasks.completed} of ${input.otherTasks.planned} tasks done`,
    };
  }

  if (input.habits && input.habits.due > 0) {
    const f = clamp01(input.habits.completed / input.habits.due);
    raw.habits = {
      included: true,
      fraction: f,
      detail: `${input.habits.completed} of ${input.habits.due} habits done`,
    };
  }

  if (input.healthProgress && input.healthProgress.length > 0) {
    const values = input.healthProgress.map(clamp01);
    const f = values.reduce((a, b) => a + b, 0) / values.length;
    raw.health = {
      included: true,
      fraction: f,
      detail: `Average progress to your targets: ${Math.round(f * 100)}%`,
    };
  }

  if (input.money && input.money.enabled) {
    // Logging spending (or "no spend") is worth 5. Staying within safe to spend is worth 5,
    // but only when it can be worked out. The part is scored on the points available.
    const maxPoints = input.money.withinSafeToSpend === null ? 5 : 10;
    const earned =
      (input.money.spendLoggedOrNoSpend ? 5 : 0) + (input.money.withinSafeToSpend === true ? 5 : 0);
    raw.money = {
      included: true,
      fraction: earned / maxPoints,
      detail:
        `${input.money.spendLoggedOrNoSpend ? "Spending logged" : "Spending not logged"}` +
        (input.money.withinSafeToSpend === null
          ? ""
          : input.money.withinSafeToSpend
            ? ", within safe to spend"
            : ", over safe to spend"),
    };
  }

  if (input.debriefCompleted) {
    raw.debrief = { included: true, fraction: 1, detail: "Debrief completed" };
  }

  const parts: ScorePart[] = (Object.keys(WEIGHTS) as PartKey[]).map((key) => {
    const r = raw[key];
    return {
      key,
      label: LABELS[key],
      weight: WEIGHTS[key],
      included: r.included,
      fraction: r.fraction,
      points: 0,
      detail: r.detail,
    };
  });

  if (input.restDay) {
    return { status: "rest_day", score: null, parts };
  }

  const included = parts.filter((p) => p.included);
  if (included.length < MIN_PARTS_FOR_SCORE) {
    return { status: "not_enough_data", score: null, parts };
  }

  const totalWeight = included.reduce((sum, p) => sum + p.weight, 0);
  let exact = 0;
  for (const p of included) {
    const share = (p.weight / totalWeight) * 100;
    p.points = Math.round(share * (p.fraction ?? 0) * 10) / 10;
    exact += share * (p.fraction ?? 0);
  }

  return { status: "scored", score: Math.round(exact), parts };
}
