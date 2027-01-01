"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, Field, Sheet, inputClass, useUndo } from "@/components/ui";
import { addMoney, newId, updateMoney, type NewMoney } from "@/lib/db/data";
import { removeReceipt, uploadReceipt } from "@/lib/db/money";
import { MONEY_CATEGORIES, PAYMENT_MODES } from "@/lib/finance/labels";
import type { MoneyData } from "@/lib/finance/view";
import { parseRupeesToPaise } from "@/lib/money";
import type { MoneyEntryRow } from "@/lib/types";
import { ReceiptField } from "./ReceiptField";

export type EntryStart = {
  kind?: "expense" | "income";
  amountPaise?: number;
  category?: string;
  note?: string;
  accountId?: string | null;
  /** Pays this bill, EMI or subscription. Sets the category and suggests the amount. */
  obligationId?: string | null;
};

type Draft = {
  kind: "expense" | "income";
  amount: string;
  date: string;
  accountId: string;
  obligationId: string;
  category: string;
  payment: string;
  note: string;
};

function accountLabel(a: { name: string; last4: string | null }): string {
  return a.last4 ? `${a.name} ••${a.last4}` : a.name;
}

/**
 * Add or edit one money entry. Mount it only while it is open: it starts from its props each time it mounts.
 * A receipt photo is uploaded after the entry is saved, so a cancelled entry leaves no file behind.
 */
