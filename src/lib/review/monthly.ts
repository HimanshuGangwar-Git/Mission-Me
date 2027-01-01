// Month and year reviews. Everything is worked out from rows the user saved. Nothing is estimated.
// Each function filters the rows it is given by date, so callers can pass a wider set of rows.

import { appToday, daysInMonth, diffDays, formatMonth, inRange, monthKeyOf, monthRange, yearOf } from "../time";
import { healthTrends, type TrendLine } from "../health/model";
import type {
  ContentPerformanceRow,
  DebriefRow,
  HealthLogRow,
  JournalEntryRow,
  LearningItemRow,
  MoneyEntryRow,
  PersonRow,
  TaskRow,
  WorkLogRow,
} from "../types";

/** A month needs this many scored days before it can be called the best month. */
export const MIN_SCORED_DAYS_FOR_BEST_MONTH = 5;

export type ReviewInput = {
  /** The profile's day-end time and timezone. Used to date completed tasks. */
  dayEnd: string;
  timezone: string;
  debriefs: Array<Pick<DebriefRow, "debrief_date" | "score">>;
  tasks: TaskRow[];
  habitLogs: Array<{ log_date: string; done: boolean }>;
  health: HealthLogRow[];
  money: MoneyEntryRow[];
  work: WorkLogRow[];
  performance: ContentPerformanceRow[];
  journal: Array<Pick<JournalEntryRow, "entry_date" | "body" | "gratitude">>;
  learning: LearningItemRow[];
  people: PersonRow[];
  restDays: string[];
};

export type ReviewTargets = { sleepMinutes: number; waterMl: number };

export type PeriodStatus = "past" | "current" | "future";

export type MonthReview = {
  monthKey: string;
  label: string;
  from: string;
  to: string;
  status: PeriodStatus;
  /** Days of the month that have happened so far. All of them for a past month, none for a future one. */
  daysSoFar: number;
  score: {
    scoredDays: number;
    average: number | null;
    best: { date: string; score: number } | null;
    lowest: { date: string; score: number } | null;
  };
  missions: { chosen: number; done: number };
  habits: { checkIns: number; daysWithCheckIns: number };
  restDays: number;
  health: TrendLine[];
  money: {
    spent: number;
    income: number;
    loggedDays: number;
    noSpendDays: number;
    topCategories: Array<{ category: string; paise: number }>;
  };
  work: { minutes: number; logs: number; topProjects: Array<{ project: string; minutes: number }> };
  /** Planned task time (estimates) against the work actually logged. Two different measures, shown side by side. */
  planning: { plannedMinutes: number; tasksWithoutEstimate: number; workMinutes: number };
  /** Estimated time of the tasks finished this month, by life area. */
  finishedByArea: Array<{ area: string; minutes: number; tasks: number }>;
  content: { posts: number; views: number };
  journal: { daysWritten: number; gratitudeItems: number };
  learningFinished: string[];
  birthdays: Array<{ name: string; day: number }>;
};

function statusOf(monthKey: string, today: string): PeriodStatus {
  const current = monthKeyOf(today);
  if (monthKey < current) return "past";
  if (monthKey === current) return "current";
  return "future";
}

function sumBy<T>(items: readonly T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}

