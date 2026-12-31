// Weekly review: what went well, what slipped, and one change for next week.
// Built only from the seven days' real numbers. Rules-based, so it works without AI.

export type WeekDay = {
  date: string;
  score: number | null;
  restDay: boolean;
  missionsDone: number;
  missionsChosen: number;
  tasksDone: number;
  tasksPlanned: number;
  habitsDone: number;
  habitsDue: number;
  debriefDone: boolean;
};

export type WeeklyReview = {
  /** Days with a score that are not rest days. */
  scoredDays: number;
  averageScore: number | null;
  best: { date: string; score: number } | null;
  lowest: { date: string; score: number } | null;
  missionRate: number | null;
  taskRate: number | null;
  habitRate: number | null;
  debriefDays: number;
  wentWell: string[];
  slipped: string[];
  /** One change for next week. Null when there is not enough data to suggest one. */
  change: string | null;
};

function rate(done: number, planned: number): number | null {
  return planned > 0 ? done / planned : null;
}

const pct = (value: number) => `${Math.round(value * 100)}%`;

/** Summarises a week. `days` should be the seven days of the week, in any order. */
export function weeklyReview(days: WeekDay[]): WeeklyReview {
  const scored = days.filter((d): d is WeekDay & { score: number } => d.score !== null && !d.restDay);
  const averageScore = scored.length > 0 ? Math.round(scored.reduce((s, d) => s + d.score, 0) / scored.length) : null;

  const byScore = [...scored].sort((a, b) => b.score - a.score || a.date.localeCompare(b.date));
  const best = byScore[0] ? { date: byScore[0].date, score: byScore[0].score } : null;
  const last = byScore[byScore.length - 1];
  const lowest = last && byScore.length > 1 ? { date: last.date, score: last.score } : null;

  const missionsDone = days.reduce((s, d) => s + d.missionsDone, 0);
  const missionsChosen = days.reduce((s, d) => s + d.missionsChosen, 0);
  const tasksDone = days.reduce((s, d) => s + d.tasksDone, 0);
  const tasksPlanned = days.reduce((s, d) => s + d.tasksPlanned, 0);
  const habitsDone = days.reduce((s, d) => s + d.habitsDone, 0);
  const habitsDue = days.reduce((s, d) => s + d.habitsDue, 0);

  const missionRate = rate(missionsDone, missionsChosen);
  const taskRate = rate(tasksDone, tasksPlanned);
  const habitRate = rate(habitsDone, habitsDue);
  const debriefDays = days.filter((d) => d.debriefDone).length;

  const wentWell: string[] = [];
  const slipped: string[] = [];
  type Part = { name: string; value: number | null; done: number; total: number; noun: string };
  const parts: Part[] = [
    { name: "Missions", value: missionRate, done: missionsDone, total: missionsChosen, noun: "missions" },
    { name: "Tasks", value: taskRate, done: tasksDone, total: tasksPlanned, noun: "tasks" },
    { name: "Habits", value: habitRate, done: habitsDone, total: habitsDue, noun: "habits" },
  ];
  for (const part of parts) {
    if (part.value === null) continue;
    const line = `${part.name}: ${part.done} of ${part.total} ${part.noun} done (${pct(part.value)}).`;
    if (part.value >= 0.7) wentWell.push(line);
    else if (part.value < 0.5) slipped.push(line);
  }
  if (debriefDays >= 5) wentWell.push(`You did the debrief on ${debriefDays} of 7 days.`);
  else if (debriefDays <= 2 && scored.length > 0) slipped.push(`The debrief was done on only ${debriefDays} of 7 days.`);
  if (averageScore !== null && averageScore >= 70) wentWell.push(`Your average score was ${averageScore} out of 100.`);
  if (averageScore !== null && averageScore < 50) slipped.push(`Your average score was ${averageScore} out of 100.`);

  // The change targets the weakest measured part. With no data, no change is suggested.
  const measured = parts.filter((p): p is Part & { value: number } => p.value !== null);
  const weakest = [...measured].sort((a, b) => a.value - b.value)[0];
  let change: string | null = null;
  if (weakest) {
    if (weakest.name === "Missions") change = "Choose two missions on busy days, not three.";
    else if (weakest.name === "Tasks") change = "Plan fewer tasks per day, and only the ones with a time.";
    else change = "Pick the one habit you miss most and make it smaller next week.";
  } else if (debriefDays <= 2 && scored.length > 0) {
    change = "Do the debrief at the same time on at least five days next week.";
  }

  return {
    scoredDays: scored.length,
    averageScore,
    best,
    lowest,
    missionRate,
    taskRate,
    habitRate,
    debriefDays,
    wentWell,
    slipped,
    change,
  };
}
