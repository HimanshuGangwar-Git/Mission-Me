"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Screen } from "@/components/Screen";
import { Button, EmptyBlock, ErrorBlock, Loading, inputClass, useUndo } from "@/components/ui";
import { archiveHabit, createHabit, loadDayData } from "@/lib/db/data";
import { dailyStreak } from "@/lib/habits";
import { isModuleOn, todayFor } from "@/lib/today";
import type { DayData } from "@/lib/dayModel";
import type { HabitRow } from "@/lib/types";

export default function HabitsPage() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const [data, setData] = useState<DayData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [frequency, setFrequency] = useState<HabitRow["frequency"]>("daily");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadDayData(app.db, app.userId, app.profile)
      .then((d) => !cancelled && setData(d))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : "Could not load habits."));
    return () => {
      cancelled = true;
    };
  }, [app.db, app.userId, app.profile, app.dataVersion]);

  if (!isModuleOn(app.profile, "habits")) {
    return (
      <Screen title="Habits">
        <EmptyBlock title="Habits are switched off" text="Switch them on in Settings to use them." action={<Link href="/settings" className="font-semibold underline">Open Settings</Link>} />
      </Screen>
    );
  }
  if (error)
    return (
      <Screen title="Habits">
        <ErrorBlock title="Habits could not load" fix={`${error} Check your connection and try again.`} onRetry={() => app.bumpData()} />
      </Screen>
    );
  if (!data)
    return (
      <Screen title="Habits">
        <Loading label="Loading habits…" />
      </Screen>
    );

  async function add() {
    setFormError(null);
    if (!name.trim()) return setFormError("Name the habit first.");
    await createHabit(app.db, app.userId, name.trim(), frequency);
    setName("");
    app.bumpData();
    undo.feedback("Habit added");
  }

  async function archive(h: HabitRow) {
    await archiveHabit(app.db, h.id);
    app.bumpData();
    undo.feedback(`${h.name} archived`);
  }

  return (
    <Screen title="Habits" subtitle="One small thing, every day">
      <section aria-labelledby="new-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <h2 id="new-h" className="font-display text-xl font-semibold">Add a habit</h2>
        <label htmlFor="habit-name" className="sr-only">Habit name</label>
        <input id="habit-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="For example: 10 minutes of reading" />
        <label htmlFor="habit-freq" className="text-[15px] font-medium">How often?</label>
        <select id="habit-freq" className={inputClass} value={frequency} onChange={(e) => setFrequency(e.target.value as HabitRow["frequency"])}>
          <option value="daily">Every day</option>
          <option value="weekly">Once a week</option>
          <option value="times_per_week">Several times a week (counted as once a day until the target)</option>
        </select>
        {formError ? <p role="alert" className="text-sm text-danger">{formError}</p> : null}
        <Button variant="primary" onClick={add}>Add habit</Button>
      </section>

      <section aria-labelledby="list-h" className="flex flex-col gap-3">
        <h2 id="list-h" className="font-display text-xl font-semibold">Your habits</h2>
        {data.habits.length === 0 ? (
          <EmptyBlock title="No habits yet" text="Start with one small thing you can do most days." />
        ) : (
          <ul className="flex flex-col gap-2">
            {data.habits.map((h) => {
              const done = new Set(data.habitLogs.filter((l) => l.habit_id === h.id && l.done).map((l) => l.log_date));
              const streak = dailyStreak(done, today);
              return (
                <li key={h.id} className="flex items-center gap-3 rounded-xl bg-surface px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px]">{h.name}</p>
                    <p className="text-sm text-muted tabular">
                      {h.frequency === "daily" ? "Every day" : h.frequency === "weekly" ? "Once a week" : `${h.times_per_week ?? 1} times a week`}
                      {" · "}streak {streak} day{streak === 1 ? "" : "s"}
                    </p>
                  </div>
                  <Button variant="ghost" className="px-2 text-[14px]" onClick={() => archive(h)}>Archive</Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </Screen>
  );
}
