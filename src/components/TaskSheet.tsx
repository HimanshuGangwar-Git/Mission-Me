"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, Field, Sheet, inputClass, areaClass, useUndo } from "@/components/ui";
import { createTask, repeatFromRow, softDeleteTask, updateTask } from "@/lib/db/data";
import { describeRepeat, type RepeatRule } from "@/lib/repeat";
import type { TaskRow } from "@/lib/types";
import { addDays } from "@/lib/time";

type Props = {
  open: boolean;
  onClose: () => void;
  task: TaskRow | null; // null = create
  defaultDate?: string | null; // null means Inbox
  today: string;
  onSaved?: () => void;
};

type RepeatChoice = "none" | "daily" | "weekly" | "monthly" | "every_days";
type DateMode = "inbox" | "today" | "tomorrow" | "custom";
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function TaskSheet({ open, onClose, task, defaultDate = null, today, onSaved }: Props) {
  return (
    <Sheet open={open} onClose={onClose} title={task ? "Edit task" : "New task"}>
      {/* Mounted only while open, so the form always starts from the task it was opened for. */}
      <TaskForm key={task?.id ?? "new"} task={task} defaultDate={defaultDate} today={today} onClose={onClose} onSaved={onSaved} />
    </Sheet>
  );
}

function dateModeFor(date: string | null, today: string): { mode: DateMode; custom: string } {
  if (!date) return { mode: "inbox", custom: "" };
  if (date === today) return { mode: "today", custom: "" };
  if (date === addDays(today, 1)) return { mode: "tomorrow", custom: "" };
  return { mode: "custom", custom: date };
}

