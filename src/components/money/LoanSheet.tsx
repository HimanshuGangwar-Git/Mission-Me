"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, Field, Sheet, inputClass, useUndo } from "@/components/ui";
import { createLoan, createLoanPayment } from "@/lib/db/money";
import type { MoneyData } from "@/lib/finance/view";
import { parseRupeesToPaise } from "@/lib/money";
import type { LoanRow } from "@/lib/types";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Record money you lent out or borrowed. The cash moves through the account you choose:
 * lent money leaves it, borrowed money comes into it. Mount it only while open.
 */
export function LoanSheet({ onClose, data, today }: { onClose: () => void; data: MoneyData; today: string }) {
  const app = useApp();
  const undo = useUndo();
  const accounts = data.accounts.filter((a) => !a.archived);
  const [direction, setDirection] = useState<LoanRow["direction"]>("lent");
  const [person, setPerson] = useState("");
  const [principal, setPrincipal] = useState("");
  const [startDate, setStartDate] = useState(today);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const lent = direction === "lent";

  async function save() {
    setError(null);
    const name = person.trim();
    if (name.length < 1 || name.length > 80) return setError("Enter the name of the person, up to 80 letters.");

    const paise = parseRupeesToPaise(principal);
    if (paise === null || paise <= 0) return setError("Enter the amount in rupees, above zero. For example 5000.");

    if (!DATE_KEY.test(startDate)) return setError("Choose the date the money moved.");
    if (startDate > today) return setError("That date is in the future.");

    if (!accounts.some((a) => a.id === accountId)) return setError("Choose the account first.");

    const noteText = note.trim();
    if (noteText.length > 300) return setError("Keep the note under 300 characters.");

    setSaving(true);
    try {
      await createLoan(app.db, app.userId, {
        direction,
        person: name,
        principal_paise: paise,
        start_date: startDate,
        account_id: accountId,
        note: noteText,
      });
      app.bumpData();
      undo.feedback(lent ? "Loan saved" : "Borrowing saved");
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
      title="New loan or borrowing"
      footer={
        accounts.length === 0 ? null : (
          <Button variant="primary" block onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <div role="group" aria-label="Direction" className="grid grid-cols-2 gap-2">
          <Button variant={lent ? "primary" : "secondary"} aria-pressed={lent} onClick={() => setDirection("lent")} className="px-2 text-[15px]">
            Lent to someone
          </Button>
          <Button
            variant={lent ? "secondary" : "primary"}
            aria-pressed={!lent}
            onClick={() => setDirection("borrowed")}
            className="px-2 text-[15px]"
          >
            Borrowed from someone
          </Button>
        </div>

        {accounts.length === 0 ? (
          <div className="flex flex-col gap-3 rounded-2xl bg-surface-2 p-4">
            <p className="text-[15px]">Add an account first. Lent and borrowed money moves through an account.</p>
            <Link href="/life/money/accounts" className="tap inline-flex items-center justify-center rounded-xl bg-marigold px-4 font-medium text-on-marigold">
              Add an account
            </Link>
          </div>
        ) : null}

        <Field label="Name of the person">
          {(p) => <input {...p} className={inputClass} maxLength={80} value={person} onChange={(e) => setPerson(e.target.value)} />}
        </Field>

        <Field label="Amount (₹)">
          {(p) => (
            <input {...p} inputMode="decimal" className={`${inputClass} tabular`} value={principal} onChange={(e) => setPrincipal(e.target.value)} />
          )}
        </Field>

        <Field label="Date the money moved">
          {(p) => (
            <input {...p} type="date" max={today} className={inputClass} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          )}
        </Field>

        <Field
          label={lent ? "Account it leaves" : "Account it comes into"}
          hint={lent ? "The money leaves this account." : "The money comes into this account."}
        >
          {(p) => (
            <select {...p} className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.last4 ? `${a.name} ••${a.last4}` : a.name}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field label="Note (optional)">
          {(p) => <input {...p} className={inputClass} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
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

/**
 * Record a repayment on one loan. For money lent out, the repayment comes into the account.
 * For money borrowed, the repayment goes out of it. Mount it only while open.
 */
export function RepaymentSheet({
  onClose,
  data,
  today,
  loan,
  outstandingPaise,
  fmt,
}: {
  onClose: () => void;
  data: MoneyData;
  today: string;
  loan: LoanRow;
  /** Still owed on this loan, from the view. */
  outstandingPaise: number;
  fmt: (paise: number) => string;
}) {
  const app = useApp();
  const undo = useUndo();
  const accounts = data.accounts.filter((a) => !a.archived);
  const defaultAccount = accounts.some((a) => a.id === loan.account_id) ? loan.account_id : (accounts[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState(defaultAccount);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const lent = loan.direction === "lent";

  async function save() {
    setError(null);
    const paise = parseRupeesToPaise(amount);
    if (paise === null || paise <= 0) return setError("Enter the amount in rupees, above zero. For example 2000.");

    if (!DATE_KEY.test(date)) return setError("Choose the date of the repayment.");
    if (date > today) return setError("That date is in the future.");

    if (!accounts.some((a) => a.id === accountId)) return setError("Choose the account first.");

    const noteText = note.trim();
    if (noteText.length > 300) return setError("Keep the note under 300 characters.");

    setSaving(true);
    try {
      await createLoanPayment(app.db, app.userId, {
        loan_id: loan.id,
        account_id: accountId,
        amount_paise: paise,
        payment_date: date,
        note: noteText,
      });
      app.bumpData();
      undo.feedback("Repayment saved");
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
      title={lent ? "Money back from them" : "Money paid back"}
      footer={
        <Button variant="primary" block onClick={save} disabled={saving || accounts.length === 0}>
          {saving ? "Saving…" : "Save repayment"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          {lent
            ? "This money comes back to you and goes into the account you choose."
            : "This money goes back to them and comes out of the account you choose."}{" "}
          {lent ? `Still owed to you: ${fmt(outstandingPaise)}.` : `Still to pay back: ${fmt(outstandingPaise)}.`}
        </p>

        <Field label="Amount (₹)">
          {(p) => <input {...p} inputMode="decimal" className={`${inputClass} tabular`} value={amount} onChange={(e) => setAmount(e.target.value)} />}
        </Field>

        <Field label="Date">
          {(p) => <input {...p} type="date" max={today} className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>

        <Field label={lent ? "Account it goes into" : "Account it comes out of"}>
          {(p) => (
            <select {...p} className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.last4 ? `${a.name} ••${a.last4}` : a.name}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field label="Note (optional)">
          {(p) => <input {...p} className={inputClass} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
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
