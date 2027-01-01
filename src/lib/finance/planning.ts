// Budgets, savings goals, investments and loans: the numbers shown next to each one.
// Pure: integer paise only, so the warnings never depend on rounding.

import type { LoanPaymentRow, MoneyEntryRow } from "../types";
import { monthsBetween } from "./dates";

// ---------- Budgets ----------

/** "ok" below 80%, "warn80" from 80% to just under 100%, "warn100" at 100% or more. */
export type BudgetState = "ok" | "warn80" | "warn100";

export function budgetState(limitPaise: number, spentPaise: number): { state: BudgetState; percent: number; leftPaise: number } {
  const state: BudgetState =
    spentPaise >= limitPaise ? "warn100" : spentPaise * 100 >= limitPaise * 80 ? "warn80" : "ok";
  return {
    state,
    percent: limitPaise > 0 ? Math.floor((spentPaise * 100) / limitPaise) : 0,
    leftPaise: limitPaise - spentPaise,
  };
}

// ---------- Savings goals ----------

export function goalProgress(targetPaise: number, savedPaise: number): { percent: number; reached: boolean; leftPaise: number } {
  const saved = Math.max(0, savedPaise);
  return {
    percent: Math.min(100, Math.floor((saved * 100) / targetPaise)),
    reached: saved >= targetPaise,
    leftPaise: Math.max(0, targetPaise - saved),
  };
}

/**
 * Money to put aside each month to reach the goal by its target date. The current month counts.
 * Null when there is no target date or the date has passed.
 */
export function monthlyNeeded(targetPaise: number, savedPaise: number, targetDate: string | null, today: string): number | null {
  if (targetDate === null) return null;
  const left = Math.max(0, targetPaise - Math.max(0, savedPaise));
  if (left === 0) return 0;
  if (targetDate < today) return null;
  const monthsLeft = Math.max(1, monthsBetween(today, targetDate) + 1);
  return Math.ceil(left / monthsLeft);
}

// ---------- Investments ----------

/** Gain or loss against the money put in. The current value is typed in by hand. */
export function investmentGain(currentValuePaise: number, investedPaise: number): number {
  return currentValuePaise - investedPaise;
}

// ---------- Loans ----------

export function loanOutstanding(principalPaise: number, payments: Pick<LoanPaymentRow, "amount_paise" | "deleted_at">[]): { paidPaise: number; outstandingPaise: number; overPaidPaise: number } {
  let paid = 0;
  for (const p of payments) if (!p.deleted_at) paid += p.amount_paise;
  return {
    paidPaise: paid,
    outstandingPaise: Math.max(0, principalPaise - paid),
    overPaidPaise: Math.max(0, paid - principalPaise),
  };
}

/** Money spent in the month that is income or expense, for one category. Used by the budget screen. */
export function spentInCategory(entries: MoneyEntryRow[], category: string, monthKey: string): number {
  let total = 0;
  for (const e of entries) {
    if (e.deleted_at || e.kind !== "expense" || e.category !== category) continue;
    if (e.entry_date.slice(0, 7) !== monthKey.slice(0, 7)) continue;
    total += e.amount_paise;
  }
  return total;
}
