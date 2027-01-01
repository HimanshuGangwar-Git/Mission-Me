"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { TaskSheet } from "@/components/TaskSheet";
import { Screen } from "@/components/Screen";
import { Button, EmptyBlock, ErrorBlock, Loading, inputClass, useUndo } from "@/components/ui";
import { completeTask, createTask, loadTasks, moveToTomorrow, repeatFromRow, reopenTask, softDeleteTask, updateTask } from "@/lib/db/data";
import { describeRepeat } from "@/lib/repeat";
import { addDays, formatDate, parseTimeToMinutes } from "@/lib/time";
import { todayFor } from "@/lib/today";
import type { TaskRow } from "@/lib/types";

type Tab = "day" | "inbox" | "all";

export default function PlanPage() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const tomorrow = addDays(today, 1);
  const [tab, setTab] = useState<Tab>("day");
  const [tasks, setTasks] = useState<TaskRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ open: boolean; task: TaskRow | null; date: string | null }>({ open: false, task: null, date: today });
  const [dayView, setDayView] = useState(today);
  const [inboxText, setInboxText] = useState("");

  useEffect(() => {
    let cancelled = false;
    loadTasks(app.db, app.userId)
      .then((t) => !cancelled && setTasks(t))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : "Could not load tasks."));
    return () => {
      cancelled = true;
    };
  }, [app.db, app.userId, app.dataVersion]);

  const open = useMemo(() => (tasks ?? []).filter((t) => t.status === "open"), [tasks]);
  const inbox = open.filter((t) => t.planned_date === null);
  const dayTasks = (tasks ?? [])
    .filter((t) => t.planned_date === dayView)
    .sort((a, b) => (a.planned_time ?? "99:99").localeCompare(b.planned_time ?? "99:99"));
  const overloaded = dayTasks.reduce((s, t) => s + (t.status === "open" ? t.estimated_minutes ?? 0 : 0), 0);
  // Free time is the time between wake-up and sleep, as set in onboarding.
  const wake = parseTimeToMinutes(app.profile.wake_time?.slice(0, 5) ?? "07:00") ?? 7 * 60;
  const sleep = parseTimeToMinutes(app.profile.sleep_time?.slice(0, 5) ?? "23:00") ?? 23 * 60;
  const freeMinutes = Math.max(0, sleep - wake);

  if (error)
    return (
      <Screen title="Plan">
        <ErrorBlock title="Tasks could not load" fix={`${error} Check your internet connection, then reload.`} onRetry={() => app.bumpData()} />
      </Screen>
    );
  if (tasks === null)
    return (
      <Screen title="Plan">
        <Loading label="Loading plan…" />
      </Screen>
    );

  const reload = () => app.bumpData();

  const complete = async (t: TaskRow) => {
    const repeatId = await completeTask(app.db, app.userId, t, today);
    reload();
    undo.notify(`Done: ${t.title}`, async () => {
      if (repeatId) await softDeleteTask(app.db, repeatId);
      await reopenTask(app.db, t.id);
      reload();
    });
  };

  const moveTo = async (t: TaskRow, date: string | null) => {
    const before = { planned_date: t.planned_date, mission_date: t.mission_date, move_count: t.move_count };
    if (date === tomorrow) {
      await moveToTomorrow(app.db, t, today);
    } else {
      await updateTask(app.db, t.id, { planned_date: date, mission_date: null });
    }
    reload();
    undo.notify(date ? `Moved to ${formatDate(date)}` : "Moved to Inbox", async () => {
      await updateTask(app.db, t.id, before);
      reload();
    });
  };

  const remove = async (t: TaskRow) => {
    await softDeleteTask(app.db, t.id);
    reload();
    undo.notify("Task deleted", async () => {
      await updateTask(app.db, t.id, { deleted_at: null });
      reload();
    });
  };

  const addInbox = async () => {
    const title = inboxText.trim();
    if (!title) return;
    await createTask(app.db, app.userId, { title, planned_date: null });
    setInboxText("");
    reload();
  };

  const TaskRowView = ({ t }: { t: TaskRow }) => {
    const done = t.status === "done";
    const rule = repeatFromRow(t);
    return (
      <li className="flex items-start gap-3 rounded-xl bg-surface px-3 py-3">
        <input
          type="checkbox"
          aria-label={`Mark done: ${t.title}`}
          className="tap mt-1 h-6 w-6 accent-[var(--accent)]"
          checked={done}
          onChange={() => (done ? reopenTask(app.db, t.id).then(reload) : complete(t))}
        />
        <div className="min-w-0 flex-1">
          <button className="tap w-full text-left" onClick={() => setSheet({ open: true, task: t, date: t.planned_date })}>
            <span className={`block truncate text-[16px] ${done ? "text-muted line-through" : ""}`}>{t.title}</span>
            <span className="block text-sm text-muted tabular">
              {t.planned_time ? `${t.planned_time.slice(0, 5)} · ` : ""}
              {t.estimated_minutes ? `${t.estimated_minutes} min · ` : ""}
              {t.life_area ?? "No area"}
              {rule.kind !== "none" ? ` · ${describeRepeat(rule)}` : ""}
              {t.move_count > 0 ? ` · moved ${t.move_count}×` : ""}
            </span>
          </button>
        </div>
        {!done ? (
          <div className="flex shrink-0 flex-col gap-1">
            <Button variant="ghost" className="px-2 text-[14px]" onClick={() => moveTo(t, tomorrow)}>To tomorrow</Button>
            <Button variant="ghost" className="px-2 text-[14px]" onClick={() => moveTo(t, null)}>To Inbox</Button>
          </div>
        ) : null}
        <Button variant="ghost" className="px-2 text-[14px]" onClick={() => remove(t)} aria-label={`Delete ${t.title}`}>Delete</Button>
      </li>
    );
  };

  return (
    <Screen
      title="Plan"
      actions={
        <button
          type="button"
          onClick={() => setSheet({ open: true, task: null, date: tab === "inbox" ? null : dayView })}
          className="tap inline-flex items-center rounded-full bg-top-active px-4 font-semibold text-top-active-fg"
        >
          + New task
        </button>
      }
    >

      <div role="tablist" aria-label="Plan views" className="flex gap-2">
        {(["day", "inbox", "all"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`tap rounded-full px-4 text-[15px] ${tab === t ? "bg-accent font-semibold text-on-accent" : "bg-surface-2"}`}
          >
            {t === "day" ? "Day" : t === "inbox" ? `Inbox (${inbox.length})` : "All open"}
          </button>
        ))}
      </div>

      {tab === "day" ? (
        <section aria-label="Day view" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <button className="tap rounded-lg px-3 text-muted" onClick={() => setDayView(addDays(dayView, -1))} aria-label="Previous day">‹</button>
            <p className="font-display text-lg font-semibold">{dayView === today ? "Today" : dayView === tomorrow ? "Tomorrow" : formatDate(dayView)}</p>
            <button className="tap rounded-lg px-3 text-muted" onClick={() => setDayView(addDays(dayView, 1))} aria-label="Next day">›</button>
          </div>
          {overloaded > freeMinutes ? (
            <p role="status" className="rounded-xl bg-surface-2 p-3 text-[15px]">
              The estimates add up to {Math.round(overloaded / 60)} h, more than your free time. Consider moving something to tomorrow.
            </p>
          ) : null}
          {dayTasks.length === 0 ? (
            <EmptyBlock title="Nothing planned" text="Add a task for this day, or move one from Inbox." action={<Button variant="primary" onClick={() => setSheet({ open: true, task: null, date: dayView })}>Add a task</Button>} />
          ) : (
            <ul className="flex flex-col gap-2">{dayTasks.map((t) => <TaskRowView key={t.id} t={t} />)}</ul>
          )}
        </section>
      ) : null}

      {tab === "inbox" ? (
        <section aria-label="Inbox" className="flex flex-col gap-3">
          <p className="text-[15px] text-muted">Things with no date yet. Give them a day when you are ready.</p>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void addInbox();
            }}
          >
            <label htmlFor="inbox-add" className="sr-only">Add to Inbox</label>
            <input id="inbox-add" className={inputClass} value={inboxText} onChange={(e) => setInboxText(e.target.value)} placeholder="Add to Inbox" />
            <Button type="submit" variant="primary" disabled={!inboxText.trim()}>Add</Button>
          </form>
          {inbox.length === 0 ? (
            <EmptyBlock title="Inbox is empty" text="Anything without a date lands here." />
          ) : (
            <ul className="flex flex-col gap-2">{inbox.map((t) => <TaskRowView key={t.id} t={t} />)}</ul>
          )}
        </section>
      ) : null}

      {tab === "all" ? (
        <section aria-label="All open tasks" className="flex flex-col gap-3">
          {open.length === 0 ? (
            <EmptyBlock title="No open tasks" text="Add a task and it will show here." action={<Button variant="primary" onClick={() => setSheet({ open: true, task: null, date: null })}>New task</Button>} />
          ) : (
            <ul className="flex flex-col gap-2">{open.map((t) => <TaskRowView key={t.id} t={t} />)}</ul>
          )}
        </section>
      ) : null}

      <TaskSheet
        open={sheet.open}
        task={sheet.task}
        defaultDate={sheet.date}
        today={today}
        onClose={() => setSheet({ open: false, task: null, date: today })}
        onSaved={reload}
      />
    </Screen>
  );
}
