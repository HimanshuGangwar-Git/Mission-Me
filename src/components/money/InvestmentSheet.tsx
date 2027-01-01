"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, Field, Sheet, inputClass, useUndo } from "@/components/ui";
import { createInvestment, updateInvestment, type InvestmentInput } from "@/lib/db/money";
import { INVESTMENT_KIND_LABEL } from "@/lib/finance/labels";
import { parseRupeesToPaise } from "@/lib/money";
import type { InvestmentKind, InvestmentRow } from "@/lib/types";

const KINDS: InvestmentKind[] = ["fixed_deposit", "mutual_fund", "stocks", "ppf", "gold", "other"];

/**
 * Add or edit an investment. The current value is typed in by hand. Mount it only while open:
 * it starts from its props each time it mounts.
 */
export function InvestmentSheet({
  onClose,
  today,
  investment = null,
}: {
  onClose: () => void;
  today: string;
  /** The investment to edit. Leave out or pass null to add a new one. */
  investment?: InvestmentRow | null;
}) {
  const app = useApp();
  const undo = useUndo();
  const [name, setName] = useState(investment?.name ?? "");
  const [kind, setKind] = useState<InvestmentKind>(investment?.kind ?? "mutual_fund");
  const [value, setValue] = useState(investment ? String(investment.current_value_paise / 100) : "");
  const [valueDate, setValueDate] = useState(investment?.value_date ?? today);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 80) return setError("Enter a name, up to 80 letters.");

    const paise = parseRupeesToPaise(value);
    if (paise === null) return setError("Enter the current value in rupees, for example 25000. Enter 0 if it is worth nothing now.");

    if (!/^\d{4}-\d{2}-\d{2}$/.test(valueDate)) return setError("Choose the date of this value.");
    if (valueDate > today) return setError("That date is in the future.");

    const input: InvestmentInput = {
      name: trimmed,
      kind,
      current_value_paise: paise,
      value_date: valueDate,
      archived: investment?.archived ?? false,
    };

    setSaving(true);
    try {
      if (investment) await updateInvestment(app.db, investment.id, input);
      else await createInvestment(app.db, app.userId, input);
      app.bumpData();
      undo.feedback(investment ? "Investment updated" : "Investment saved");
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
      title={investment ? "Edit investment" : "Add an investment"}
      footer={
        <Button variant="primary" block onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          Money you put in is recorded as a transfer from an account. The current value is the number you type in, so update it when it changes.
        </p>

        <Field label="Name">
          {(p) => <input {...p} className={inputClass} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>

        <Field label="Kind">
          {(p) => (
            <select {...p} className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as InvestmentKind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {INVESTMENT_KIND_LABEL[k]}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field label="Current value (₹)">
          {(p) => <input {...p} inputMode="decimal" className={`${inputClass} tabular`} value={value} onChange={(e) => setValue(e.target.value)} />}
        </Field>

        <Field label="Value as of">
          {(p) => (
            <input {...p} type="date" max={today} className={inputClass} value={valueDate} onChange={(e) => setValueDate(e.target.value)} />
          )}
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
