"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Screen } from "@/components/Screen";
import { Icon } from "@/components/icons";
import { ReviewDial, type ReviewDialBlock } from "@/components/today/ReviewDial";
import { Button, ErrorBlock, Loading, inputClass, areaClass } from "@/components/ui";
import { buildDayEntries, formatDayTitle } from "@/lib/dayBlocks";
import { addDays } from "@/lib/time";
import {
  completeTask,
  createTask,
  loadDayData,
  loadDebriefs,
  newId,
  reopenTask,
  saveDebrief,
  setDailyHealth,
  setHabitDone,
  updateTask,
  type Db,
} from "@/lib/db/data";
import { computeDay, feedbackFor, type DayComputed, type DayData } from "@/lib/dayModel";
import { todayFor } from "@/lib/today";
import type { FeedbackBlock, TaskRow } from "@/lib/types";
import type { HistoryPoint } from "@/lib/feedback";

type Step = "confirm" | "mood" | "energy" | "note" | "reveal";
const STEPS: Step[] = ["confirm", "mood", "energy", "note", "reveal"];

type Result = { score: number | null; status: DayComputed["score"]["status"]; feedback: FeedbackBlock; computed: DayComputed };

export default function DebriefPage() {
  const app = useApp();
  const router = useRouter();
  const today = todayFor(app.profile);
  const [data, setData] = useState<DayData | null>(null);
  const [computed, setComputed] = useState<DayComputed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("confirm");
  const [mood, setMood] = useState<number | null>(null);
  const [energy, setEnergy] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [missed, setMissed] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Loads the day once per data change. State is set only inside the promise callbacks.
  useEffect(() => {
    let cancelled = false;
    loadDayData(app.db, app.userId, app.profile)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setComputed(computeDay(d));
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : "Could not load today."));
    return () => {
      cancelled = true;
    };
  }, [app.db, app.userId, app.profile, app.dataVersion]);

  // Reloads the day after a change made on this screen.
  const refresh = async () => {
    const d = await loadDayData(app.db, app.userId, app.profile);
    setData(d);
    setComputed(computeDay(d));
  };

  if (error)
    return (
      <Screen title="Day review">
        <ErrorBlock title="The debrief could not load" fix={`${error} Check your connection, then try again.`} onRetry={() => app.bumpData()} />
      </Screen>
    );
  if (!data || !computed)
    return (
      <Screen title="Day review">
        <Loading label="Opening your debrief…" />
      </Screen>
    );

  if (data.debrief && step !== "reveal") {
    return (
      <Shell
        title="Already done today"
        subtitle={formatDayTitle(today)}
        onClose={() => router.push("/")}
        top={
          <DayTop
            tasks={[...computed.missions, ...computed.otherTasks]}
            wakeTime={app.profile.wake_time}
            sleepTime={app.profile.sleep_time}
            centre={dayCentreText([...computed.missions, ...computed.otherTasks], null)}
          />
        }
      >
        <p className="text-[16px]">Today&apos;s debrief is saved. Score: {data.debrief.score ?? "not enough data"}.</p>
        <Link href="/review" className="font-semibold underline">See it in Review</Link>
      </Shell>
    );
  }

  const idx = STEPS.indexOf(step);
  const restDay = data.dayState?.rest_day ?? false;
  const missions = computed.missions;
  const others = computed.otherTasks;
  const habitsDue = computed.dueHabits;

  async function toggleTask(t: TaskRow) {
    if (t.status === "done") await reopenTask(app.db, t.id);
    else await completeTask(app.db, app.userId, t, today);
    await refresh();
  }

  async function toggleHabit(habitId: string, done: boolean) {
    await setHabitDone(app.db, app.userId, habitId, today, !done);
    await refresh();
  }

  async function addMissed() {
    const title = missed.trim();
    if (!title) return;
    const created = await createTask(app.db, app.userId, { title, planned_date: today });
    await updateTask(app.db, created.id, { status: "done", completed_at: new Date().toISOString() });
    setMissed("");
    await refresh();
  }

  async function reveal() {
    setSaving(true);
    setSaveError(null);
    try {
      // Re-read the day so the score uses what is saved right now. The debrief counts as done.
      const fresh = await loadDayData(app.db, app.userId, app.profile);
      const day = computeDay(fresh, { debriefCompleted: true });
      const history = await historyPoints(app.db, app.userId, today);
      const feedback = feedbackFor(day, history);
      const score = day.score.status === "scored" ? day.score.score : null;

      if (mood !== null) await setDailyHealth(app.db, app.userId, today, "mood", mood);
      if (energy !== null) await setDailyHealth(app.db, app.userId, today, "energy", energy);
      await saveDebrief(app.db, app.userId, {
        debrief_date: today,
        mood: mood ?? 3,
        energy: energy ?? 3,
        note: note.trim(),
        score,
        score_breakdown: day.score.parts.map((p) => ({ key: p.key, label: p.label, included: p.included, points: p.points, detail: p.detail })),
        feedback,
      });
      setResult({ score, status: day.score.status, feedback, computed: day });
      app.bumpData();
      setStep("reveal");
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Could not save the debrief. Your answers are still here. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Shell
      title={step === "reveal" ? "Your day" : "Debrief"}
      subtitle={formatDayTitle(today)}
      onClose={() => router.push("/")}
      top={
        <DayTop
          tasks={[...missions, ...others]}
          wakeTime={app.profile.wake_time}
          sleepTime={app.profile.sleep_time}
          centre={dayCentreText([...missions, ...others], result)}
        />
      }
      progress={step === "reveal" ? 100 : ((idx + 1) / STEPS.length) * 100}
    >
      {step === "confirm" ? (
        <div className="flex flex-col gap-5">
          <p className="text-[16px]">Confirm what you did. Tick anything that is done.</p>
          {missions.length + others.length + habitsDue.length === 0 ? (
            <p className="text-[15px] text-muted">Nothing was planned today.</p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {missions.map((t) => (
              <TaskTick key={t.id} t={t} label="Mission" onToggle={() => toggleTask(t)} />
            ))}
            {others.map((t) => (
              <TaskTick key={t.id} t={t} label="Task" onToggle={() => toggleTask(t)} />
            ))}
            {habitsDue.map((h) => {
              const done = data.habitLogs.some((l) => l.habit_id === h.id && l.log_date === today && l.done);
              return (
                <li key={h.id}>
                  <label className="tap flex items-center gap-3 rounded-xl bg-surface px-4 py-3">
                    <input type="checkbox" className="h-6 w-6 accent-[var(--accent)]" checked={done} onChange={() => toggleHabit(h.id, done)} />
                    <span>{h.name} <span className="text-sm text-muted">· Habit</span></span>
                  </label>
                </li>
              );
            })}
          </ul>
          <div>
            <label htmlFor="missed" className="text-[15px] font-medium">Add anything missed (done today)</label>
            <div className="mt-1.5 flex gap-2">
              <input id="missed" className={inputClass} value={missed} onChange={(e) => setMissed(e.target.value)} placeholder="For example: called the bank" />
              <Button onClick={addMissed} disabled={!missed.trim()}>Add</Button>
            </div>
          </div>
          {restDay ? <p className="rounded-xl bg-surface-2 p-3 text-[15px]">This is a rest day. It will not be scored.</p> : null}
        </div>
      ) : null}

      {step === "mood" ? (
        <Scale label="How was your mood today?" value={mood} onPick={setMood} labels={["Very low", "Low", "Okay", "Good", "Great"]} />
      ) : null}
      {step === "energy" ? (
        <Scale label="How was your energy today?" value={energy} onPick={setEnergy} labels={["Drained", "Low", "Okay", "Good", "High"]} />
      ) : null}
      {step === "note" ? (
        <div className="flex flex-col gap-3">
          <label htmlFor="note" className="font-display text-2xl font-semibold">Anything to note? <span className="text-[15px] font-normal text-muted">(optional)</span></label>
          <textarea id="note" rows={4} className={areaClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </div>
      ) : null}

      {step === "reveal" && result ? <Reveal result={result} onAddTomorrow={async () => {
        await createTask(app.db, app.userId, { title: result.feedback.tomorrowAction, planned_date: addDays(today, 1) }, newId());
        app.bumpData();
      }} /> : null}

      {saveError ? <p role="alert" className="mt-4 text-danger">{saveError}</p> : null}

      <div className="mt-auto flex gap-2 pt-6">
        {step !== "confirm" && step !== "reveal" ? (
          <Button variant="ghost" onClick={() => setStep(STEPS[idx - 1]!)}>Back</Button>
        ) : null}
        {step === "confirm" || step === "mood" || step === "energy" ? (
          <Button variant="primary" className="flex-1" onClick={() => setStep(STEPS[idx + 1]!)}>
            {step === "confirm" ? "Next" : "Next"}
          </Button>
        ) : null}
        {step === "note" ? (
          <Button variant="primary" className="flex-1" onClick={reveal} disabled={saving}>
            {saving ? "Saving…" : "See my score"}
          </Button>
        ) : null}
        {step === "reveal" ? (
          <Button variant="primary" className="flex-1" onClick={() => router.push("/")}>Done</Button>
        ) : null}
      </div>
    </Shell>
  );
}

async function historyPoints(db: Db, userId: string, today: string): Promise<HistoryPoint[]> {
  const debriefs = await loadDebriefs(db, userId, addDays(today, -30));
  return debriefs.map((d) => ({ date: d.debrief_date, score: d.score, restDay: false }));
}

function Shell({
  title,
  subtitle,
  onClose,
  progress,
  top,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  progress?: number;
  top?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Screen
      title={title}
      subtitle={subtitle}
      top={top}
      actions={
        <button
          type="button"
          onClick={onClose}
          aria-label="Close debrief"
          className="tap grid h-11 w-11 place-items-center rounded-full bg-top-quiet text-top-quiet-fg"
        >
          <Icon name="close" />
        </button>
      }
    >
      {progress !== undefined ? (
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-valuenow={Math.round(progress)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Debrief progress"
        >
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${progress}%` }} />
        </div>
      ) : null}
      {children}
    </Screen>
  );
}

/** The day's dial: the plan as the outer ring, and what really happened as the inner ring. */
function DayTop({
  tasks,
  wakeTime,
  sleepTime,
  centre,
}: {
  tasks: TaskRow[];
  wakeTime: string | null;
  sleepTime: string | null;
  centre: { value: string; label: string };
}) {
  const entries = buildDayEntries({ tasks, wakeTime, sleepTime });
  const plan: ReviewDialBlock[] = entries
    .filter((e) => e.id !== "sleep")
    .map((e) => ({ id: e.id, startHour: e.startHour, endHour: e.endHour, color: e.color }));
  const doneIds = new Set(tasks.filter((t) => t.status === "done").map((t) => t.id));
  return <ReviewDial plan={plan} doneIds={doneIds} centreValue={centre.value} centreLabel={centre.label} />;
}

/** The centre of the day dial: the score once it is known, otherwise how many of the day's tasks are done. */
function dayCentreText(tasks: TaskRow[], result: Result | null): { value: string; label: string } {
  if (result && result.score !== null) return { value: String(result.score), label: "score" };
  if (tasks.length === 0) return { value: "—", label: "nothing planned" };
  return { value: `${tasks.filter((t) => t.status === "done").length}/${tasks.length}`, label: "done" };
}

function TaskTick({ t, label, onToggle }: { t: TaskRow; label: string; onToggle: () => void }) {
  const done = t.status === "done";
  return (
    <li>
      <label className="tap flex items-center gap-3 rounded-xl bg-surface px-4 py-3">
        <input type="checkbox" className="h-6 w-6 accent-[var(--accent)]" checked={done} onChange={onToggle} />
        <span className={done ? "text-muted line-through" : ""}>{t.title} <span className="text-sm text-muted">· {label}</span></span>
      </label>
    </li>
  );
}

function Scale({ label, value, onPick, labels }: { label: string; value: number | null; onPick: (v: number) => void; labels: string[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-4">
      <h2 className="font-display text-2xl font-semibold">{label}</h2>
      {[5, 4, 3, 2, 1].map((v) => (
        <button
          key={v}
          role="radio"
          aria-checked={value === v}
          onClick={() => onPick(v)}
          className={`tap flex min-h-14 items-center justify-between rounded-2xl px-5 text-[17px] ${value === v ? "bg-accent font-semibold text-on-accent" : "bg-surface"}`}
        >
          <span>{labels[v - 1]}</span>
          <span className="tabular">{v}</span>
        </button>
      ))}
    </div>
  );
}

function Reveal({ result, onAddTomorrow }: { result: Result; onAddTomorrow: () => Promise<void> }) {
  const [shown, setShown] = useState(0);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    if (result.score === null) return;
    const target = result.score;
    // With reduced motion the number jumps straight to its value on the first frame.
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduce ? 0 : 900;
    const start = performance.now();
    let frame = 0;
    const tickFn = (now: number) => {
      const t = duration === 0 ? 1 : Math.min(1, (now - start) / duration);
      setShown(Math.round(target * t));
      if (t < 1) frame = requestAnimationFrame(tickFn);
    };
    frame = requestAnimationFrame(tickFn);
    return () => cancelAnimationFrame(frame);
  }, [result.score]);

  const f = result.feedback;
  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-3xl bg-surface p-6 text-center">
        {result.score === null ? (
          <p className="font-display text-xl font-semibold">{result.status === "rest_day" ? "Rest day. Not scored." : "Not enough logged today to score it."}</p>
        ) : (
          <p className="font-display tabular text-6xl font-semibold" aria-live="polite">{shown}<span className="text-2xl text-muted"> / 100</span></p>
        )}
      </div>

      <section className="flex flex-col gap-3 text-[16px]">
        <p className="font-display text-xl font-semibold">{f.summary}</p>
        {f.wentWell.length > 0 ? (
          <div><p className="font-semibold">What went well</p><ul className="list-disc pl-5">{f.wentWell.map((w) => <li key={w}>{w}</li>)}</ul></div>
        ) : null}
        {f.slipped.length > 0 ? (
          <div><p className="font-semibold">What slipped</p><ul className="list-disc pl-5">{f.slipped.map((w) => <li key={w}>{w}</li>)}</ul></div>
        ) : null}
        {f.pattern ? <div><p className="font-semibold">A pattern</p><p>{f.pattern}</p></div> : null}
        <div>
          <p className="font-semibold">For tomorrow</p>
          <p>{f.tomorrowAction}</p>
          <Button className="mt-2" disabled={added} onClick={async () => { await onAddTomorrow(); setAdded(true); }}>
            {added ? "Added to tomorrow" : "Add to tomorrow"}
          </Button>
        </div>
      </section>

      <details className="rounded-2xl bg-surface p-4">
        <summary className="cursor-pointer font-semibold">How the score was worked out</summary>
        <ul className="mt-3 flex flex-col gap-2 text-[15px]">
          {result.computed.score.parts.map((p) => (
            <li key={p.key}>{p.label}: {p.included ? `${p.points.toFixed(1)} of ${p.weight}` : "left out"} · {p.detail}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
