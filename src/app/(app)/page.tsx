"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Sky, type PathItem } from "@/components/Sky";
import { TaskSheet } from "@/components/TaskSheet";
import { Button, EmptyBlock, ErrorBlock, Loading, Sheet, inputClass, useUndo } from "@/components/ui";
import {
  addHealthEntry,
  completeTask,
  createTask,
  loadDayData,
  moveToTomorrow,
  newId,
  reopenTask,
  setHabitDone,
  setRestDay,
  softDeleteHealth,
  softDeleteTask,
  updateTask,
} from "@/lib/db/data";
import { computeDay, type DayComputed, type DayData } from "@/lib/dayModel";
import { dailyStreak } from "@/lib/habits";
import { formatINR } from "@/lib/money";
import { addDays, formatDate, localParts, parseTimeToMinutes } from "@/lib/time";
import { isModuleOn, todayFor } from "@/lib/today";
import type { HabitRow, TaskRow } from "@/lib/types";

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: DayData; computed: DayComputed; fromCache: boolean };

const cacheKey = (date: string) => `mm:today:${date}`;

function readCache(date: string): DayData | null {
  try {
    const raw = window.localStorage.getItem(cacheKey(date));
    return raw ? (JSON.parse(raw) as DayData) : null;
  } catch {
    return null;
  }
}

function writeCache(data: DayData) {
  try {
    window.localStorage.setItem(cacheKey(data.today), JSON.stringify(data));
  } catch {
    // Storage full or blocked. Today still works online.
  }
}

function greeting(minutes: number): string {
  if (minutes < 12 * 60) return "Good morning";
  if (minutes < 17 * 60) return "Good afternoon";
  return "Good evening";
}

