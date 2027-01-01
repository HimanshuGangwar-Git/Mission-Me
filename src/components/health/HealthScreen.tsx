"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useApp } from "@/components/AppProvider";
import { Screen } from "@/components/Screen";
import { Button, EmptyBlock, ErrorBlock, Loading, inputClass, useUndo } from "@/components/ui";
import { useLoad } from "@/components/useLoad";
import { addHealthEntry, newId, softDeleteHealth } from "@/lib/db/data";
import { addMeal, loadAppointments, loadDoseLogs, loadHealthRange, loadMedicines, saveDailyValue, setDoseTaken, type DailyKind } from "@/lib/db/health";
import { describeError, explainError } from "@/lib/errors";
import { MEAL_PHOTO, fileProblem } from "@/lib/files";
import {
  appointmentLocal,
  daysUntilAppointment,
  dosesForDay,
  formatCount,
  formatKg,
  formatMinutes,
  healthTrends,
  parseMealText,
  parseOptionalMinutes,
  parseSleepHours,
  parseSteps,
  parseWeightKg,
  upcomingAppointments,
} from "@/lib/health/model";
import { signedFileUrl } from "@/lib/db/files";
import { APP_TIMEZONE, addDays, formatDate } from "@/lib/time";
import { isModuleOn, todayFor } from "@/lib/today";
import type { HealthLogRow } from "@/lib/types";

const MOOD = ["Very low", "Low", "Okay", "Good", "Great"];
const ENERGY = ["Drained", "Low", "Okay", "Good", "High"];

export function HealthScreen() {
  const app = useApp();
  const today = todayFor(app.profile);
  const on = isModuleOn(app.profile, "health");

  const load = useCallback(async () => {
    const [rows, medicines, doses, appointments] = await Promise.all([
      loadHealthRange(app.db, app.userId, addDays(today, -13), today),
      loadMedicines(app.db, app.userId),
      loadDoseLogs(app.db, app.userId, today, today),
      loadAppointments(app.db, app.userId),
    ]);
    return { rows, medicines, doses, appointments };
  }, [app.db, app.userId, today]);
  const { data, error, reload } = useLoad(load, app.dataVersion);

  const trends = useMemo(() => {
    if (!data) return [];
    const last7 = data.rows.filter((r) => r.log_date >= addDays(today, -6));
    const previous7 = data.rows.filter((r) => r.log_date >= addDays(today, -13) && r.log_date <= addDays(today, -7));
    return healthTrends({
      rows: last7,
      previousRows: previous7,
      period: "the last 7 days",
      targets: { sleepMinutes: app.profile.sleep_target_minutes, waterMl: app.profile.water_target_ml },
    });
  }, [data, today, app.profile.sleep_target_minutes, app.profile.water_target_ml]);

  if (!on) {
    return (
      <Screen title="Health">
        <EmptyBlock
          title="Health is switched off"
          text="Switch it on in Settings to use it."
          action={
            <Link href="/settings" className="font-semibold underline">
              Open Settings
            </Link>
          }
        />
      </Screen>
    );
  }
  if (error) {
    const explained = explainError(error);
    return (
      <Screen title="Health">
        <ErrorBlock title={explained.title} fix={explained.fix} onRetry={reload} />
      </Screen>
    );
  }
  if (!data)
    return (
      <Screen title="Health">
        <Loading label="Loading health…" />
      </Screen>
    );

  const todayRows = data.rows.filter((r) => r.log_date === today);
  const valueOf = (rows: HealthLogRow[], kind: HealthLogRow["kind"]) => rows.find((r) => r.kind === kind)?.value ?? null;
  const sleep = valueOf(todayRows, "sleep");
  const steps = valueOf(todayRows, "steps");
  const mood = valueOf(todayRows, "mood");
  const energy = valueOf(todayRows, "energy");
  const water = todayRows.filter((r) => r.kind === "water").reduce((s, r) => s + (r.value ?? 0), 0);
  const latestWeight = data.rows.filter((r) => r.kind === "weight").sort((a, b) => b.log_date.localeCompare(a.log_date))[0] ?? null;
  const workouts = todayRows.filter((r) => r.kind === "workout");
  const meals = todayRows.filter((r) => r.kind === "meal");
  const upcoming = upcomingAppointments(data.appointments, today, APP_TIMEZONE, 3);

  return (
    <Screen title="Health">
      <p className="text-[15px] text-muted">Manual entry for now. This is not medical advice. For any health worry, please talk to a doctor.</p>

      <SleepCard saved={sleep} targetMinutes={app.profile.sleep_target_minutes} today={today} />
      <WaterCard total={water} target={app.profile.water_target_ml} today={today} />
      <StepsCard saved={steps} today={today} />
      <WeightCard latest={latestWeight} today={today} />
      <WorkoutCard today={today} items={workouts} />
      <MealCard today={today} items={meals} />
      <MoodCard mood={mood} energy={energy} today={today} />
      <MedicinesCard today={today} medicines={data.medicines} doses={data.doses} />
      <AppointmentsCard upcoming={upcoming} today={today} />
      <TrendCard lines={trends} today={today} />
    </Screen>
  );
}

