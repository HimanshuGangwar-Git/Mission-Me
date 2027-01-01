"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { budgetWords } from "@/components/money/budgetWords";
import { EntrySheet, type EntryStart } from "@/components/money/EntrySheet";
import { MoneyScreen, type MoneyContext } from "@/components/money/MoneyScreen";
import { Button, EmptyBlock, inputClass, useUndo } from "@/components/ui";
import { addMoney, restoreMoney, softDeleteMoney } from "@/lib/db/data";
import { assignAccount } from "@/lib/db/money";
import type { BillStatus } from "@/lib/finance/commitments";
import { formatDate } from "@/lib/time";
import type { MoneyEntryRow } from "@/lib/types";

const BILL_STATUS: Record<BillStatus, string> = {
  paid: "Paid",
  partial: "Part paid",
  due: "Due",
  overdue: "Overdue",
};

function reason(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

function newestEntryFirst(a: MoneyEntryRow, b: MoneyEntryRow): number {
  if (a.entry_date !== b.entry_date) return a.entry_date < b.entry_date ? 1 : -1;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
  return 0;
}

function daysText(n: number): string {
  return `${n} day${n === 1 ? "" : "s"}`;
}

function Stat({ label, value, className = "" }: { label: string; value: string; className?: string }) {
  return (
    <div className={`rounded-2xl bg-surface p-4 ${className}`}>
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display tabular text-2xl font-semibold">{value}</p>
    </div>
  );
}

/** Shows the accounts that entries are not in yet, and puts them into one account. */
function UnassignedNotice({ ctx, ids }: { ctx: MoneyContext; ids: string[] }) {
  const app = useApp();
  const undo = useUndo();
  const choices = ctx.data.accounts.filter((a) => !a.archived);
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const accountId = choices.some((a) => a.id === picked) ? picked : (choices[0]?.id ?? "");

  async function assign() {
    if (!accountId) return;
    setBusy(true);
    try {
      // Sent in batches, so a long list never makes one request URL too long.
      for (let i = 0; i < ids.length; i += 200) {
        await assignAccount(ctx.db, ids.slice(i, i + 200), accountId);
      }
      app.bumpData();
      undo.feedback(`${ids.length} ${ids.length === 1 ? "entry is" : "entries are"} now in that account`);
    } catch (e) {
      undo.feedback(reason(e, "Could not assign the entries. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="unassigned-h" className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-5">
      <h2 id="unassigned-h" className="font-display text-lg font-semibold">
        {ids.length} {ids.length === 1 ? "entry has" : "entries have"} no account
      </h2>
      <p className="text-[15px] text-muted">
        They count in the month totals, but not in any account balance. Expenses of {ctx.fmt(ctx.view.unassigned.expensePaise)} and
        income of {ctx.fmt(ctx.view.unassigned.incomePaise)} are waiting for an account.
      </p>
      {choices.length === 0 ? (
        <Link href="/life/money/accounts" className="tap inline-flex w-fit items-center rounded-xl bg-marigold px-4 font-medium text-on-marigold">
          Add an account first
        </Link>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <select
            aria-label="Account for these entries"
            className={`${inputClass} sm:max-w-xs`}
            value={accountId}
            onChange={(e) => setPicked(e.target.value)}
          >
            {choices.map((a) => (
              <option key={a.id} value={a.id}>
                {a.last4 ? `${a.name} ••${a.last4}` : a.name}
              </option>
            ))}
          </select>
          <Button variant="primary" onClick={assign} disabled={busy || !accountId}>
            {busy ? "Saving…" : "Assign to this account"}
          </Button>
        </div>
      )}
    </section>
  );
}

function Overview({ ctx }: { ctx: MoneyContext }) {
  const app = useApp();
  const undo = useUndo();
  const [sheet, setSheet] = useState<{ entry?: MoneyEntryRow; start?: EntryStart } | null>(null);
  const { data, view, today } = ctx;
  const safe = view.safe;

  const monthPrefix = view.monthKey.slice(0, 7);
  const monthEntries = data.entries
    .filter((e) => e.deleted_at === null && e.entry_date.slice(0, 7) === monthPrefix)
    .sort(newestEntryFirst);
  const spendLoggedToday = monthEntries.some((e) => e.entry_date === today && (e.kind === "expense" || e.kind === "no_spend"));

  const accountName = new Map<string, string>(data.accounts.map((a): [string, string] => [a.id, a.name]));
  const groups: Array<[string, MoneyEntryRow[]]> = [];
  for (const e of monthEntries) {
    const last = groups[groups.length - 1];
    if (last && last[0] === e.entry_date) last[1].push(e);
    else groups.push([e.entry_date, [e]]);
  }

  const unassignedIds = data.entries
    .filter((e) => e.deleted_at === null && e.kind !== "no_spend" && e.account_id === null)
    .map((e) => e.id);
  const billLines = view.commitments.lines;
  const openBills = billLines
    .filter((l) => l.status !== "paid")
    .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  const paidBillCount = billLines.length - openBills.length;
  const warnings = view.budgets.filter((b) => b.state !== "ok");
  const activeAccounts = data.accounts.filter((a) => !a.archived);

  async function noSpendToday() {
    try {
      await addMoney(ctx.db, ctx.userId, { kind: "no_spend", entry_date: today, amount_paise: 0, category: "Other", note: "No spend" });
      app.bumpData();
      undo.feedback("No spend confirmed for today");
    } catch (e) {
      undo.feedback(reason(e, "Could not save. Try again."));
    }
  }

  async function remove(e: MoneyEntryRow) {
    try {
      await softDeleteMoney(ctx.db, e.id);
      app.bumpData();
      undo.notify("Entry deleted", async () => {
        try {
          await restoreMoney(ctx.db, e.id);
          app.bumpData();
        } catch (err) {
          undo.feedback(reason(err, "Could not restore the entry."));
        }
      });
    } catch (err) {
      undo.feedback(reason(err, "Could not delete the entry. Try again."));
    }
  }

  return (
    <>
      <section aria-labelledby="safe-h" className="rounded-2xl bg-surface p-5">
        <h2 id="safe-h" className="text-[15px] text-muted">
          Safe to spend today
        </h2>
        {safe.status === "not_set" ? (
          <>
            <p className="font-display mt-1 text-2xl font-semibold">Not set yet</p>
            <p className="mt-1 text-[15px] text-muted">
              Add your monthly income and targets in Settings to see how much is safe to spend each day.
            </p>
            <Link href="/settings" className="tap mt-2 inline-flex items-center font-semibold underline">
              Add income in Settings
            </Link>
          </>
        ) : safe.status === "over" ? (
          <>
            <p className="font-display tabular mt-1 text-3xl font-semibold text-danger">Over by {ctx.fmt(safe.overByPaise)}</p>
            <p className="mt-2 text-[15px] text-muted">
              {safe.poolPaise < 0
                ? "Spending so far this month is more than your plan allows."
                : "Today's spending is more than the safe amount for today."}
            </p>
          </>
        ) : (
          <>
            <p className="font-display tabular mt-1 text-3xl font-semibold">{ctx.fmt(safe.safePaise)}</p>
            <p className="tabular mt-2 text-sm text-muted">
              ({ctx.fmt(safe.poolPaise)} left this month ÷ {daysText(safe.daysLeft)}) minus {ctx.fmt(view.flexible.todayPaise)} of everyday spending
              today.
            </p>
          </>
        )}
        <p className="mt-3 text-sm text-muted">
          Bills are counted once, in fixed spending, so paying a bill does not reduce today&apos;s amount a second time.
        </p>
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Spent this month" value={ctx.fmt(view.month.expensePaise)} />
        <Stat label="Spent today" value={ctx.fmt(view.spentTodayPaise)} />
        <Stat label="Income this month" value={ctx.fmt(view.month.incomePaise)} className="col-span-2 md:col-span-1" />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => setSheet({ start: { kind: "expense" } })}>
          + Expense
        </Button>
        <Button onClick={() => setSheet({ start: { kind: "income" } })}>+ Income</Button>
        {spendLoggedToday ? null : (
          <Button variant="ghost" onClick={noSpendToday}>
            No spend today
          </Button>
        )}
      </div>

      {view.unassigned.count > 0 ? <UnassignedNotice ctx={ctx} ids={unassignedIds} /> : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-labelledby="bills-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="bills-h" className="font-display text-lg font-semibold">
              Bills this month
            </h2>
            <Link href="/life/money/bills" className="tap inline-flex items-center font-semibold underline">
              All bills
            </Link>
          </div>
          {billLines.length === 0 ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-[15px] text-muted">No bills are due this month.</p>
              <Link href="/life/money/bills" className="tap inline-flex items-center rounded-xl bg-marigold px-4 font-medium text-on-marigold">
                Add a bill
              </Link>
            </div>
          ) : openBills.length === 0 ? (
            <p className="text-[15px] text-muted">All {billLines.length} bills are paid this month.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {openBills.slice(0, 5).map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[16px]">{l.name}</p>
                    <p className="text-sm text-muted">
                      {l.dueDate ? `Due ${formatDate(l.dueDate)}` : "Due this month"} · {BILL_STATUS[l.status]}
                    </p>
                  </div>
                  <span className="tabular shrink-0 font-semibold">{ctx.fmt(l.remainingPaise)}</span>
                </li>
              ))}
            </ul>
          )}
          {paidBillCount > 0 && openBills.length > 0 ? <p className="text-sm text-muted">{paidBillCount} paid this month</p> : null}
        </section>

        <section aria-labelledby="budget-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="budget-h" className="font-display text-lg font-semibold">
              Budgets
            </h2>
            <Link href="/life/money/budgets" className="tap inline-flex items-center font-semibold underline">
              All budgets
            </Link>
          </div>
          {view.budgets.length === 0 ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-[15px] text-muted">No budgets yet. A budget warns you at 80% and at 100% of a category.</p>
              <Link href="/life/money/budgets" className="tap inline-flex items-center rounded-xl bg-marigold px-4 font-medium text-on-marigold">
                Set a budget
              </Link>
            </div>
          ) : warnings.length === 0 ? (
            <p className="text-[15px] text-muted">No budget is near its limit this month.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {warnings.map((w) => (
                <li key={w.budget.id}>
                  <p className="text-[16px]">{w.budget.category}</p>
                  <p className={`text-sm ${w.state === "warn100" ? "font-semibold text-danger" : "text-muted"}`}>
                    {budgetWords(w, ctx.fmt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="balances-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="balances-h" className="font-display text-lg font-semibold">
              Account balances
            </h2>
            <Link href="/life/money/accounts" className="tap inline-flex items-center font-semibold underline">
              Accounts
            </Link>
          </div>
          {activeAccounts.length === 0 ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-[15px] text-muted">No accounts yet. Add one to see its balance here.</p>
              <Link href="/life/money/accounts" className="tap inline-flex items-center rounded-xl bg-marigold px-4 font-medium text-on-marigold">
                Add an account
              </Link>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {activeAccounts.map((a) => {
                const balance = view.ledger.accountBalance.get(a.id) ?? 0;
                const owed = balance < 0;
                return (
                  <li key={a.id} className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[16px]">
                        {a.name}
                        {a.last4 ? <span className="tabular text-muted"> ••{a.last4}</span> : null}
                      </p>
                      {owed ? (
                        <p className="text-sm font-semibold text-danger">{a.kind === "credit_card" ? "Owed" : "Below zero"}</p>
                      ) : null}
                    </div>
                    <span className="tabular shrink-0 font-semibold">{ctx.fmt(balance)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="nw-h" className="flex flex-col gap-2 rounded-2xl bg-surface p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="nw-h" className="font-display text-lg font-semibold">
              Net worth
            </h2>
            <Link href="/life/money/net-worth" className="tap inline-flex items-center font-semibold underline">
              Details
            </Link>
          </div>
          <p className="font-display tabular text-3xl font-semibold">{ctx.fmt(view.netWorth.netPaise)}</p>
          <p className="text-sm text-muted">What you hold, plus money lent out, minus what you owe and EMIs still to pay.</p>
        </section>
      </div>

      <section aria-labelledby="entries-h" className="flex flex-col gap-4">
        <h2 id="entries-h" className="font-display text-xl font-semibold">
          This month
        </h2>
        {monthEntries.length === 0 ? (
          <EmptyBlock
            title="No money logged this month"
            text="Add an expense to start this month's list."
            action={
              <Button variant="primary" onClick={() => setSheet({ start: { kind: "expense" } })}>
                Add expense
              </Button>
            }
          />
        ) : (
          groups.map(([date, list]) => (
            <div key={date} className="flex flex-col gap-2">
              <h3 className="text-sm text-muted">{formatDate(date)}</h3>
              <ul className="flex flex-col gap-2">
                {list.map((e) => {
                  const title = e.kind === "no_spend" ? "No spend" : e.note || e.category;
                  const meta = [
                    e.kind === "no_spend" ? "Confirmed for the day" : e.kind === "income" ? "Income" : e.category,
                    e.kind === "no_spend" ? null : e.payment_mode,
                    e.account_id ? (accountName.get(e.account_id) ?? null) : null,
                    e.obligation_id ? "Bill payment" : null,
                    e.receipt_path ? "Receipt" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-surface px-4 py-3">
                      <span
                        aria-hidden
                        className={`h-3 w-3 shrink-0 rounded-full ${
                          e.kind === "income" ? "bg-money" : e.kind === "no_spend" ? "bg-surface-2" : "bg-health"
                        }`}
                      />
                      <div className="min-w-[10rem] flex-1">
                        <p className="break-words text-[16px]">{title}</p>
                        <p className="break-words text-sm text-muted">{meta}</p>
                      </div>
                      {e.kind === "no_spend" ? null : (
                        <span className={`tabular shrink-0 font-semibold ${e.kind === "income" ? "text-money" : ""}`}>
                          {e.kind === "income" ? "+" : "−"}
                          {ctx.fmt(e.amount_paise)}
                        </span>
                      )}
                      <div className="ml-auto flex shrink-0 items-center gap-1">
                        {e.kind === "no_spend" ? null : (
                          <Button variant="ghost" className="px-2 text-[14px]" aria-label={`Edit ${title}`} onClick={() => setSheet({ entry: e })}>
                            Edit
                          </Button>
                        )}
                        <Button variant="ghost" className="px-2 text-[14px]" aria-label={`Delete ${title}`} onClick={() => remove(e)}>
                          Delete
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </section>

      {sheet ? (
        <EntrySheet onClose={() => setSheet(null)} data={data} today={today} entry={sheet.entry ?? null} start={sheet.start} />
      ) : null}
    </>
  );
}

export default function MoneyOverviewPage() {
  return <MoneyScreen title="Money">{(ctx) => <Overview ctx={ctx} />}</MoneyScreen>;
}