export function EntrySheet({
  onClose,
  data,
  today,
  entry,
  start,
}: {
  onClose: () => void;
  data: MoneyData;
  today: string;
  /** The row to edit. Leave out to add a new one. */
  entry?: MoneyEntryRow | null;
  /** Starting values for a new entry, such as the bill being paid. */
  start?: EntryStart;
}) {
  const app = useApp();
  const undo = useUndo();
  // One id for the whole sheet, so a retry after a failed photo upload updates the same row.
  const [entryId] = useState(() => entry?.id ?? newId());
  const [created, setCreated] = useState(entry !== null && entry !== undefined);
  const oldPath = entry?.receipt_path ?? null;

  const [draft, setDraft] = useState<Draft>(() => {
    const firstAccount = data.accounts.find((a) => !a.archived)?.id ?? "";
    return {
      kind: entry ? (entry.kind === "income" ? "income" : "expense") : (start?.kind ?? "expense"),
      amount: entry ? String(entry.amount_paise / 100) : start?.amountPaise ? String(start.amountPaise / 100) : "",
      date: entry ? entry.entry_date : today,
      accountId: entry ? (entry.account_id ?? "") : (start?.accountId ?? firstAccount),
      obligationId: entry ? (entry.obligation_id ?? "") : (start?.obligationId ?? ""),
      category: entry ? entry.category : (start?.category ?? "Food"),
      payment: entry?.payment_mode ?? "",
      note: entry ? entry.note : (start?.note ?? ""),
    };
  });
  const [photo, setPhoto] = useState<File | null>(null);
  const [removeOld, setRemoveOld] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const isIncome = draft.kind === "income";

  // Archived accounts and bills stay in the list only when this entry already uses them.
  const accountChoices = data.accounts.filter((a) => !a.archived || a.id === draft.accountId);
  const billChoices = data.obligations.filter((o) => !o.archived || o.id === draft.obligationId);
  const categoryOptions = Array.from(new Set([...MONEY_CATEGORIES, draft.category]));

  function pickBill(id: string) {
    const bill = data.obligations.find((o) => o.id === id);
    setDraft((d) => ({
      ...d,
      obligationId: id,
      category: bill ? bill.category : d.category,
      amount: d.amount || (bill ? String(bill.amount_paise / 100) : ""),
      note: d.note || (bill ? bill.name : ""),
    }));
  }

  async function save() {
    setError(null);
    const paise = parseRupeesToPaise(draft.amount);
    if (paise === null || paise <= 0) return setError("Enter the amount in rupees, for example 250.");
    if (!draft.date) return setError("Choose a date.");
    if (draft.date > today) return setError("That date is in the future.");

    const patch: NewMoney = {
      kind: draft.kind,
      entry_date: draft.date,
      amount_paise: paise,
      category: isIncome ? "Income" : draft.category,
      payment_mode: isIncome ? null : draft.payment || null,
      note: draft.note.trim(),
      account_id: draft.accountId || null,
      obligation_id: !isIncome && draft.obligationId ? draft.obligationId : null,
    };

    setSaving(true);
    try {
      if (created) {
        await updateMoney(app.db, entryId, patch);
      } else {
        await addMoney(app.db, app.userId, patch, entryId);
        setCreated(true);
      }
      if (photo) {
        const path = await uploadReceipt(app.db, app.userId, entryId, photo);
        await updateMoney(app.db, entryId, { receipt_path: path });
        if (oldPath) await removeReceipt(app.db, oldPath).catch(() => undefined);
      } else if (removeOld && oldPath) {
        await updateMoney(app.db, entryId, { receipt_path: null });
        await removeReceipt(app.db, oldPath).catch(() => undefined);
      }
      app.bumpData();
      undo.feedback(entry ? "Entry updated" : isIncome ? "Income saved" : "Expense saved");
      onClose();
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? `${e.message} ${created ? "The entry was saved, but not everything. Save again to finish." : "Nothing was saved. Try again."}`
          : "Could not save. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={entry ? "Edit entry" : isIncome ? "Add income" : "Add expense"}
      footer={
        <Button variant="primary" block onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {entry ? null : (
          <div role="group" aria-label="Type of entry" className="grid grid-cols-2 gap-2">
            <Button variant={isIncome ? "secondary" : "primary"} aria-pressed={!isIncome} onClick={() => set("kind", "expense")}>
              Expense
            </Button>
            <Button variant={isIncome ? "primary" : "secondary"} aria-pressed={isIncome} onClick={() => set("kind", "income")}>
              Income
            </Button>
          </div>
        )}

        <Field label="Amount (₹)">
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

        <Field label="Date">
          {(p) => <input {...p} type="date" max={today} className={inputClass} value={draft.date} onChange={(e) => set("date", e.target.value)} />}
        </Field>

        <Field label={isIncome ? "Into account" : "From account"} hint="Without an account, this is not in any balance.">
          {(p) => (
            <select {...p} className={inputClass} value={draft.accountId} onChange={(e) => set("accountId", e.target.value)}>
              <option value="">Not chosen</option>
              {accountChoices.map((a) => (
                <option key={a.id} value={a.id}>
                  {accountLabel(a)}
                </option>
              ))}
            </select>
          )}
        </Field>

        {isIncome ? null : (
          <>
            <Field label="Pays a bill" hint="Choose a bill, EMI or subscription if this payment is for one.">
              {(p) => (
                <select {...p} className={inputClass} value={draft.obligationId} onChange={(e) => (e.target.value ? pickBill(e.target.value) : set("obligationId", ""))}>
                  <option value="">Not a bill</option>
                  {billChoices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Category">
                {(p) => (
                  <select {...p} className={inputClass} value={draft.category} onChange={(e) => set("category", e.target.value)}>
                    {categoryOptions.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Payment">
                {(p) => (
                  <select {...p} className={inputClass} value={draft.payment} onChange={(e) => set("payment", e.target.value)}>
                    <option value="">Not set</option>
                    {PAYMENT_MODES.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
          </>
        )}

        <Field label="Note">
          {(p) => <input {...p} className={inputClass} value={draft.note} onChange={(e) => set("note", e.target.value)} />}
        </Field>

        <ReceiptField
          path={removeOld ? null : oldPath}
          pendingName={photo?.name ?? null}
          onPick={(file) => {
            setPhoto(file);
            setRemoveOld(false);
          }}
          onRemove={() => {
            setPhoto(null);
            setRemoveOld(true);
          }}
        />

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}
