"use client";

import { useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, Field, Sheet, inputClass, useUndo } from "@/components/ui";
import { parseQuickAdd, type QuickAddDraft, type QuickAddType } from "@/lib/quickAdd";
import { parseRupeesToPaise, formatINR } from "@/lib/money";
import { enqueue, flushQueue, type QueueTable } from "@/lib/offlineQueue";
import { newId } from "@/lib/db/data";
import { todayFor, isModuleOn } from "@/lib/today";
import { formatDate } from "@/lib/time";

const TYPES: Array<{ type: Exclude<QuickAddType, "unsure">; label: string }> = [
  { type: "expense", label: "Expense" },
  { type: "task", label: "Task" },
  { type: "work", label: "Work" },
  { type: "workout", label: "Workout" },
  { type: "water", label: "Water" },
  { type: "idea", label: "Idea" },
];

const CATEGORIES = ["Food", "Transport", "Shopping", "Bills", "Health", "Fun", "Other"];
const PAYMENTS = ["UPI", "Cash", "Card", "Bank", "Wallet"];

type Fields = {
  title: string;
  amountRupees: string;
  category: string;
  paymentMode: string;
  dueDate: string;
  dueTime: string;
  minutes: string;
  waterMl: string;
};

function fieldsFrom(d: QuickAddDraft): Fields {
  return {
    title: d.title,
    amountRupees: d.amountPaise !== undefined ? String(d.amountPaise / 100) : "",
    category: d.category ?? "Other",
    paymentMode: d.paymentMode ?? "",
    dueDate: d.dueDate ?? "",
    dueTime: d.dueTime ?? "",
    minutes: d.minutes !== undefined ? String(d.minutes) : "",
    waterMl: d.waterMl !== undefined ? String(d.waterMl) : "",
  };
}

/** The sheet itself. The form is mounted only while open, so each opening starts clean. */
export function QuickAddSheet() {
  const app = useApp();
  return (
    <Sheet open={app.quickAddOpen} onClose={app.closeQuickAdd} title="Quick Add">
      <QuickAddForm />
    </Sheet>
  );
}

