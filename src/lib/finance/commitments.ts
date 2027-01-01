// Bills, EMIs and subscriptions: when each is due, what counts as fixed spending this month,
// and what is left to pay. Also splits this month's spending into fixed and flexible.
//
// Counting rule (no double counting): each bill counts the larger of its scheduled amount
// and what was paid for it this month. A payment that is linked to a bill is fixed spending,
// so it is never counted again as flexible spending.

import type { MoneyEntryRow, ObligationFrequency, ObligationRow } from "../types";
import { daysInMonthOf, monthsBetween, sameMonth } from "./dates";

const STEP: Record<ObligationFrequency, number> = { monthly: 1, quarterly: 3, yearly: 12 };

type Schedule = Pick<ObligationRow, "start_month" | "frequency" | "installments" | "archived">;

/** Is this bill due in the month `monthKey`? Archived bills are never due. */
export function isDueInMonth(o: Schedule, monthKey: string): boolean {
  if (o.archived) return false;
  const diff = monthsBetween(o.start_month, monthKey);
  if (diff < 0) return false;
  const step = STEP[o.frequency];
  if (diff % step !== 0) return false;
  if (o.installments !== null && diff / step >= o.installments) return false;
  return true;
}

/** The due date in a month: the due day, or the last day of short months. "YYYY-MM-DD". */
export function dueDateFor(dueDay: number, monthKey: string): string {
  const day = Math.min(dueDay, daysInMonthOf(monthKey));
  return `${monthKey.slice(0, 7)}-${String(day).padStart(2, "0")}`;
}

export type BillStatus = "paid" | "partial" | "due" | "overdue";

export type BillLine = {
  id: string;
  name: string;
  kind: ObligationRow["kind"];
  category: string;
  /** Null when the bill is not due this month (it was paid early or late). */
  dueDate: string | null;
  scheduledPaise: number;
  paidPaise: number;
  /** The amount counted as fixed this month: the larger of scheduled and paid. */
  committedPaise: number;
  /** Still to pay this month. Never below zero. */
  remainingPaise: number;
  status: BillStatus;
};

export type CommitmentPlan = {
  /** Total fixed spending this month, paid or not. Used by safe to spend. */
  fixedPaise: number;
  lines: BillLine[];
};

/** Fixed spending for one month, bill by bill. Bills that are neither due nor paid this month are left out. */
export function commitmentsForMonth(input: {
  obligations: ObligationRow[];
  entries: MoneyEntryRow[];
  monthKey: string;
  today: string;
}): CommitmentPlan {
  const paidBy = new Map<string, number>();
  for (const e of input.entries) {
    if (e.deleted_at || e.kind !== "expense" || e.obligation_id === null) continue;
    if (!sameMonth(e.entry_date, input.monthKey)) continue;
    paidBy.set(e.obligation_id, (paidBy.get(e.obligation_id) ?? 0) + e.amount_paise);
  }

  const lines: BillLine[] = [];
  for (const o of input.obligations) {
    const scheduled = isDueInMonth(o, input.monthKey) ? o.amount_paise : 0;
    const paid = paidBy.get(o.id) ?? 0;
    if (scheduled === 0 && paid === 0) continue;

    const dueDate = scheduled > 0 ? dueDateFor(o.due_day, input.monthKey) : null;
    let status: BillStatus;
    if (scheduled === 0 || paid >= scheduled) status = "paid";
    else if (dueDate !== null && dueDate < input.today) status = "overdue";
    else if (paid > 0) status = "partial";
    else status = "due";

    lines.push({
      id: o.id,
      name: o.name,
      kind: o.kind,
      category: o.category,
      dueDate,
      scheduledPaise: scheduled,
      paidPaise: paid,
      committedPaise: Math.max(scheduled, paid),
      remainingPaise: Math.max(0, scheduled - paid),
      status,
    });
  }

  return { fixedPaise: lines.reduce((sum, l) => sum + l.committedPaise, 0), lines };
}

/**
 * How many payments are still to come for an installment bill (an EMI), counting this month
 * if it is still unpaid. Past installments are assumed paid. Null when the bill has no end.
 */
export function paymentsLeft(o: Schedule, monthKey: string, paidThisMonth: boolean): number | null {
  if (o.installments === null) return null;
  const diff = monthsBetween(o.start_month, monthKey);
  const step = STEP[o.frequency];
  const passed = diff > 0 ? Math.min(o.installments, Math.ceil(diff / step)) : 0;
  let left = o.installments - passed;
  if (isDueInMonth(o, monthKey) && paidThisMonth) left -= 1;
  return Math.max(0, left);
}

/** Money still to pay on an EMI: the amount times the payments left. Null when it has no end. */
export function emiLeftPaise(o: Schedule & Pick<ObligationRow, "amount_paise">, monthKey: string, paidThisMonth: boolean): number | null {
  const left = paymentsLeft(o, monthKey, paidThisMonth);
  return left === null ? null : left * o.amount_paise;
}

/**
 * Spending that is not a bill payment, split into before today and today.
 * Only expenses with no bill link count. Income and transfers never appear here.
 */
export function flexibleSpent(entries: MoneyEntryRow[], monthKey: string, today: string): { beforeTodayPaise: number; todayPaise: number } {
  let beforeToday = 0;
  let todayTotal = 0;
  for (const e of entries) {
    if (e.deleted_at || e.kind !== "expense" || e.obligation_id !== null) continue;
    if (!sameMonth(e.entry_date, monthKey)) continue;
    if (e.entry_date < today) beforeToday += e.amount_paise;
    else if (e.entry_date === today) todayTotal += e.amount_paise;
  }
  return { beforeTodayPaise: beforeToday, todayPaise: todayTotal };
}