export function buildMonthReview(input: ReviewInput, monthKey: string, today: string, targets: ReviewTargets): MonthReview {
  const { from, to } = monthRange(monthKey);
  const inside = (date: string | null | undefined) => inRange(date, from, to);
  const status = statusOf(monthKey, today);
  const monthDays = daysInMonth(from);
  const daysSoFar = status === "future" ? 0 : status === "past" ? monthDays : diffDays(from, today) + 1;

  // Score: only days with a saved, scored debrief.
  const scored = input.debriefs.filter((d): d is { debrief_date: string; score: number } => d.score !== null && inside(d.debrief_date));
  const ranked = [...scored].sort((a, b) => b.score - a.score || a.debrief_date.localeCompare(b.debrief_date));
  const top = ranked[0];
  const bottom = ranked[ranked.length - 1];

  // Missions: tasks chosen as a mission on a day of this month.
  const live = input.tasks.filter((t) => t.deleted_at === null);
  const missions = live.filter((t) => inside(t.mission_date));

  // Habits: completed check-ins. There is no denominator, so no percentage is shown.
  const checks = input.habitLogs.filter((l) => l.done && inside(l.log_date));

  // Health: the same plain-language lines as the Health screen.
  const healthRows = input.health.filter((r) => r.deleted_at === null && inside(r.log_date));

  // Money: expenses and income in whole paise. Transfers are never in this table.
  const money = input.money.filter((m) => m.deleted_at === null && inside(m.entry_date));
  const expenses = money.filter((m) => m.kind === "expense");
  const incomes = money.filter((m) => m.kind === "income");
  const categoryTotals = new Map<string, number>();
  for (const e of expenses) categoryTotals.set(e.category, (categoryTotals.get(e.category) ?? 0) + e.amount_paise);

  // Work: logged minutes. A log without minutes counts as a log but adds no time.
  const work = input.work.filter((w) => w.deleted_at === null && inside(w.log_date));
  const projectTotals = new Map<string, number>();
  for (const w of work) {
    const project = w.project.trim() || "No project";
    projectTotals.set(project, (projectTotals.get(project) ?? 0) + (w.minutes ?? 0));
  }

  // Planning: tasks planned for a day of this month.
  const planned = live.filter((t) => inside(t.planned_date));

  // Finished tasks, dated by the app's day (so work done at 1 am counts for the day before).
  const finished = live.filter((t) => t.status === "done" && t.completed_at !== null && inside(appToday(new Date(t.completed_at), input.dayEnd, input.timezone)));
  const areaTotals = new Map<string, { minutes: number; tasks: number }>();
  for (const t of finished) {
    const area = t.life_area?.trim() || "No area";
    const current = areaTotals.get(area) ?? { minutes: 0, tasks: 0 };
    areaTotals.set(area, { minutes: current.minutes + (t.estimated_minutes ?? 0), tasks: current.tasks + 1 });
  }

  const posts = input.performance.filter((p) => p.deleted_at === null && inside(p.posted_on));
  const journal = input.journal.filter((e) => inside(e.entry_date));
  const monthNumber = Number(monthKey.slice(5, 7));

  return {
    monthKey,
    label: formatMonth(monthKey),
    from,
    to,
    status,
    daysSoFar,
    score: {
      scoredDays: scored.length,
      average: scored.length > 0 ? Math.round(sumBy(scored, (d) => d.score) / scored.length) : null,
      best: top ? { date: top.debrief_date, score: top.score } : null,
      lowest: bottom ? { date: bottom.debrief_date, score: bottom.score } : null,
    },
    missions: { chosen: missions.length, done: missions.filter((t) => t.status === "done").length },
    habits: { checkIns: checks.length, daysWithCheckIns: new Set(checks.map((c) => c.log_date)).size },
    restDays: input.restDays.filter((d) => inside(d)).length,
    health: healthTrends({ rows: healthRows, period: formatMonth(monthKey), targets }),
    money: {
      spent: sumBy(expenses, (e) => e.amount_paise),
      income: sumBy(incomes, (i) => i.amount_paise),
      loggedDays: new Set(money.map((m) => m.entry_date)).size,
      noSpendDays: new Set(money.filter((m) => m.kind === "no_spend").map((m) => m.entry_date)).size,
      topCategories: [...categoryTotals.entries()]
        .map(([category, paise]) => ({ category, paise }))
        .sort((a, b) => b.paise - a.paise || a.category.localeCompare(b.category))
        .slice(0, 3),
    },
    work: {
      minutes: sumBy(work, (w) => w.minutes ?? 0),
      logs: work.length,
      topProjects: [...projectTotals.entries()]
        .map(([project, minutes]) => ({ project, minutes }))
        .sort((a, b) => b.minutes - a.minutes || a.project.localeCompare(b.project))
        .slice(0, 3),
    },
    planning: {
      plannedMinutes: sumBy(planned, (t) => t.estimated_minutes ?? 0),
      tasksWithoutEstimate: planned.filter((t) => t.estimated_minutes === null).length,
      workMinutes: sumBy(work, (w) => w.minutes ?? 0),
    },
    finishedByArea: [...areaTotals.entries()]
      .map(([area, v]) => ({ area, ...v }))
      .sort((a, b) => b.minutes - a.minutes || a.area.localeCompare(b.area)),
    content: { posts: posts.length, views: sumBy(posts, (p) => p.views) },
    journal: {
      daysWritten: journal.filter((e) => e.body.trim() !== "" || e.gratitude.length > 0).length,
      gratitudeItems: sumBy(journal, (e) => e.gratitude.length),
    },
    learningFinished: input.learning
      .filter((l) => l.deleted_at === null && !l.archived && inside(l.finished_on))
      .map((l) => l.title)
      .sort((a, b) => a.localeCompare(b)),
    birthdays: input.people
      .filter((p) => p.deleted_at === null && !p.archived && p.birth_month === monthNumber && p.birth_day !== null)
      .map((p) => ({ name: p.name, day: p.birth_day as number }))
      .sort((a, b) => a.day - b.day || a.name.localeCompare(b.name)),
  };
}

