"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, EmptyBlock, ErrorBlock, Loading, inputClass, useUndo } from "@/components/ui";
import { addHealthEntry, loadDayData, loadHealth, newId, setDailyHealth, softDeleteHealth } from "@/lib/db/data";
import { addDays, formatDate } from "@/lib/time";
import { isModuleOn, todayFor } from "@/lib/today";
import type { HealthLogRow } from "@/lib/types";

const MOOD = ["Very low", "Low", "Okay", "Good", "Great"];

export default function HealthPage() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const [today7, setToday7] = useState<HealthLogRow[] | null>(null);
  const [todayRows, setTodayRows] = useState<HealthLogRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sleepHours, setSleepHours] = useState("");
  const [workoutTitle, setWorkoutTitle] = useState("");
  const [workoutMinutes, setWorkoutMinutes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await loadDayData(app.db, app.userId, app.profile);
        const week = await loadHealth(app.db, app.userId, addDays(today, -6), today);
        if (cancelled) return;
        setTodayRows(data.healthToday);
        setToday7(week);
        const sleep = data.healthToday.find((r) => r.kind === "sleep");
        if (sleep?.value) setSleepHours(String(sleep.value / 60));
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load health.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [app.db, app.userId, app.profile, app.dataVersion, today]);

  const trend = useMemo(() => {
    const rows = today7 ?? [];
    const byDay = (kind: HealthLogRow["kind"]) => {
      const m = new Map<string, number>();
      for (const r of rows) {
        if (r.kind !== kind || r.value === null) continue;
        m.set(r.log_date, (m.get(r.log_date) ?? 0) + r.value);
      }
      return m;
    };
    const sleep = byDay("sleep");
    const water = byDay("water");
    const workouts = rows.filter((r) => r.kind === "workout");
    const avg = (m: Map<string, number>) => (m.size ? [...m.values()].reduce((a, b) => a + b, 0) / m.size : null);
    return {
      sleepDays: sleep.size,
      sleepAvgHours: avg(sleep) !== null ? (avg(sleep)! / 60) : null,
      waterDays: water.size,
      waterAvg: avg(water),
      workoutCount: workouts.length,
      workoutMinutes: workouts.reduce((s, w) => s + (w.value ?? 0), 0),
    };
  }, [today7]);

  if (!isModuleOn(app.profile, "health")) {
    return <EmptyBlock title="Health is switched off" text="Switch it on in Settings to use it." action={<Link href="/settings" className="font-semibold underline">Open Settings</Link>} />;
  }
  if (error) return <ErrorBlock title="Health could not load" fix={`${error} Check your connection and try again.`} onRetry={() => app.bumpData()} />;
  if (!todayRows || !today7) return <Loading label="Loading health…" />;

  const mood = todayRows.find((r) => r.kind === "mood")?.value ?? null;
  const energy = todayRows.find((r) => r.kind === "energy")?.value ?? null;
  const water = todayRows.filter((r) => r.kind === "water").reduce((s, r) => s + (r.value ?? 0), 0);
  const workouts = todayRows.filter((r) => r.kind === "workout");

  async function saveSleep() {
    setFormError(null);
    const hours = Number(sleepHours);
    if (!sleepHours || !Number.isFinite(hours) || hours < 0 || hours > 24) return setFormError("Sleep is in hours, between 0 and 24.");
    await setDailyHealth(app.db, app.userId, today, "sleep", Math.round(hours * 60));
    app.bumpData();
    undo.feedback(`Sleep saved: ${hours} h`);
  }

  async function setScale(kind: "mood" | "energy", value: number) {
    await setDailyHealth(app.db, app.userId, today, kind, value);
    app.bumpData();
  }

  async function addWater(ml: number) {
    const id = newId();
    await addHealthEntry(app.db, app.userId, { log_date: today, kind: "water", value: ml }, id);
    app.bumpData();
    undo.notify(`Water +${ml} ml`, async () => {
      await softDeleteHealth(app.db, id);
      app.bumpData();
    });
  }

  async function addWorkout() {
    setFormError(null);
    const minutes = workoutMinutes ? Number(workoutMinutes) : null;
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440)) return setFormError("Minutes must be a whole number.");
    const id = newId();
    await addHealthEntry(app.db, app.userId, { log_date: today, kind: "workout", value: minutes, title: workoutTitle.trim() || "Workout" }, id);
    setWorkoutTitle("");
    setWorkoutMinutes("");
    app.bumpData();
    undo.notify("Workout saved", async () => {
      await softDeleteHealth(app.db, id);
      app.bumpData();
    });
  }

  const sleepNow = todayRows.find((r) => r.kind === "sleep")?.value ?? null;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-3xl font-semibold">Health</h1>
      <p className="text-[15px] text-muted">Manual entry for now. This is not medical advice. For any health worry, please talk to a doctor.</p>

      <section aria-labelledby="sleep-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <h2 id="sleep-h" className="font-display text-xl font-semibold">Sleep last night</h2>
        <div className="flex gap-2">
          <label htmlFor="sleep-h-input" className="sr-only">Hours of sleep</label>
          <input id="sleep-h-input" inputMode="decimal" className={`${inputClass} tabular max-w-[160px]`} value={sleepHours} onChange={(e) => setSleepHours(e.target.value)} placeholder="7.5" />
          <Button variant="primary" onClick={saveSleep}>Save</Button>
        </div>
        {sleepNow !== null ? <p className="text-sm text-muted">Saved: {(sleepNow / 60).toFixed(1)} h. Your target is {(app.profile.sleep_target_minutes / 60).toFixed(1)} h.</p> : null}
        {formError && formError.includes("hours") ? <p role="alert" className="text-sm text-danger">{formError}</p> : null}
      </section>

      <section aria-labelledby="water-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <h2 id="water-h" className="font-display text-xl font-semibold">Water</h2>
        <p className="font-display tabular text-2xl font-semibold">{water} / {app.profile.water_target_ml} ml</p>
        <div className="flex flex-wrap gap-2">
          {[250, 500].map((ml) => (
            <Button key={ml} onClick={() => addWater(ml)}>+{ml} ml</Button>
          ))}
        </div>
      </section>

      <section aria-labelledby="workout-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <h2 id="workout-h" className="font-display text-xl font-semibold">Workout</h2>
        {workouts.length > 0 ? (
          <ul className="flex flex-col gap-1 text-[15px]">
            {workouts.map((w) => (
              <li key={w.id} className="tabular">
                {w.title || "Workout"}: {w.value !== null ? `${w.value} min` : "no duration given"}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px] text-muted">No workout logged today.</p>
        )}
        <div className="grid grid-cols-[1fr_96px] gap-2">
          <label htmlFor="w-title" className="sr-only">Workout name</label>
          <input id="w-title" className={inputClass} value={workoutTitle} onChange={(e) => setWorkoutTitle(e.target.value)} placeholder="Run, gym, yoga" />
          <label htmlFor="w-min" className="sr-only">Minutes</label>
          <input id="w-min" inputMode="numeric" className={`${inputClass} tabular`} value={workoutMinutes} onChange={(e) => setWorkoutMinutes(e.target.value)} placeholder="min" />
        </div>
        <Button onClick={addWorkout}>Add workout</Button>
        {formError && formError.includes("whole") ? <p role="alert" className="text-sm text-danger">{formError}</p> : null}
      </section>

      <section aria-labelledby="mood-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <h2 id="mood-h" className="font-display text-xl font-semibold">Mood and energy today</h2>
        <ScaleRow label="Mood" value={mood} labels={MOOD} onPick={(v) => setScale("mood", v)} />
        <ScaleRow label="Energy" value={energy} labels={["Drained", "Low", "Okay", "Good", "High"]} onPick={(v) => setScale("energy", v)} />
      </section>

      <section aria-labelledby="trend-h" className="flex flex-col gap-2 rounded-2xl bg-surface p-5">
        <h2 id="trend-h" className="font-display text-xl font-semibold">Last 7 days</h2>
        {trend.sleepDays + trend.waterDays + trend.workoutCount === 0 ? (
          <p className="text-[15px] text-muted">Not enough data yet. Log sleep, water or a workout and trends appear here.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-[15px]">
            {trend.sleepDays > 0 ? <li>Sleep: averaged {trend.sleepAvgHours!.toFixed(1)} h over {trend.sleepDays} logged day{trend.sleepDays === 1 ? "" : "s"}.</li> : null}
            {trend.waterDays > 0 ? <li>Water: averaged {Math.round(trend.waterAvg!)} ml over {trend.waterDays} logged day{trend.waterDays === 1 ? "" : "s"}.</li> : null}
            {trend.workoutCount > 0 ? <li>Workouts: {trend.workoutCount} this week{trend.workoutMinutes ? `, ${trend.workoutMinutes} minutes in total` : ""}.</li> : null}
          </ul>
        )}
        <p className="text-sm text-muted">Logged {formatDate(addDays(today, -6))} to {formatDate(today)}.</p>
      </section>
    </div>
  );
}

function ScaleRow({ label, value, labels, onPick }: { label: string; value: number | null; labels: string[]; onPick: (v: number) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
      <span className="text-[15px] font-medium">{label}{value ? `: ${labels[value - 1]}` : ""}</span>
      <div className="flex gap-2">
        {[1, 2, 3, 4, 5].map((v) => (
          <button
            key={v}
            role="radio"
            aria-checked={value === v}
            aria-label={`${v} of 5, ${labels[v - 1]}`}
            onClick={() => onPick(v)}
            className={`tap grid h-11 flex-1 place-items-center rounded-xl text-[15px] ${value === v ? "bg-fg font-semibold text-bg" : "bg-surface-2"}`}
          >
            {v}
          </button>
        ))}
      </div>
    </div>
  );
}