function QuickAddForm() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const [text, setText] = useState("");
  // Changes the user makes on top of what the parser suggested. Cleared whenever the text changes.
  const [overrides, setOverrides] = useState<Partial<Fields> & { type?: QuickAddType }>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const draft = useMemo(() => parseQuickAdd(text, today), [text, today]);
  const edited: Fields | null = text.trim() ? { ...fieldsFrom(draft), ...overrides } : null;
  const type: QuickAddType = text.trim() ? (overrides.type ?? draft.type) : "unsure";

  const setField = (patch: Partial<Fields>) => setOverrides((o) => ({ ...o, ...patch }));

  const moneyOn = isModuleOn(app.profile, "money");
  const healthOn = isModuleOn(app.profile, "health");
  const workOn = isModuleOn(app.profile, "work");
  const available = TYPES.filter((t) =>
    t.type === "expense" ? moneyOn : t.type === "water" || t.type === "workout" ? healthOn : t.type === "work" ? workOn : true,
  );

  async function save() {
    if (!edited || type === "unsure") return;
    setError(null);
    const title = edited.title.trim();
    const id = newId();
    let table: QueueTable;
    let row: Record<string, unknown> & { id: string };
    let confirmation: string;

    if (type === "expense") {
      const paise = parseRupeesToPaise(edited.amountRupees);
      if (paise === null || paise <= 0) return setError("Enter the amount in rupees, for example 250.");
      table = "money_entries";
      row = {
        id, user_id: app.userId, entry_date: today, kind: "expense", amount_paise: paise,
        category: edited.category || "Other", payment_mode: edited.paymentMode || null, note: title,
      };
      confirmation = `Saved ${formatINR(paise)} for ${title || "expense"}`;
    } else if (type === "task" || type === "idea") {
      if (!title) return setError("Write what the task is.");
      const isIdea = type === "idea";
      table = "tasks";
      row = {
        id, user_id: app.userId,
        title: isIdea ? `Idea: ${title}` : title,
        planned_date: isIdea ? null : edited.dueDate || null,
        planned_time: isIdea ? null : edited.dueTime || null,
        life_area: isIdea ? "Content" : null,
        status: "open", repeat_kind: "none", repeat_days: [],
      };
      confirmation = isIdea ? "Idea saved in Inbox" : edited.dueDate ? `Task planned for ${formatDate(edited.dueDate)}` : "Task saved in Inbox";
    } else if (type === "work") {
      if (!title) return setError("Say what you worked on.");
      const minutes = edited.minutes ? Number(edited.minutes) : null;
      if (minutes !== null && (!Number.isInteger(minutes) || minutes < 0)) return setError("Time must be whole minutes.");
      table = "work_logs";
      row = { id, user_id: app.userId, log_date: today, what: title, minutes, project: "", result: "", source: "manual" };
      confirmation = minutes ? `Work logged: ${minutes} min` : "Work logged";
    } else if (type === "workout") {
      const minutes = edited.minutes ? Number(edited.minutes) : null;
      if (minutes !== null && (!Number.isInteger(minutes) || minutes < 0)) return setError("Minutes must be a whole number.");
      table = "health_logs";
      row = { id, user_id: app.userId, log_date: today, kind: "workout", value: minutes, title: title || "Workout" };
      confirmation = minutes ? `Workout logged: ${minutes} min` : "Workout logged";
    } else {
      const ml = Number(edited.waterMl);
      if (!Number.isInteger(ml) || ml <= 0) return setError("Water is in millilitres, for example 500.");
      table = "health_logs";
      row = { id, user_id: app.userId, log_date: today, kind: "water", value: ml, title: "" };
      confirmation = `Water logged: ${ml} ml`;
    }

    setSaving(true);
    // Every write is queued on the phone first, then sent. The upsert on the id means no duplicates.
    enqueue({ id, table, row });
    app.closeQuickAdd();
    try {
      const result = await flushQueue(app.db);
      app.bumpData();
      if (result.rejected.length > 0) undo.feedback("The server did not accept one entry. Check it in its screen.");
      else undo.feedback(confirmation);
    } catch {
      undo.feedback("Saved on this phone. It will sync when you are back online.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Field label="What happened, or what to do?" hint='Try "lunch 250 upi", "call bank tomorrow 11am", "ran 4 km".'>
        {(props) => (
          <input
            {...props}
            className={inputClass}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOverrides({});
              setError(null);
            }}
            autoFocus
            autoComplete="off"
            enterKeyHint="done"
          />
        )}
      </Field>

      {edited ? (
        <>
          <div role="group" aria-label="Type" className="flex flex-wrap gap-2">
            {available.map((t) => (
              <button
                key={t.type}
                type="button"
                aria-pressed={type === t.type}
                onClick={() => setOverrides((o) => ({ ...o, type: t.type }))}
                className={`tap rounded-full px-4 text-[15px] ${type === t.type ? "bg-accent font-semibold text-on-accent" : "bg-surface-2"}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {type === "unsure" ? <p className="text-[15px] text-muted">Not sure what this is. Pick a type above.</p> : null}

          {type !== "unsure" ? (
            <Field label={type === "expense" ? "What was it for?" : type === "water" ? "Note" : "Title"}>
              {(props) => <input {...props} className={inputClass} value={edited.title} onChange={(e) => setField({ title: e.target.value })} />}
            </Field>
          ) : null}

          {type === "expense" ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount (₹)">
                {(props) => (
                  <input {...props} inputMode="decimal" className={`${inputClass} tabular`} value={edited.amountRupees} onChange={(e) => setField({ amountRupees: e.target.value })} />
                )}
              </Field>
              <Field label="Category">
                {(props) => (
                  <select {...props} className={inputClass} value={edited.category} onChange={(e) => setField({ category: e.target.value })}>
                    {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                )}
              </Field>
              <Field label="Payment">
                {(props) => (
                  <select {...props} className={inputClass} value={edited.paymentMode} onChange={(e) => setField({ paymentMode: e.target.value })}>
                    <option value="">Not set</option>
                    {PAYMENTS.map((p) => <option key={p}>{p}</option>)}
                  </select>
                )}
              </Field>
            </div>
          ) : null}

          {type === "task" ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date" hint="Leave empty to save in Inbox.">
                {(props) => <input {...props} type="date" className={inputClass} value={edited.dueDate} onChange={(e) => setField({ dueDate: e.target.value })} />}
              </Field>
              <Field label="Time">
                {(props) => <input {...props} type="time" className={inputClass} value={edited.dueTime} onChange={(e) => setField({ dueTime: e.target.value })} />}
              </Field>
            </div>
          ) : null}

          {type === "work" || type === "workout" ? (
            <Field label="Minutes" hint="Leave empty if you do not know.">
              {(props) => <input {...props} inputMode="numeric" className={`${inputClass} tabular`} value={edited.minutes} onChange={(e) => setField({ minutes: e.target.value })} />}
            </Field>
          ) : null}

          {type === "water" ? (
            <Field label="Millilitres">
              {(props) => <input {...props} inputMode="numeric" className={`${inputClass} tabular`} value={edited.waterMl} onChange={(e) => setField({ waterMl: e.target.value })} />}
            </Field>
          ) : null}

          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        </>
      ) : null}

      <div className="sticky bottom-0 flex flex-col gap-2 bg-surface pt-2">
        <Button variant="primary" block onClick={save} disabled={!edited || type === "unsure" || saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}

