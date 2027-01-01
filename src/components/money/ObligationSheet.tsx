"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, Field, Sheet, inputClass, useUndo } from "@/components/ui";
import { createObligation, updateObligation, type ObligationInput } from "@/lib/db/money";
import { FREQUENCY_LABEL, MONEY_CATEGORIES, OBLIGATION_KIND_LABEL } from "@/lib/finance/labels";
import { parseRupeesToPaise } from "@/lib/money";
import type { ObligationFrequency, ObligationKind, ObligationRow } from "@/lib/types";

const KINDS: ObligationKind[] = ["bill", "emi", "subscription"];
const FREQUENCIES: ObligationFrequency[] = ["monthly", "quarterly", "yearly"];
const EMI_FIRST_MONTH_HINT = "Earlier payments of an EMI are counted as paid, so set the first month to the EMI's first payment.";

type Draft = {
  kind: ObligationKind;
  name: string;
  amount: string;
  frequency: ObligationFrequency;
  dueDay: string;
  /** "YYYY-MM", from a month input. */
  startMonth: string;
  installments: string;
  category: string;
  note: string;
};

/**
 * Add or edit a bill, EMI or subscription. Mount it only while open: it starts from its props each time it mounts.
 * Archiving is done from the Bills screen, not here.
 */
export function ObligationSheet({
  onClose,
  today,
  obligation = null,
}: {
  onClose: () => void;
  today: string;
  /** The bill to edit. Leave out or pass null to add a new one. */
  obligation?: ObligationRow | null;
}) {
  const app = useApp();
  const undo = useUndo();
  const [draft, setDraft] = useState<Draft>(() => ({
    kind: obligation?.kind ?? "bill",
    name: obligation?.name ?? "",
    amount: obligation ? String(obligation.amount_paise / 100) : "",
    frequency: obligation?.frequency ?? "monthly",
    dueDay: obligation ? String(obligation.due_day) : "",
    startMonth: obligation ? obligation.start_month.slice(0, 7) : today.slice(0, 7),
    installments: typeof obligation?.installments === "number" ? String(obligation.installments) : "",
    category: obligation?.category ?? "Bills",
    note: obligation?.note ?? "",
  }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const isEmi = draft.kind === "emi";
  const categories = Array.from(new Set<string>([...MONEY_CATEGORIES, draft.category]));

  async function save() {
    setError(null);
    const name = draft.name.trim();
    if (name.length < 1 || name.length > 80) return setError("Enter a name, up to 80 letters.");

    const amount = parseRupeesToPaise(draft.amount);
    if (amount === null || amount <= 0) return setError("Enter the amount in rupees, for example 1500.");

    const dueDay = Number(draft.dueDay);
    if (!/^\d{1,2}$/.test(draft.dueDay) || dueDay < 1 || dueDay > 31) return setError("Enter a due day from 1 to 31.");

    if (!/^\d{4}-\d{2}$/.test(draft.startMonth)) return setError("Choose the first month this is due.");

    let installments: number | null = null;
    const count = draft.installments.trim();
    if (isEmi && count !== "") {
      const n = Number(count);
      if (!/^\d+$/.test(count) || n < 1 || n > 600) {
        return setError("Enter the number of payments from 1 to 600, or leave it empty for no end date.");
      }
      installments = n;
    }

    const note = draft.note.trim();
    if (note.length > 300) return setError("Keep the note under 300 characters.");

    const input: ObligationInput = {
      name,
      kind: draft.kind,
      amount_paise: amount,
      frequency: draft.frequency,
      due_day: dueDay,
      start_month: `${draft.startMonth}-01`,
      installments,
      category: draft.category,
      note,
      archived: obligation?.archived ?? false,
    };

    setSaving(true);
    try {
      if (obligation) await updateObligation(app.db, obligation.id, input);
      else await createObligation(app.db, app.userId, input);
      app.bumpData();
      undo.feedback(obligation ? "Bill updated" : "Bill saved");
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
      title={obligation ? "Edit bill" : "Add a bill, EMI or subscription"}
      footer={
        <Button variant="primary" block onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div role="group" aria-label="Kind" className="grid grid-cols-3 gap-2">
          {KINDS.map((k) => (
            <Button
              key={k}
              variant={draft.kind === k ? "primary" : "secondary"}
              aria-pressed={draft.kind === k}
              className="px-2 text-[15px]"
              onClick={() => set("kind", k)}
            >
              {OBLIGATION_KIND_LABEL[k]}
            </Button>
          ))}
        </div>

        <Field label="Name">
          {(p) => (
            <input {...p} className={inputClass} maxLength={80} value={draft.name} onChange={(e) => set("name", e.target.value)} />
          )}
        </Field>

        <Field label="Amount each time (₹)">
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              className={`${inputClass} tabular`}
              value={draft.amount}
              onChange={(e) => set("amount", e.target.value)}
            />
          )}
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="How often">
            {(p) => (
              <select {...p} className={inputClass} value={draft.frequency} onChange={(e) => set("frequency", e.target.value as ObligationFrequency)}>
                {FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {FREQUENCY_LABEL[f]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Due day" hint="1 to 31">
            {(p) => (
              <input
                {...p}
                inputMode="numeric"
                className={`${inputClass} tabular`}
                value={draft.dueDay}
                onChange={(e) => set("dueDay", e.target.value)}
              />
            )}
          </Field>
        </div>

        <Field label="First month" hint={isEmi ? EMI_FIRST_MONTH_HINT : "The first month this is due."}>
          {(p) => <input {...p} type="month" className={inputClass} value={draft.startMonth} onChange={(e) => set("startMonth", e.target.value)} />}
        </Field>

        {isEmi ? (
          <Field label="Number of payments" hint="Leave empty if there is no end date.">
            {(p) => (
              <input
                {...p}
                inputMode="numeric"
                className={`${inputClass} tabular`}
                value={draft.installments}
                onChange={(e) => set("installments", e.target.value)}
              />
            )}
          </Field>
        ) : null}

        <Field label="Category">
          {(p) => (
            <select {...p} className={inputClass} value={draft.category} onChange={(e) => set("category", e.target.value)}>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          )}
        </Field>

        <Field label="Note">
          {(p) => <input {...p} className={inputClass} maxLength={300} value={draft.note} onChange={(e) => set("note", e.target.value)} />}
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
