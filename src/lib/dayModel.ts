// Turns the raw rows for one day into the inputs for the score, safe to spend and feedback.
// Pure: no database or browser access, so it can be tested.

import { calculateDailyScore, type ScoreInputs, type ScoreResult } from "./score";
import { calculateSafeToSpend, type SafeToSpendResult } from "./safeToSpend";
import { commitmentsForMonth, flexibleSpent } from "./finance/commitments";
import { monthStartOf } from "./finance/dates";
import { dueToday } from "./habits";
import { buildFeedback, type DayFacts, type HistoryPoint } from "./feedback";
import type {
  DayStateRow,
  DebriefRow,
  HabitLogRow,
  HabitRow,
  HealthLogRow,
  MoneyEntryRow,
  ObligationRow,
  ProfileRow,
  TaskRow,
  WorkLogRow,
  FeedbackBlock,
} from "./types";

export type DayData = {
  today: string;
  profile: ProfileRow;
  /** Open or done tasks: planned today, missions today, or open and planned before today. */
  tasks: TaskRow[];
  habits: HabitRow[];
  /** Habit logs for the recent history (at least 120 days), so streaks can be worked out. */
  habitLogs: HabitLogRow[];
  workLogs: WorkLogRow[];
  /** All money entries from the 1st of this month to today. */
  moneyMonth: MoneyEntryRow[];
  /** Every bill, EMI and subscription, archived ones included (a bill paid this month still counts). */
  obligations: ObligationRow[];
  /** Health entries for today. */
  healthToday: HealthLogRow[];
  dayState: DayStateRow | null;
  debrief: DebriefRow | null;
};

export type DayComputed = {
  score: ScoreResult;
  facts: DayFacts;
  safe: SafeToSpendResult;
  dueHabits: HabitRow[];
  missions: TaskRow[];
  otherTasks: TaskRow[];
  waterMl: number;
  sleepMinutes: number | null;
  workoutMinutes: number | null;
};

const active = <T extends { deleted_at: string | null }>(rows: T[]) => rows.filter((r) => r.deleted_at === null);

export function computeDay(data: DayData, options: { debriefCompleted?: boolean } = {}): DayComputed {
  const { today, profile } = data;
  const debriefCompleted = options.debriefCompleted ?? data.debrief !== null;
  const modules = new Set(profile.disabled_modules);
  const moneyOn = !modules.has("money");

  const tasks = data.tasks.filter((t) => t.deleted_at === null);
  const missions = tasks.filter((t) => t.mission_date === today);
  const otherTasks = tasks.filter((t) => t.planned_date === today && t.mission_date !== today);

  const activeHabits = data.habits.filter((h) => !h.archived);
  const dueHabits = dueToday(activeHabits, data.habitLogs, today);
  const doneToday = new Set(data.habitLogs.filter((l) => l.done && l.log_date === today).map((l) => l.habit_id));
  const habitsDoneToday = dueHabits.filter((h) => doneToday.has(h.id)).length;

  const health = active(data.healthToday);
  const sleepRow = health.find((h) => h.kind === "sleep");
  const sleepMinutes = sleepRow?.value ?? null;
  const waterMl = health.filter((h) => h.kind === "water").reduce((sum, h) => sum + (h.value ?? 0), 0);
  const workoutRows = health.filter((h) => h.kind === "workout");
  const workoutMinutes = workoutRows.reduce((sum, h) => sum + (h.value ?? 0), 0) || null;
  const waterLogged = health.some((h) => h.kind === "water");

  const healthProgress: number[] = [];
  if (sleepMinutes !== null) healthProgress.push(Math.min(1, sleepMinutes / profile.sleep_target_minutes));
  if (waterLogged) healthProgress.push(Math.min(1, waterMl / profile.water_target_ml));
  if (workoutMinutes !== null) healthProgress.push(Math.min(1, workoutMinutes / Math.max(1, profile.movement_target_minutes)));

  const moneyActive = active(data.moneyMonth);
  const monthKey = monthStartOf(today);
  // Bills count once, as fixed spending. Only spending that is not a bill payment is flexible.
  const commitments = commitmentsForMonth({ obligations: data.obligations, entries: moneyActive, monthKey, today });
  const flexible = flexibleSpent(moneyActive, monthKey, today);
  const spendRecordedToday = moneyActive.some((m) => m.entry_date === today && (m.kind === "expense" || m.kind === "no_spend"));

  const safe = calculateSafeToSpend({
    incomePaise: profile.monthly_income_paise,
    savingsTargetPaise: profile.savings_target_paise,
    fixedBillsPaise: commitments.fixedPaise,
    flexibleSpentBeforeTodayPaise: flexible.beforeTodayPaise,
    flexibleSpentTodayPaise: flexible.todayPaise,
    today,
  });

  const missionsDone = missions.filter((t) => t.status === "done").length;
  const otherDone = otherTasks.filter((t) => t.status === "done").length;

  const inputs: ScoreInputs = {
    restDay: data.dayState?.rest_day ?? false,
    missions: missions.length > 0 ? { chosen: missions.length, completed: missionsDone } : null,
    otherTasks: otherTasks.length > 0 ? { planned: otherTasks.length, completed: otherDone } : null,
    habits: dueHabits.length > 0 ? { due: dueHabits.length, completed: habitsDoneToday } : null,
    healthProgress: healthProgress.length > 0 ? healthProgress : null,
    money: moneyOn
      ? {
          enabled: true,
          spendLoggedOrNoSpend: spendRecordedToday,
          withinSafeToSpend: safe.status === "not_set" ? null : safe.safePaise >= 0,
        }
      : null,
    debriefCompleted,
  };

  const score = calculateDailyScore(inputs);

  const facts: DayFacts = {
    missionsChosen: missions.length,
    missionsDone,
    missionTitlesDone: missions.filter((t) => t.status === "done").map((t) => t.title),
    missionTitlesOpen: missions.filter((t) => t.status === "open").map((t) => t.title),
    otherTasksDone: otherDone,
    habitsDone: habitsDoneToday,
    habitsDue: dueHabits.length,
    waterMl: waterLogged ? waterMl : null,
    waterTargetMl: profile.water_target_ml,
    sleepMinutes,
    spendLogged: spendRecordedToday,
    expenseCount: moneyActive.filter((m) => m.entry_date === today && m.kind === "expense").length,
    workMinutes: active(data.workLogs as Array<WorkLogRow & { deleted_at: string | null }>).reduce((s, w) => s + (w.minutes ?? 0), 0),
    debriefCompleted,
    score: score.score,
  };

  return { score, facts, safe, dueHabits, missions, otherTasks, waterMl, sleepMinutes, workoutMinutes };
}

/** Feedback for a finished day, using the history for patterns. */
export function feedbackFor(day: DayComputed, history: HistoryPoint[]): FeedbackBlock {
  return buildFeedback(day.facts, history);
}