function TaskForm({
  task,
  defaultDate,
  today,
  onClose,
  onSaved,
}: {
  task: TaskRow | null;
  defaultDate: string | null;
  today: string;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const app = useApp();
  const undo = useUndo();
  const initialDate = dateModeFor(task ? task.planned_date : defaultDate, today);
  const initialRepeat = task ? repeatFromRow(task) : ({ kind: "none" } as RepeatRule);

  const [title, setTitle] = useState(task?.title ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [dateMode, setDateMode] = useState<DateMode>(initialDate.mode);
  const [customDate, setCustomDate] = useState(initialDate.custom);
  const [time, setTime] = useState(task?.planned_time ? task.planned_time.slice(0, 5) : "");
  const [estimate, setEstimate] = useState(task?.estimated_minutes ? String(task.estimated_minutes) : "");
  const [lifeArea, setLifeArea] = useState(task?.life_area ?? "");
  const [repeat, setRepeat] = useState<RepeatChoice>(initialRepeat.kind);
  const [repeatDays, setRepeatDays] = useState<number[]>(initialRepeat.kind === "weekly" ? initialRepeat.days : [0]);
  const [repeatDay, setRepeatDay] = useState(String(initialRepeat.kind === "monthly" ? initialRepeat.day : 1));
  const [repeatEvery, setRepeatEvery] = useState(String(initialRepeat.kind === "every_days" ? initialRepeat.interval : 2));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function resolvedDate(): string | null {
    if (dateMode === "inbox") return null;
    if (dateMode === "today") return today;
    if (dateMode === "tomorrow") return addDays(today, 1);
    return customDate || null;
  }

  function resolvedRepeat(): RepeatRule {
    switch (repeat) {
      case "daily":
        return { kind: "daily" };
      case "weekly":
        return { kind: "weekly", days: repeatDays.length ? repeatDays : [0] };
      case "monthly":
        return { kind: "monthly", day: Math.min(31, Math.max(1, Number(repeatDay) || 1)) };
      case "every_days":
        return { kind: "every_days", interval: Math.min(365, Math.max(2, Number(repeatEvery) || 2)) };
      default:
        return { kind: "none" };
    }
  }

  async function save() {
    setError(null);
    if (!title.trim()) return setError("Write the task first.");
    const planned = resolvedDate();
    if (dateMode === "custom" && !planned) return setError("Pick a date, or choose Inbox.");
    const est = estimate ? Number(estimate) : null;
    if (est !== null && (!Number.isInteger(est) || est < 0 || est > 1440)) return setError("Estimate must be whole minutes, up to 1440.");
    if (repeat !== "none" && !planned) return setError("A repeating task needs a date to start from.");

    const rule = resolvedRepeat();
    const payload = {
      title: title.trim(),
      notes: notes.trim(),
      planned_date: planned,
      planned_time: time || null,
      estimated_minutes: est,
      life_area: lifeArea || null,
      repeat_kind: rule.kind,
      repeat_days: rule.kind === "weekly" ? rule.days : [],
      repeat_interval: rule.kind === "every_days" ? rule.interval : null,
      repeat_day: rule.kind === "monthly" ? rule.day : null,
    };

    setBusy(true);
    try {
      if (task) {
        await updateTask(app.db, task.id, payload);
        undo.feedback("Task updated");
      } else {
        await createTask(app.db, app.userId, { ...payload, repeat: rule });
        undo.feedback("Task saved");
      }
      app.bumpData();
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!task) return;
    const id = task.id;
    await softDeleteTask(app.db, id);
    app.bumpData();
    onSaved?.();
    onClose();
    undo.notify("Task deleted", async () => {
      await updateTask(app.db, id, { deleted_at: null });
      app.bumpData();
      onSaved?.();
    });
  }

  const chip = (active: boolean) => `tap rounded-full px-4 text-[15px] ${active ? "bg-accent font-semibold text-on-accent" : "bg-surface-2"}`;

  return (
    <div className="flex flex-col gap-4">
      <Field label="Title" error={error?.includes("first") ? error : null}>
        {(p) => <input {...p} className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />}
      </Field>

      <div role="group" aria-label="When" className="flex flex-col gap-2">
        <span className="text-[15px] font-medium">When</span>
        <div className="flex flex-wrap gap-2">
          {(["inbox", "today", "tomorrow", "custom"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={dateMode === m} onClick={() => setDateMode(m)} className={chip(dateMode === m)}>
              {m === "inbox" ? "Inbox (no date)" : m === "today" ? "Today" : m === "tomorrow" ? "Tomorrow" : "Pick a date"}
            </button>
          ))}
        </div>
        {dateMode === "custom" ? (
          <input aria-label="Date" type="date" className={inputClass} value={customDate} onChange={(e) => setCustomDate(e.target.value)} />
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Time">{(p) => <input {...p} type="time" className={inputClass} value={time} onChange={(e) => setTime(e.target.value)} />}</Field>
        <Field label="Estimate (min)">
          {(p) => <input {...p} inputMode="numeric" className={`${inputClass} tabular`} value={estimate} onChange={(e) => setEstimate(e.target.value)} />}
        </Field>
      </div>

      <Field label="Life area">
        {(p) => (
          <select {...p} className={inputClass} value={lifeArea} onChange={(e) => setLifeArea(e.target.value)}>
            <option value="">None</option>
            {app.profile.life_areas.map((a) => <option key={a}>{a}</option>)}
          </select>
        )}
      </Field>

      <Field label="Repeats">
        {(p) => (
          <select {...p} className={inputClass} value={repeat} onChange={(e) => setRepeat(e.target.value as RepeatChoice)}>
            <option value="none">Does not repeat</option>
            <option value="daily">Every day</option>
            <option value="weekly">On certain weekdays</option>
            <option value="monthly">Monthly on a day</option>
            <option value="every_days">Every few days</option>
          </select>
        )}
      </Field>
      {repeat === "weekly" ? (
        <div role="group" aria-label="Weekdays" className="flex flex-wrap gap-2">
          {DAY_NAMES.map((name, i) => (
            <button
              key={name}
              type="button"
              aria-pressed={repeatDays.includes(i)}
              onClick={() => setRepeatDays((days) => (days.includes(i) ? days.filter((d) => d !== i) : [...days, i].sort()))}
              className={chip(repeatDays.includes(i))}
            >
              {name}
            </button>
          ))}
        </div>
      ) : null}
      {repeat === "monthly" ? (
        <Field label="Day of month" hint="Months shorter than this use their last day.">
          {(p) => <input {...p} inputMode="numeric" className={`${inputClass} tabular`} value={repeatDay} onChange={(e) => setRepeatDay(e.target.value)} />}
        </Field>
      ) : null}
      {repeat === "every_days" ? (
        <Field label="Every how many days?">
          {(p) => <input {...p} inputMode="numeric" className={`${inputClass} tabular`} value={repeatEvery} onChange={(e) => setRepeatEvery(e.target.value)} />}
        </Field>
      ) : null}
      {repeat !== "none" ? <p className="text-sm text-muted">{describeRepeat(resolvedRepeat())}</p> : null}

      <Field label="Notes">
        {(p) => <textarea {...p} rows={3} className={areaClass} value={notes} onChange={(e) => setNotes(e.target.value)} />}
      </Field>
      {error && !error.includes("first") ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

      <div className="sticky bottom-0 flex flex-col gap-2 bg-surface pt-2">
        <Button variant="primary" block onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save task"}
        </Button>
        {task ? (
          <Button variant="danger" block onClick={remove}>
            Delete task
          </Button>
        ) : null}
      </div>
    </div>
  );
}
