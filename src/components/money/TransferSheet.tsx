"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, Field, Sheet, inputClass, useUndo } from "@/components/ui";
import { createTransfer } from "@/lib/db/money";
import type { MoneyData, MoneyView } from "@/lib/finance/view";
import { validateTransfer, type PotRef } from "@/lib/finance/transfers";
import { parseRupeesToPaise } from "@/lib/money";

type PotKey = `${PotRef["kind"]}:${string}`;

function keyOf(p: PotRef | null): string {
  return p ? `${p.kind}:${p.id}` : "";
}

function refOf(key: string): PotRef | null {
  const cut = key.indexOf(":");
  if (cut <= 0) return null;
  const kind = key.slice(0, cut);
  const id = key.slice(cut + 1);
  if (!id) return null;
  if (kind === "account" || kind === "goal" || kind === "investment") return { kind, id };
  return null;
}

/**
 * Moves money between two of your own places: accounts, savings goals or investments.
 * A transfer is never income or expense, so it never changes the month's spending.
 * Mount it only while it is open: it starts from its props each time it mounts.
 */
export function TransferSheet({
  onClose,
  data,
  view,
  today,
  from = null,
  to = null,
}: {
  onClose: () => void;
  data: MoneyData;
  view: MoneyView;
  today: string;
  from?: PotRef | null;
  to?: PotRef | null;
}) {
  const app = useApp();
  const undo = useUndo();
  const [fromKey, setFromKey] = useState<string>(keyOf(from));
  const [toKey, setToKey] = useState<string>(keyOf(to));
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeAccounts = data.accounts.filter((a) => !a.archived);
  const activeGoals = data.goals.filter((g) => !g.archived);
  const activeInvestments = data.investments.filter((i) => !i.archived);

  async function save() {
    setError(null);
    const fromRef = refOf(fromKey);
    const toRef = refOf(toKey);
    const paise = parseRupeesToPaise(amount);
    if (paise === null) return setError("Enter the amount in rupees, for example 2500.");

    const held =
      fromRef?.kind === "goal"
        ? (view.ledger.goalSaved.get(fromRef.id) ?? 0)
        : fromRef?.kind === "investment"
          ? (view.ledger.investmentInvested.get(fromRef.id) ?? 0)
          : undefined;

    const problem = validateTransfer({
      from: fromRef,
      to: toRef,
      amountPaise: paise,
      date,
      today,
      fromHeldPaise: held,
    });
    if (problem) return setError(problem);
    if (!fromRef || !toRef) return setError("Choose where the money comes from and where it goes.");

    setSaving(true);
    try {
      await createTransfer(app.db, app.userId, { from: fromRef, to: toRef, amount_paise: paise, transfer_date: date, note: note.trim() });
      app.bumpData();
      undo.feedback("Transfer saved");
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message ? `${e.message} Nothing was moved. Try again.` : "Could not save the transfer. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Move money"
      footer={
        <Button variant="primary" block onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Move money"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">A transfer moves money between your own places. It is not spending or income.</p>

        <Field label="From">
          {(p) => (
            <select {...p} className={inputClass} value={fromKey} onChange={(e) => setFromKey(e.target.value as PotKey | "")}>
              <option value="">Choose</option>
              <optgroup label="Accounts">
                {activeAccounts.map((a) => (
                  <option key={a.id} value={`account:${a.id}`}>
                    {a.last4 ? `${a.name} ••${a.last4}` : a.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Savings goals">
                {activeGoals.map((g) => (
                  <option key={g.id} value={`goal:${g.id}`}>
                    {g.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Investments">
                {activeInvestments.map((i) => (
                  <option key={i.id} value={`investment:${i.id}`}>
                    {i.name}
                  </option>
                ))}
              </optgroup>
            </select>
          )}
        </Field>

        <Field label="To">
          {(p) => (
            <select {...p} className={inputClass} value={toKey} onChange={(e) => setToKey(e.target.value as PotKey | "")}>
              <option value="">Choose</option>
              <optgroup label="Accounts">
                {activeAccounts.map((a) => (
                  <option key={a.id} value={`account:${a.id}`}>
                    {a.last4 ? `${a.name} ••${a.last4}` : a.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Savings goals">
                {activeGoals.map((g) => (
                  <option key={g.id} value={`goal:${g.id}`}>
                    {g.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Investments">
                {activeInvestments.map((i) => (
                  <option key={i.id} value={`investment:${i.id}`}>
                    {i.name}
                  </option>
                ))}
              </optgroup>
            </select>
          )}
        </Field>

        <Field label="Amount (₹)">
          {(p) => <input {...p} inputMode="decimal" className={`${inputClass} tabular`} value={amount} onChange={(e) => setAmount(e.target.value)} />}
        </Field>

        <Field label="Date">
          {(p) => <input {...p} type="date" max={today} className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>

        <Field label="Note">
          {(p) => <input {...p} className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />}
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