export default function TodayPage() {
  const app = useApp();
  const undo = useUndo();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [now, setNow] = useState(() => new Date());
  const [taskSheet, setTaskSheet] = useState<{ task: TaskRow | null; open: boolean }>({ task: null, open: false });
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [askTask, setAskTask] = useState<TaskRow | null>(null);
  const [habitSheet, setHabitSheet] = useState<HabitRow | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const profile = app.profile;
  const tz = profile.timezone;
  const today = todayFor(profile, now);
  const { minutes: minutesNow } = localParts(now, tz);

  // Loads today once per data change. State is set only inside the promise callbacks.
  useEffect(() => {
    let cancelled = false;
    loadDayData(app.db, app.userId, profile)
      .then((data) => {
        if (cancelled) return;
        writeCache(data);
        setState({ status: "ready", data, computed: computeDay(data), fromCache: false });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        const cached = readCache(todayFor(profile));
        if (cached) setState({ status: "ready", data: cached, computed: computeDay(cached), fromCache: true });
        else setState({ status: "error", message: e instanceof Error ? e.message : "Could not load today." });
      });
    return () => {
      cancelled = true;
    };
  }, [app.db, app.userId, profile, app.dataVersion]);

  const reload = () => app.bumpData();

  if (state.status === "loading") return <Loading label="Loading today…" />;
  if (state.status === "error") {
    return <ErrorBlock title="Today could not load" fix={`${state.message} Check your internet connection, then try again.`} onRetry={reload} />;
  }

  const { data, computed, fromCache } = state;
  const { score, safe } = computed;
  const missions = computed.missions;
  const otherTasks = computed.otherTasks;
  const doneMissionIds = missions.filter((m) => m.status === "done").map((m) => m.id);
  const debriefDone = data.debrief !== null;
  const debriefMinutes = parseTimeToMinutes(profile.debrief_time) ?? 21 * 60 + 30;
  const showDebriefCard = !debriefDone && minutesNow >= debriefMinutes && !data.dayState?.rest_day;
  const restDay = data.dayState?.rest_day ?? false;
  const overdue = data.tasks.filter((t) => t.status === "open" && t.planned_date !== null && t.planned_date < today && t.deleted_at === null);
  const veryOld = overdue.some((t) => t.planned_date !== null && t.planned_date < addDays(today, -1));

  const pathItems: PathItem[] = [...missions, ...otherTasks]
    .filter((t) => t.planned_time)
    .map((t) => ({
      id: t.id,
      label: t.title,
      minutes: parseTimeToMinutes(t.planned_time!.slice(0, 5)),
      done: t.status === "done",
    }));

  const wakeMinutes = parseTimeToMinutes(profile.wake_time?.slice(0, 5) ?? "07:00") ?? 7 * 60;
  const sleepMinutes = parseTimeToMinutes(profile.sleep_time?.slice(0, 5) ?? "23:00") ?? 23 * 60;

  // ----- actions -----
  const doneAction = async (task: TaskRow) => {
    setBusy(true);
    try {
      const repeatId = await completeTask(app.db, app.userId, task, today);
      app.bumpData();
      undo.notify(`Done: ${task.title}`, async () => {
        if (repeatId) await softDeleteTask(app.db, repeatId);
        await reopenTask(app.db, task.id);
        app.bumpData();
      });
    } catch (e) {
      undo.feedback(e instanceof Error ? e.message : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const reopen = async (task: TaskRow) => {
    await reopenTask(app.db, task.id);
    app.bumpData();
  };

  const moveTomorrow = async (task: TaskRow) => {
    const before = { planned_date: task.planned_date, mission_date: task.mission_date, move_count: task.move_count };
    const count = await moveToTomorrow(app.db, task, today);
    app.bumpData();
    if (count >= 3) {
      setAskTask({ ...task, move_count: count, planned_date: addDays(today, 1), mission_date: null });
      return;
    }
    undo.notify(`Moved to tomorrow${count > 1 ? ` (moved ${count} times)` : ""}`, async () => {
      await updateTask(app.db, task.id, before);
      app.bumpData();
    });
  };

  const setMission = async (task: TaskRow, on: boolean) => {
    if (on && missions.length >= 3) return undo.feedback("You already have 3 missions. Move one off first.");
    await updateTask(app.db, task.id, { mission_date: on ? today : null, planned_date: on ? today : task.planned_date });
    app.bumpData();
  };

  const dropAsk = async (task: TaskRow) => {
    await softDeleteTask(app.db, task.id);
    setAskTask(null);
    app.bumpData();
    undo.notify("Task dropped", async () => {
      await updateTask(app.db, task.id, { deleted_at: null });
      app.bumpData();
    });
  };

  const shrinkAsk = async (task: TaskRow) => {
    const estimate = Math.max(15, Math.floor((task.estimated_minutes ?? 60) / 2));
    await updateTask(app.db, task.id, { estimated_minutes: estimate });
    setAskTask(null);
    app.bumpData();
    undo.feedback(`Shrunk to about ${estimate} minutes`);
  };

  const toggleHabit = async (habit: HabitRow) => {
    const wasDone = data.habitLogs.some((l) => l.habit_id === habit.id && l.log_date === today && l.done);
    await setHabitDone(app.db, app.userId, habit.id, today, !wasDone);
    app.bumpData();
    if (!wasDone) undo.feedback(`${habit.name}: done`);
  };

  const addWater = async (ml: number) => {
    const id = newId();
    await addHealthEntry(app.db, app.userId, { log_date: today, kind: "water", value: ml }, id);
    app.bumpData();
    undo.notify(`Water +${ml} ml`, async () => {
      await softDeleteHealth(app.db, id);
      app.bumpData();
    });
  };

  const toggleRest = async () => {
    await setRestDay(app.db, app.userId, today, !restDay);
    app.bumpData();
    undo.feedback(restDay ? "Rest day removed" : "Rest day set. It is not scored and does not break streaks.");
  };

  const clearOld = async () => {
    const previous = overdue.map((t) => ({ id: t.id, planned_date: t.planned_date }));
    setBusy(true);
    try {
      for (const t of overdue) await updateTask(app.db, t.id, { planned_date: null });
      app.bumpData();
      undo.notify(`${overdue.length} old item${overdue.length === 1 ? "" : "s"} moved to Inbox`, async () => {
        for (const p of previous) await updateTask(app.db, p.id, { planned_date: p.planned_date });
        app.bumpData();
      });
    } finally {
      setBusy(false);
    }
  };

  const moveOldToToday = async () => {
    setBusy(true);
    try {
      for (const t of overdue) await updateTask(app.db, t.id, { planned_date: today });
      app.bumpData();
    } finally {
      setBusy(false);
    }
  };

  const habits = data.habits;
  const habitDoneDates = (habitId: string) =>
    new Set(data.habitLogs.filter((l) => l.habit_id === habitId && l.done).map((l) => l.log_date));
  const doneHabitToday = (habitId: string) => data.habitLogs.some((l) => l.habit_id === habitId && l.log_date === today && l.done);

  const moneyOn = isModuleOn(profile, "money");
  const healthOn = isModuleOn(profile, "health");
  const habitsOn = isModuleOn(profile, "habits");
  const waterTarget = profile.water_target_ml;

  return (
    <div className="flex flex-col gap-6">
      {fromCache ? (
        <p role="status" className="rounded-xl bg-surface-2 px-3 py-2 text-sm">
          Showing today from this phone&apos;s saved copy. Reconnect to see the latest.
        </p>
      ) : null}

      <Sky
        minutesNow={minutesNow}
        dateKey={today}
        completedMissionIds={doneMissionIds}
        wakeMinutes={wakeMinutes}
        sleepMinutes={sleepMinutes}
        items={pathItems}
      >
        <p className="text-sm opacity-80">{formatDate(today)}</p>
        <h1 className="font-display mt-1 text-3xl font-semibold">
          {greeting(minutesNow)}
          {profile.display_name ? `, ${profile.display_name}` : ""}
        </h1>
        <p className="mt-1 text-[15px] opacity-90">
          {restDay
            ? "Rest day. Not scored and does not break streaks."
            : missions.length === 0
              ? "Choose your top 3 missions to start."
              : `${doneMissionIds.length} of ${missions.length} missions done.`}
        </p>
      </Sky>

      {/* Score status: shown as a number only when there is enough data */}
      <div className="flex flex-wrap items-center gap-3">
        {restDay ? (
          <span className="rounded-full bg-surface-2 px-4 py-2 text-[15px]">Rest day · not scored</span>
        ) : score.status === "scored" ? (
          <button onClick={() => setBreakdownOpen(true)} className="tap rounded-full bg-surface px-4 py-2 text-[15px] font-semibold tabular">
            Score so far: {score.score} <span className="font-normal text-muted">· how it&apos;s worked out</span>
          </button>
        ) : (
          <span className="rounded-full bg-surface px-4 py-2 text-[15px] text-muted">Not enough logged to score today</span>
        )}
        <button onClick={toggleRest} className="tap rounded-full px-3 text-[15px] text-muted underline">
          {restDay ? "Remove rest day" : "Mark rest day"}
        </button>
      </div>

      {/* Debrief card */}
      {showDebriefCard ? (
        <Link href="/debrief" className="tap flex items-center justify-between gap-3 rounded-2xl bg-marigold p-5 font-semibold text-on-marigold">
          <span>
            <span className="block font-display text-xl">Start debrief</span>
            <span className="text-[15px] font-normal">About 2 minutes. Confirm the day and see your score.</span>
          </span>
          <span aria-hidden className="text-2xl">→</span>
        </Link>
      ) : null}
      {debriefDone && data.debrief ? (
        <Link href="/review" className="tap flex items-center justify-between rounded-2xl bg-surface p-4">
          <span>Debrief done{data.debrief.score !== null ? ` · score ${data.debrief.score}` : ""}</span>
          <span className="text-muted">See Review →</span>
        </Link>
      ) : null}

      {/* Leftovers from before today */}
      {overdue.length > 0 ? (
        <section aria-labelledby="leftovers" className="rounded-2xl bg-surface p-5">
          <h2 id="leftovers" className="font-display text-xl font-semibold">
            {veryOld ? "Welcome back, start from today" : "Left from before today"}
          </h2>
          <p className="mt-1 text-[15px] text-muted">
            {overdue.length} open item{overdue.length === 1 ? "" : "s"}. Nothing here is a failure. Pick what still matters.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={moveOldToToday} disabled={busy}>Move to today</Button>
            <Button variant="ghost" onClick={clearOld} disabled={busy}>Clear old items</Button>
          </div>
        </section>
      ) : null}

      {/* Missions */}
      <section aria-labelledby="missions-h" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 id="missions-h" className="font-display text-xl font-semibold">Top 3 missions</h2>
          {missions.length < 3 && !restDay ? (
            <Button variant="ghost" onClick={() => setPickerOpen(true)} className="px-3">
              {missions.length === 0 ? "Choose" : "Add"}
            </Button>
          ) : null}
        </div>
        {missions.length === 0 ? (
          <EmptyBlock
            title="No missions yet"
            text="Pick up to three things that would make today a good day. Swipe right on a mission to finish it, left to move it to tomorrow."
            action={<Button variant="primary" onClick={() => setPickerOpen(true)}>Choose my 3 missions</Button>}
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {missions.map((m) => (
              <li key={m.id}>
                <MissionCard
                  task={m}
                  onDone={() => doneAction(m)}
                  onReopen={() => reopen(m)}
                  onMove={() => moveTomorrow(m)}
                  onRemove={() => setMission(m, false)}
                  onEdit={() => setTaskSheet({ task: m, open: true })}
                  lifeAreaLabel={m.life_area}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Habits */}
      {habitsOn ? (
        <section aria-labelledby="habits-h" className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 id="habits-h" className="font-display text-xl font-semibold">Habits</h2>
            <Link href="/life/habits" className="tap px-3 text-[15px] text-muted underline">Manage</Link>
          </div>
          {habits.length === 0 ? (
            <EmptyBlock title="No habits yet" text="Add one small thing you want to do every day." action={<Link href="/life/habits" className="font-semibold underline">Add a habit</Link>} />
          ) : (
            <ul className="flex flex-wrap gap-2">
              {habits.map((h) => (
                <li key={h.id}>
                  <HabitChip
                    habit={h}
                    done={doneHabitToday(h.id)}
                    onToggle={() => toggleHabit(h)}
                    onLong={() => setHabitSheet(h)}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* Other tasks */}
      <section aria-labelledby="tasks-h" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 id="tasks-h" className="font-display text-xl font-semibold">Other tasks today</h2>
          <Button variant="ghost" className="px-3" onClick={() => setTaskSheet({ task: null, open: true })}>+ Add task</Button>
        </div>
        {otherTasks.length === 0 ? (
          <p className="text-[15px] text-muted">Nothing else planned for today. Add a task, or use Quick Add.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {otherTasks.map((t) => (
              <li key={t.id} className="flex items-center gap-3 rounded-xl bg-surface px-3 py-2">
                <input
                  type="checkbox"
                  aria-label={`Mark done: ${t.title}`}
                  className="tap h-6 w-6 accent-[var(--marigold)]"
                  checked={t.status === "done"}
                  onChange={() => (t.status === "done" ? reopen(t) : doneAction(t))}
                />
                <button className="tap flex min-w-0 flex-1 flex-col items-start text-left" onClick={() => setTaskSheet({ task: t, open: true })}>
                  <span className={`max-w-full truncate text-[16px] ${t.status === "done" ? "text-muted line-through" : ""}`}>{t.title}</span>
                  <span className="text-sm text-muted tabular">
                    {t.planned_time ? t.planned_time.slice(0, 5) : "Any time"}
                    {t.life_area ? ` · ${t.life_area}` : ""}
                  </span>
                </button>
                {t.status === "open" && missions.length < 3 ? (
                  <Button variant="ghost" className="px-2 text-[15px]" onClick={() => setMission(t, true)}>Make mission</Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Quick tiles */}
      <section aria-labelledby="tiles-h" className="flex flex-col gap-3">
        <h2 id="tiles-h" className="sr-only">Quick numbers</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {moneyOn ? (
            <Tile
              label="Safe to spend today"
              value={
                safe.status === "not_set"
                  ? "Not set"
                  : safe.status === "over"
                    ? `Over by ${formatINR(safe.overByPaise)}`
                    : formatINR(safe.safePaise)
              }
              note={safe.status === "not_set" ? "Add income in Settings" : `Spent today ${formatINR(sumExpenses(data, today))}`}
              href="/life/money"
            />
          ) : null}
          {healthOn ? (
            <Tile
              label="Water"
              value={`${computed.waterMl} / ${waterTarget} ml`}
              note={
                <span className="mt-1 flex gap-2">
                  <button className="tap rounded-lg bg-surface-2 px-3" onClick={() => addWater(250)}>+250</button>
                  <button className="tap rounded-lg bg-surface-2 px-3" onClick={() => addWater(500)}>+500</button>
                </span>
              }
            />
          ) : null}
          {healthOn ? (
            <Tile
              label="Sleep"
              value={computed.sleepMinutes !== null ? `${(computed.sleepMinutes / 60).toFixed(1)} h` : "Not logged"}
              note={computed.sleepMinutes !== null ? "Last night" : "Log it in Health"}
              href="/life/health"
            />
          ) : null}
        </div>
      </section>

      {/* Sheets */}
      <TaskSheet
        open={taskSheet.open}
        task={taskSheet.task}
        defaultDate={today}
        today={today}
        onClose={() => setTaskSheet({ task: null, open: false })}
      />
      <MissionPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        candidates={[...otherTasks.filter((t) => t.status === "open")]}
        missionCount={missions.length}
        onPick={async (t) => {
          await setMission(t, true);
        }}
        onCreate={async (title) => {
          const id = newId();
          await createTask(app.db, app.userId, { title, planned_date: today, mission_date: today }, id);
          app.bumpData();
        }}
      />
      <AskSheet
        task={askTask}
        onClose={() => setAskTask(null)}
        onDo={() => setAskTask(null)}
        onShrink={(t) => shrinkAsk(t)}
        onDrop={(t) => dropAsk(t)}
      />
      <BreakdownSheet open={breakdownOpen} onClose={() => setBreakdownOpen(false)} computed={computed} />
      <HabitSheet
        habit={habitSheet}
        onClose={() => setHabitSheet(null)}
        streak={habitSheet ? dailyStreak(habitDoneDates(habitSheet.id), today) : 0}
        onArchive={async (h) => {
          const { archiveHabit } = await import("@/lib/db/data");
          await archiveHabit(app.db, h.id);
          setHabitSheet(null);
          app.bumpData();
          undo.feedback(`${h.name} archived`);
        }}
      />
    </div>
  );
}

function sumExpenses(data: DayData, today: string): number {
  return data.moneyMonth
    .filter((m) => m.deleted_at === null && m.kind === "expense" && m.entry_date === today)
    .reduce((s, m) => s + m.amount_paise, 0);
}

function Tile({ label, value, note, href }: { label: string; value: string; note: React.ReactNode; href?: string }) {
  const inner = (
    <>
      <span className="text-sm text-muted">{label}</span>
      <span className="font-display tabular text-2xl font-semibold">{value}</span>
      <span className="text-sm text-muted">{note}</span>
    </>
  );
  return href ? (
    <Link href={href} className="tap flex flex-col gap-1 rounded-2xl bg-surface p-4">{inner}</Link>
  ) : (
    <div className="flex flex-col gap-1 rounded-2xl bg-surface p-4">{inner}</div>
  );
}

function MissionCard({
  task,
  onDone,
  onReopen,
  onMove,
  onRemove,
  onEdit,
  lifeAreaLabel,
}: {
  task: TaskRow;
  onDone: () => void;
  onReopen: () => void;
  onMove: () => void;
  onRemove: () => void;
  onEdit: () => void;
  lifeAreaLabel: string | null;
}) {
  const [dx, setDx] = useState(0);
  const [start, setStart] = useState<number | null>(null);
  const done = task.status === "done";

  return (
    <div className="relative overflow-hidden rounded-2xl">
      <div aria-hidden className="absolute inset-0 flex items-center justify-between px-5 text-[15px] font-semibold">
        <span className="text-ok">✓ Done</span>
        <span className="text-muted">Tomorrow →</span>
      </div>
      <article
        className={`relative flex min-h-[112px] flex-col gap-3 rounded-2xl bg-surface p-5 shadow-sm transition-transform ${done ? "opacity-80" : ""}`}
        style={{ transform: `translateX(${dx}px)`, touchAction: "pan-y" }}
        onPointerDown={(e) => {
          if (done) return;
          setStart(e.clientX);
        }}
        onPointerMove={(e) => {
          if (start !== null) setDx(e.clientX - start);
        }}
        onPointerUp={() => {
          if (dx > 90) onDone();
          else if (dx < -90) onMove();
          setDx(0);
          setStart(null);
        }}
        onPointerCancel={() => {
          setDx(0);
          setStart(null);
        }}
      >
        <div className="flex items-start gap-3">
          <button
            aria-label={done ? `Reopen ${task.title}` : `Mark done: ${task.title}`}
            onClick={done ? onReopen : onDone}
            className="tap mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 border-fg bg-marigold text-on-marigold"
          >
            {done ? "✓" : ""}
          </button>
          <div className="min-w-0 flex-1">
            <p className={`font-display text-xl font-semibold leading-snug ${done ? "text-muted line-through" : ""}`}>{task.title}</p>
            <p className="text-sm text-muted tabular">
              {task.planned_time ? `${task.planned_time.slice(0, 5)} · ` : ""}
              {task.estimated_minutes ? `${task.estimated_minutes} min · ` : ""}
              {lifeAreaLabel ?? "No area"}
              {task.move_count > 0 ? ` · moved ${task.move_count}×` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!done ? (
            <>
              <Button variant="primary" onClick={onDone} className="px-4">Done</Button>
              <Button variant="secondary" onClick={onMove}>Tomorrow</Button>
            </>
          ) : null}
          <Button variant="ghost" onClick={onEdit}>Edit</Button>
          <Button variant="ghost" onClick={onRemove}>Remove from missions</Button>
        </div>
      </article>
    </div>
  );
}

function HabitChip({ habit, done, onToggle, onLong }: { habit: HabitRow; done: boolean; onToggle: () => void; onLong: () => void }) {
  // A short tap toggles today. A long press (500 ms) opens the habit's details.
  const timer = useRef<number | undefined>(undefined);
  return (
    <button
      aria-pressed={done}
      onClick={onToggle}
      onPointerDown={() => {
        timer.current = window.setTimeout(onLong, 500);
      }}
      onPointerUp={() => window.clearTimeout(timer.current)}
      onPointerLeave={() => window.clearTimeout(timer.current)}
      onContextMenu={(e) => {
        e.preventDefault();
        onLong();
      }}
      className={`tap flex items-center gap-2 rounded-full px-4 text-[15px] ${done ? "bg-ok text-on-ok" : "bg-surface"}`}
    >
      <span aria-hidden>{done ? "✓" : "○"}</span>
      {habit.name}
    </button>
  );
}

function MissionPicker({
  open,
  onClose,
  candidates,
  missionCount,
  onPick,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  candidates: TaskRow[];
  missionCount: number;
  onPick: (t: TaskRow) => Promise<void>;
  onCreate: (title: string) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const left = 3 - missionCount;
  return (
    <Sheet open={open} onClose={onClose} title={`Choose missions (${left} left)`}>
      <div className="flex flex-col gap-4">
        {candidates.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {candidates.map((t) => (
              <li key={t.id}>
                <button
                  disabled={left <= 0}
                  onClick={() => onPick(t)}
                  className="tap flex w-full items-center justify-between rounded-xl bg-surface-2 px-4 py-3 text-left disabled:opacity-50"
                >
                  <span className="truncate">{t.title}</span>
                  <span className="text-sm text-muted">Add</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px] text-muted">Nothing planned for today yet. Type a mission below.</p>
        )}
        <form
          className="flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!title.trim() || left <= 0) return;
            await onCreate(title.trim());
            setTitle("");
          }}
        >
          <label htmlFor="new-mission" className="font-medium">New mission</label>
          <div className="flex gap-2">
            <input id="new-mission" className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For example: finish budget report" />
            <Button type="submit" variant="primary" disabled={!title.trim() || left <= 0}>Add</Button>
          </div>
        </form>
        <Button variant="ghost" block onClick={onClose}>Done</Button>
      </div>
    </Sheet>
  );
}

function AskSheet({
  task,
  onClose,
  onDo,
  onShrink,
  onDrop,
}: {
  task: TaskRow | null;
  onClose: () => void;
  onDo: () => void;
  onShrink: (t: TaskRow) => void;
  onDrop: (t: TaskRow) => void;
}) {
  if (!task) return null;
  return (
    <Sheet open onClose={onClose} title="Moved 3 times. What now?">
      <div className="flex flex-col gap-3">
        <p className="text-[16px]">&ldquo;{task.title}&rdquo; has moved {task.move_count} times. Choose one:</p>
        <Button variant="primary" block onClick={onDo}>Do it: keep it for tomorrow</Button>
        <Button block onClick={() => onShrink(task)}>Shrink it: make the estimate smaller</Button>
        <Button variant="danger" block onClick={() => onDrop(task)}>Drop it: delete (you can undo for 5 seconds)</Button>
      </div>
    </Sheet>
  );
}

function BreakdownSheet({ open, onClose, computed }: { open: boolean; onClose: () => void; computed: DayComputed }) {
  return (
    <Sheet open={open} onClose={onClose} title="How your score is worked out">
      <div className="flex flex-col gap-3">
        <p className="text-[15px] text-muted">Parts with nothing to measure are left out, and the rest are scaled to 100.</p>
        <ul className="flex flex-col gap-2">
          {computed.score.parts.map((p) => (
            <li key={p.key} className="rounded-xl bg-surface-2 p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold">{p.label}</span>
                <span className="tabular text-sm text-muted">
                  {p.included ? `${p.points.toFixed(1)} of ${p.weight}` : "Left out"}
                </span>
              </div>
              <p className="text-sm text-muted">{p.detail}</p>
            </li>
          ))}
        </ul>
        {computed.score.status === "scored" ? (
          <p className="font-display text-xl font-semibold tabular">Score: {computed.score.score} / 100</p>
        ) : null}
      </div>
    </Sheet>
  );
}

function HabitSheet({
  habit,
  onClose,
  streak,
  onArchive,
}: {
  habit: HabitRow | null;
  onClose: () => void;
  streak: number;
  onArchive: (h: HabitRow) => void;
}) {
  if (!habit) return null;
  return (
    <Sheet open onClose={onClose} title={habit.name}>
      <div className="flex flex-col gap-3">
        <p className="text-[15px]">{habit.frequency === "daily" ? "Every day" : habit.frequency === "weekly" ? "Once a week" : `${habit.times_per_week ?? 1} times a week`}</p>
        <p className="text-[15px]">
          Current streak: <span className="tabular font-semibold">{streak} day{streak === 1 ? "" : "s"}</span>. You get 2 rest passes a month, so one missed day does not break the streak.
        </p>
        <Button variant="danger" block onClick={() => onArchive(habit)}>Archive habit</Button>
      </div>
    </Sheet>
  );
}
