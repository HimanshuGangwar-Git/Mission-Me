"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { LoanSheet, RepaymentSheet } from "@/components/money/LoanSheet";
import { MoneyScreen, type MoneyContext } from "@/components/money/MoneyScreen";
import { Button, EmptyBlock, useUndo } from "@/components/ui";
import { setLoanDeleted, setLoanPaymentDeleted } from "@/lib/db/money";
import { formatDate } from "@/lib/time";
import type { LoanPaymentRow, LoanRow } from "@/lib/types";

type LoanItem = MoneyContext["view"]["loans"][number];

export default function LendingPage() {
  return <MoneyScreen title="Lent & borrowed">{(ctx) => <LendingView ctx={ctx} />}</MoneyScreen>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display tabular text-2xl font-semibold">{value}</p>
    </div>
  );
}

function LendingView({ ctx }: { ctx: MoneyContext }) {
  const app = useApp();
  const undo = useUndo();
  const { data, view, fmt, today } = ctx;
  const [creating, setCreating] = useState(false);
  const [repaying, setRepaying] = useState<LoanItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const accountName = (id: string) => data.accounts.find((a) => a.id === id)?.name ?? "Account";

  function repaymentsOf(loan: LoanRow): LoanPaymentRow[] {
    return data.loanPayments
      .filter((p) => p.loan_id === loan.id && p.deleted_at === null)
      .sort((a, b) => b.payment_date.localeCompare(a.payment_date) || b.created_at.localeCompare(a.created_at));
  }

  async function removeLoan(loan: LoanRow) {
    setNotice(null);
    try {
      await setLoanDeleted(app.db, loan.id, true);
      app.bumpData();
      undo.notify("Loan deleted", async () => {
        await setLoanDeleted(app.db, loan.id, false);
        app.bumpData();
      });
    } catch (e) {
      setNotice(e instanceof Error && e.message ? e.message : "Could not delete this loan. Try again.");
    }
  }

  async function removeRepayment(p: LoanPaymentRow) {
    setNotice(null);
    try {
      await setLoanPaymentDeleted(app.db, p.id, true);
      app.bumpData();
      undo.notify("Repayment deleted", async () => {
        await setLoanPaymentDeleted(app.db, p.id, false);
        app.bumpData();
      });
    } catch (e) {
      setNotice(e instanceof Error && e.message ? e.message : "Could not delete this repayment. Try again.");
    }
  }

  const sheets = (
    <>
      {creating ? <LoanSheet onClose={() => setCreating(false)} data={data} today={today} /> : null}
      {repaying ? (
        <RepaymentSheet
          onClose={() => setRepaying(null)}
          data={data}
          today={today}
          loan={repaying.loan}
          outstandingPaise={repaying.outstandingPaise}
          fmt={fmt}
        />
      ) : null}
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Stat label="Still owed to you" value={fmt(view.lentOutstandingPaise)} />
        <Stat label="You still owe" value={fmt(view.borrowedOutstandingPaise)} />
      </div>
      <p className="text-sm text-muted">
        A repayment moves money through the account you choose. Money lent coming back is not income, and money borrowed paid back is not spending.
      </p>

      {notice ? (
        <p role="alert" className="text-sm text-danger">
          {notice}
        </p>
      ) : null}

      {view.loans.length === 0 ? (
        <EmptyBlock
          title="Nothing recorded yet"
          text="Record money you lent or borrowed, then each repayment as it happens."
          action={<Button variant="primary" onClick={() => setCreating(true)}>Record money you lent or borrowed</Button>}
        />
      ) : (
        <>
          <div className="flex justify-end">
            <Button onClick={() => setCreating(true)}>New loan</Button>
          </div>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {view.loans.map((item) => {
              const { loan } = item;
              const lent = loan.direction === "lent";
              const payments = repaymentsOf(loan);
              return (
                <li key={loan.id} className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-display break-words text-lg font-semibold">
                      {lent ? `Lent to ${loan.person}` : `Borrowed from ${loan.person}`}
                    </p>
                    <p className="text-sm font-semibold">
                      {item.outstandingPaise === 0 ? "Settled" : lent ? "Still owed to you" : "Still to pay back"}
                    </p>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[15px]">
                    <dt className="text-muted">Principal</dt>
                    <dd className="tabular text-right">{fmt(loan.principal_paise)}</dd>
                    <dt className="text-muted">Paid so far</dt>
                    <dd className="tabular text-right">{fmt(item.paidPaise)}</dd>
                    <dt className="text-muted">Outstanding</dt>
                    <dd className="tabular text-right font-semibold">{fmt(item.outstandingPaise)}</dd>
                    <dt className="text-muted">Account</dt>
                    <dd className="break-words text-right">{accountName(loan.account_id)}</dd>
                    <dt className="text-muted">Started</dt>
                    <dd className="text-right">{formatDate(loan.start_date)}</dd>
                  </dl>
                  {item.overPaidPaise > 0 ? (
                    <p className="text-sm font-semibold">Paid {fmt(item.overPaidPaise)} more than the amount. Check the repayments.</p>
                  ) : null}
                  {loan.note ? <p className="break-words text-sm text-muted">{loan.note}</p> : null}

                  {payments.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <p className="text-sm font-semibold">Repayments</p>
                      <ul className="flex flex-col gap-2">
                        {payments.map((p) => (
                          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span className="min-w-0 break-words">
                              {formatDate(p.payment_date)} · {accountName(p.account_id)}
                              {p.note ? ` · ${p.note}` : ""}
                            </span>
                            <span className="flex items-center gap-1">
                              <span className="tabular font-medium">{fmt(p.amount_paise)}</span>
                              <Button
                                variant="ghost"
                                className="px-2 text-[14px]"
                                aria-label={`Delete repayment of ${fmt(p.amount_paise)} on ${formatDate(p.payment_date)}`}
                                onClick={() => removeRepayment(p)}
                              >
                                Delete
                              </Button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    <Button variant="primary" onClick={() => setRepaying(item)}>
                      Record repayment
                    </Button>
                    <Button variant="ghost" aria-label={`Delete loan with ${loan.person}`} onClick={() => removeLoan(loan)}>
                      Delete loan
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {sheets}
    </div>
  );
}
