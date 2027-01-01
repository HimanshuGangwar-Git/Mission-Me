"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, Field, Sheet, inputClass, useUndo } from "@/components/ui";
import { createGoal, updateGoal, type GoalInput } from "@/lib/db/money";
import { parseRupeesToPaise } from "@/lib/money";
import type { SavingsGoalRow } from "@/lib/types";

/** Add or edit a savings goal. Mount it only while open: it starts from its props each time it mounts. */
export function GoalSheet({
  onClose,
  today,
  goal = null,
}: {
  onClose: () => void;
  today: string;
  /** The goal to edit. Leave out or pass null to start a new one. */
  goal?: SavingsGoalRow | null;
}) {
  const app = useApp();
  const undo = useUndo();
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? String(goal.target_paise / 100) : "");
  const [targetDate, setTargetDate] = useState(goal?.target_date ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 80) return setError("Enter a name, up to 80 letters.");

    const paise = parseRupeesToPaise(target);
    if (paise === null || paise <= 0) return setError("Enter the target in rupees, above zero. For example 50000.");

    if (targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return setError("Enter a valid target date.");
    // An old date is only a problem when it is the date being set now, so editing an old goal still works.
    if (targetDate && targetDate < today && targetDate !== goal?.target_date) {
      return setError("The target date is in the past. Choose a date from today on, or leave it empty.");
    }

    const input: GoalInput = {
      name: trimmed,
      target_paise: paise,
      target_date: targetDate || null,
      archived: goal?.archived ?? false,
    };

    setSaving(true);
    try {
      if (goal) await updateGoal(app.db, goal.id, input);
      else await createGoal(app.db, app.userId, input);
      app.bumpData();
      undo.feedback(goal ? "Goal updated" : "Goal saved");
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Could not save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={goal ? "Edit goal" : "New savings goal"}
      footer={
        <Button variant="primary" block onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Goal">
          {(p) => <input {...p} className={inputClass} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>

        <Field label="Target (₹)">
          {(p) => (
            <input {...p} inputMode="decimal" className={`${inputClass} tabular`} value={target} onChange={(e) => setTarget(e.target.value)} />
          )}
        </Field>

        <Field label="Target date (optional)" hint="Leave empty if there is no date. The monthly amount is worked out from it.">
          {(p) => <input {...p} type="date" className={inputClass} value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />}
        </Field>

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}