export type YearReview = {
  year: number;
  status: PeriodStatus;
  months: MonthReview[];
  totals: {
    scoredDays: number;
    averageScore: number | null;
    bestMonth: { monthKey: string; label: string; average: number; scoredDays: number } | null;
    missionsChosen: number;
    missionsDone: number;
    spent: number;
    income: number;
    workouts: number;
    workoutMinutes: number;
    journalDays: number;
    posts: number;
    learningFinished: number;
    restDays: number;
  };
};

export function buildYearReview(input: ReviewInput, year: number, today: string, targets: ReviewTargets): YearReview {
  const months = Array.from({ length: 12 }, (_, i) => buildMonthReview(input, `${year}-${String(i + 1).padStart(2, "0")}`, today, targets));
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const inside = (date: string | null | undefined) => inRange(date, from, to);

  const scored = input.debriefs.filter((d): d is { debrief_date: string; score: number } => d.score !== null && inside(d.debrief_date));
  const workouts = input.health.filter((r) => r.kind === "workout" && r.deleted_at === null && inside(r.log_date));

  const bestCandidates = months
    .filter((m) => m.score.scoredDays >= MIN_SCORED_DAYS_FOR_BEST_MONTH && m.score.average !== null)
    .sort((a, b) => (b.score.average ?? 0) - (a.score.average ?? 0) || a.monthKey.localeCompare(b.monthKey));
  const best = bestCandidates[0];

  const currentYear = yearOf(today);
  const statusYear: PeriodStatus = year < currentYear ? "past" : year === currentYear ? "current" : "future";

  return {
    year,
    status: statusYear,
    months,
    totals: {
      scoredDays: scored.length,
      averageScore: scored.length > 0 ? Math.round(sumBy(scored, (d) => d.score) / scored.length) : null,
      bestMonth: best && best.score.average !== null ? { monthKey: best.monthKey, label: best.label, average: best.score.average, scoredDays: best.score.scoredDays } : null,
      missionsChosen: sumBy(months, (m) => m.missions.chosen),
      missionsDone: sumBy(months, (m) => m.missions.done),
      spent: sumBy(months, (m) => m.money.spent),
      income: sumBy(months, (m) => m.money.income),
      workouts: workouts.length,
      workoutMinutes: sumBy(workouts, (w) => w.value ?? 0),
      journalDays: sumBy(months, (m) => m.journal.daysWritten),
      posts: sumBy(months, (m) => m.content.posts),
      learningFinished: sumBy(months, (m) => m.learningFinished.length),
      restDays: sumBy(months, (m) => m.restDays),
    },
  };
}