// ---------- Shared bits ----------

function Card({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
      <h2 id={id} className="font-display text-xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function FormError({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="text-sm text-danger">
      {message}
    </p>
  ) : null;
}

/** Saves one number for the day, and reports a clear message when it is not valid. */
function useDailySave(today: string) {
  const app = useApp();
  const undo = useUndo();
  const [error, setError] = useState<string | null>(null);
  const save = useCallback(
    async (kind: DailyKind, value: number, confirm: string) => {
      setError(null);
      try {
        await saveDailyValue(app.db, app.userId, today, kind, value);
        app.bumpData();
        undo.feedback(confirm);
      } catch (e) {
        setError(describeError(e));
      }
    },
    [app, today, undo],
  );
  return { error, setError, save };
}

// ---------- Sleep ----------

function SleepCard({ saved, targetMinutes, today }: { saved: number | null; targetMinutes: number; today: string }) {
  const { error, setError, save } = useDailySave(today);
  const [text, setText] = useState("");
  return (
    <Card id="sleep-h" title="Sleep last night">
      <div className="flex gap-2">
        <label htmlFor="sleep-h-input" className="sr-only">
          Hours of sleep
        </label>
        <input
          id="sleep-h-input"
          inputMode="decimal"
          className={`${inputClass} tabular max-w-[160px]`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="7.5"
          aria-describedby="sleep-target"
        />
        <Button
          variant="primary"
          onClick={() => {
            const checked = parseSleepHours(text);
            if (!checked.ok) return setError(checked.error);
            setText("");
            void save("sleep", checked.value, `Sleep saved: ${formatMinutes(checked.value)}`);
          }}
        >
          Save
        </Button>
      </div>
      <p id="sleep-target" className="text-sm text-muted">
        {saved !== null ? `Saved: ${formatMinutes(saved)}. ` : "Nothing saved for last night yet. "}Your target is {formatMinutes(targetMinutes)}.
      </p>
      <FormError message={error} />
    </Card>
  );
}

// ---------- Water ----------

function WaterCard({ total, target, today }: { total: number; target: number; today: string }) {
  const app = useApp();
  const undo = useUndo();
  const [error, setError] = useState<string | null>(null);
  async function add(ml: number) {
    setError(null);
    const id = newId();
    try {
      await addHealthEntry(app.db, app.userId, { log_date: today, kind: "water", value: ml }, id);
      app.bumpData();
      undo.notify(`Water +${ml} ml`, async () => {
        await softDeleteHealth(app.db, id);
        app.bumpData();
      });
    } catch (e) {
      setError(describeError(e));
    }
  }
  return (
    <Card id="water-h" title="Water">
      <p className="font-display tabular text-2xl font-semibold">
        {total} / {target} ml
      </p>
      <div className="flex flex-wrap gap-2">
        {[250, 500].map((ml) => (
          <Button key={ml} onClick={() => add(ml)}>
            +{ml} ml
          </Button>
        ))}
      </div>
      <FormError message={error} />
    </Card>
  );
}

// ---------- Steps and weight ----------

function StepsCard({ saved, today }: { saved: number | null; today: string }) {
  const { error, setError, save } = useDailySave(today);
  const [text, setText] = useState("");
  return (
    <Card id="steps-h" title="Steps">
      <div className="flex gap-2">
        <label htmlFor="steps-input" className="sr-only">
          Steps today
        </label>
        <input id="steps-input" inputMode="numeric" className={`${inputClass} tabular max-w-[180px]`} value={text} onChange={(e) => setText(e.target.value)} placeholder="8000" />
        <Button
          variant="primary"
          onClick={() => {
            const checked = parseSteps(text);
            if (!checked.ok) return setError(checked.error);
            setText("");
            void save("steps", checked.value, `Steps saved: ${formatCount(checked.value)}`);
          }}
        >
          Save
        </Button>
      </div>
      <p className="text-sm text-muted">{saved !== null ? `Today: ${formatCount(saved)} steps.` : "No steps saved for today yet."}</p>
      <FormError message={error} />
    </Card>
  );
}

function WeightCard({ latest, today }: { latest: HealthLogRow | null; today: string }) {
  const { error, setError, save } = useDailySave(today);
  const [text, setText] = useState("");
  return (
    <Card id="weight-h" title="Weight">
      <div className="flex gap-2">
        <label htmlFor="weight-input" className="sr-only">
          Weight in kilograms
        </label>
        <input id="weight-input" inputMode="decimal" className={`${inputClass} tabular max-w-[180px]`} value={text} onChange={(e) => setText(e.target.value)} placeholder="68.4 kg" />
        <Button
          variant="primary"
          onClick={() => {
            const checked = parseWeightKg(text);
            if (!checked.ok) return setError(checked.error);
            setText("");
            void save("weight", checked.value, `Weight saved: ${formatKg(checked.value)}`);
          }}
        >
          Save
        </Button>
      </div>
      <p className="text-sm text-muted">
        {latest ? `Latest: ${formatKg(latest.value ?? 0)} on ${formatDate(latest.log_date)}.` : "No weight saved in the last two weeks."}
      </p>
      <FormError message={error} />
    </Card>
  );
}

// ---------- Workout ----------

function WorkoutCard({ today, items }: { today: string; items: HealthLogRow[] }) {
  const app = useApp();
  const undo = useUndo();
  const [title, setTitle] = useState("");
  const [minutes, setMinutes] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setError(null);
    const checked = parseOptionalMinutes(minutes);
    if (!checked.ok) return setError(checked.error);
    const id = newId();
    try {
      await addHealthEntry(app.db, app.userId, { log_date: today, kind: "workout", value: checked.value, title: title.trim() || "Workout" }, id);
      setTitle("");
      setMinutes("");
      app.bumpData();
      undo.notify("Workout saved", async () => {
        await softDeleteHealth(app.db, id);
        app.bumpData();
      });
    } catch (e) {
      setError(describeError(e));
    }
  }

  return (
    <Card id="workout-h" title="Workout">
      {items.length > 0 ? (
        <ul className="flex flex-col gap-1 text-[15px]">
          {items.map((w) => (
            <li key={w.id} className="tabular">
              {w.title || "Workout"}: {w.value !== null ? `${w.value} min` : "no duration given"}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[15px] text-muted">No workout logged today.</p>
      )}
      <div className="grid grid-cols-[1fr_96px] gap-2">
        <label htmlFor="w-title" className="sr-only">
          Workout name
        </label>
        <input id="w-title" className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Run, gym, yoga" maxLength={120} />
        <label htmlFor="w-min" className="sr-only">
          Minutes
        </label>
        <input id="w-min" inputMode="numeric" className={`${inputClass} tabular`} value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="min" />
      </div>
      <Button onClick={add}>Add workout</Button>
      <FormError message={error} />
    </Card>
  );
}

// ---------- Meals ----------

function MealCard({ today, items }: { today: string; items: HealthLogRow[] }) {
  const app = useApp();
  const undo = useUndo();
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function add() {
    setError(null);
    const checked = parseMealText(text);
    if (!checked.ok) return setError(checked.error);
    if (photo) {
      const problem = fileProblem(photo, MEAL_PHOTO);
      if (problem) return setError(problem);
    }
    setSaving(true);
    try {
      await addMeal(app.db, app.userId, today, checked.value, photo);
      setText("");
      setPhoto(null);
      app.bumpData();
      undo.feedback("Meal saved");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card id="meal-h" title="Meals">
      {items.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {items.map((m) => (
            <li key={m.id} className="flex items-center gap-3">
              {m.photo_path ? <MealPhoto path={m.photo_path} /> : null}
              <span className="text-[15px]">{m.title}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[15px] text-muted">No meals logged today. A short note is enough.</p>
      )}
      <div className="flex flex-col gap-2">
        <label htmlFor="meal-text" className="sr-only">
          What you ate
        </label>
        <input id="meal-text" className={inputClass} value={text} maxLength={120} onChange={(e) => setText(e.target.value)} placeholder="Dal, rice and salad" />
        <label htmlFor="meal-photo" className="text-sm text-muted">
          Photo (optional)
        </label>
        <input
          id="meal-photo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => setPhoto(e.currentTarget.files?.[0] ?? null)}
          className="tap w-full text-[15px] file:mr-3 file:h-11 file:rounded-xl file:border-0 file:bg-surface-2 file:px-4 file:font-medium file:text-fg"
        />
      </div>
      <Button onClick={add} disabled={saving}>
        {saving ? "Saving…" : "Add meal"}
      </Button>
      <FormError message={error} />
    </Card>
  );
}

/** A small preview of a meal photo, using a private link that lasts five minutes. */
function MealPhoto({ path }: { path: string }) {
  const app = useApp();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    signedFileUrl(app.db, MEAL_PHOTO, path)
      .then((u) => !cancelled && setUrl(u))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [app.db, path]);
  if (!url) return <div role="img" aria-label="Meal photo loading" className="h-14 w-14 shrink-0 animate-pulse rounded-lg bg-surface-2" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="Meal photo" className="h-14 w-14 shrink-0 rounded-lg object-cover" />;
}

// ---------- Mood and energy ----------

function MoodCard({ mood, energy, today }: { mood: number | null; energy: number | null; today: string }) {
  const { error, save } = useDailySave(today);
  return (
    <Card id="mood-h" title="Mood and energy today">
      <ScaleRow label="Mood" value={mood} labels={MOOD} onPick={(v) => save("mood", v, `Mood: ${MOOD[v - 1]}`)} />
      <ScaleRow label="Energy" value={energy} labels={ENERGY} onPick={(v) => save("energy", v, `Energy: ${ENERGY[v - 1]}`)} />
      <FormError message={error} />
    </Card>
  );
}

function ScaleRow({ label, value, labels, onPick }: { label: string; value: number | null; labels: string[]; onPick: (v: number) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
      <span className="text-[15px] font-medium">
        {label}
        {value ? `: ${labels[value - 1]}` : ""}
      </span>
      <div className="flex gap-2">
        {[1, 2, 3, 4, 5].map((v) => (
          <button
            key={v}
            role="radio"
            aria-checked={value === v}
            aria-label={`${v} of 5, ${labels[v - 1]}`}
            onClick={() => onPick(v)}
            className={`tap grid h-11 flex-1 place-items-center rounded-xl text-[15px] ${value === v ? "bg-accent font-semibold text-on-accent" : "bg-surface-2"}`}
          >
            {v}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- Medicines today ----------

function MedicinesCard({ today, medicines, doses }: { today: string; medicines: Parameters<typeof dosesForDay>[0]; doses: Parameters<typeof dosesForDay>[1] }) {
  const app = useApp();
  const [error, setError] = useState<string | null>(null);
  const slots = dosesForDay(medicines, doses, today);

  async function toggle(medicineId: string, slot: string, taken: boolean) {
    setError(null);
    try {
      await setDoseTaken(app.db, app.userId, medicineId, today, slot, taken);
      app.bumpData();
    } catch (e) {
      setError(describeError(e));
    }
  }

  return (
    <Card id="meds-h" title="Medicines today">
      {slots.length === 0 ? (
        <p className="text-[15px] text-muted">
          No medicines set up yet.{" "}
          <Link href="/life/health/medicines" className="font-semibold underline">
            Add one
          </Link>{" "}
          to tick doses here.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {slots.map((s) => (
            <li key={`${s.medicineId}-${s.slot}`}>
              <label className="tap flex cursor-pointer items-center gap-3">
                <input type="checkbox" checked={s.taken} onChange={(e) => toggle(s.medicineId, s.slot, e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
                <span>
                  <span className="font-semibold">{s.slot}</span> {s.name}
                  {s.dose ? <span className="text-muted"> · {s.dose}</span> : null}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted">
        {slots.length > 0 ? "Reminders are not sent yet. Tick a dose when you take it. " : null}
        <Link href="/life/health/medicines" className="font-semibold underline">
          Manage medicines
        </Link>
      </p>
      <FormError message={error} />
    </Card>
  );
}

// ---------- Appointments ----------

function AppointmentsCard({ upcoming, today }: { upcoming: ReturnType<typeof upcomingAppointments>; today: string }) {
  return (
    <Card id="appts-h" title="Appointments">
      {upcoming.length === 0 ? (
        <p className="text-[15px] text-muted">No appointments coming up.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {upcoming.map((a) => {
            const local = appointmentLocal(a.starts_at, APP_TIMEZONE);
            const days = daysUntilAppointment(a.starts_at, today, APP_TIMEZONE);
            return (
              <li key={a.id} className="flex flex-col">
                <span className="font-semibold">{a.title}</span>
                <span className="text-sm text-muted">
                  {days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`} · {formatDate(local.date)} at {local.time}
                  {a.place ? ` · ${a.place}` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <Link href="/life/health/appointments" className="tap inline-flex items-center font-semibold underline">
        All appointments
      </Link>
    </Card>
  );
}

// ---------- Trends ----------

function TrendCard({ lines, today }: { lines: ReturnType<typeof healthTrends>; today: string }) {
  const withData = lines.filter((l) => l.hasData);
  const withoutData = lines.filter((l) => !l.hasData);
  return (
    <Card id="trend-h" title="Last 7 days">
      {withData.length === 0 ? (
        <p className="text-[15px] text-muted">Not enough data yet. Log sleep, water, steps or a workout and trends appear here.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-[15px]">
          {withData.map((l) => (
            <li key={l.key}>{l.text}</li>
          ))}
        </ul>
      )}
      {withData.length > 0 && withoutData.length > 0 ? (
        <p className="text-sm text-muted">Not enough data yet for {withoutData.map((l) => l.label.toLowerCase()).join(", ")}.</p>
      ) : null}
      <p className="text-sm text-muted">
        {formatDate(addDays(today, -6))} to {formatDate(today)}. Compared with the 7 days before.
      </p>
    </Card>
  );
}
