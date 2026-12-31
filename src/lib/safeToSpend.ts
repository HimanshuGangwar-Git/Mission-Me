// Safe to spend today, in whole paise.
//
// pool        = income − savings target − this month's fixed bills − flexible spending made this month before today
// perDay      = pool ÷ days left in the month (including today), rounded down
// safeToday   = perDay − flexible spending made today
//
// A negative result means the user is over and is shown by how much.

import { daysInMonth, dayOfMonth } from "./time";

export type SafeToSpendInput = {
  /** Monthly planned income. null when not set. */
  incomePaise: number | null;
  savingsTargetPaise: number;
  fixedBillsPaise: number;
  /** Flexible spending this month, strictly before `today`. */
  flexibleSpentBeforeTodayPaise: number;
  /** Flexible spending today. */
  flexibleSpentTodayPaise: number;
  /** "YYYY-MM-DD" in the app's day (already shifted for the day-end rule). */
  today: string;
};

export type SafeToSpendResult =
  | { status: "not_set" }
  | {
      status: "ok" | "over";
      safePaise: number;
      /** How much over the user is, as a positive number. 0 when not over. */
      overByPaise: number;
      perDayPaise: number;
      daysLeft: number;
      poolPaise: number;
    };

export function calculateSafeToSpend(input: SafeToSpendInput): SafeToSpendResult {
  if (input.incomePaise === null) return { status: "not_set" };

  const daysLeft = daysInMonth(input.today) - dayOfMonth(input.today) + 1;
  const poolPaise =
    input.incomePaise -
    input.savingsTargetPaise -
    input.fixedBillsPaise -
    input.flexibleSpentBeforeTodayPaise;

  const perDayPaise = Math.floor(poolPaise / daysLeft);
  const safePaise = perDayPaise - input.flexibleSpentTodayPaise;

  return {
    status: safePaise < 0 ? "over" : "ok",
    safePaise,
    overByPaise: safePaise < 0 ? -safePaise : 0,
    perDayPaise,
    daysLeft,
    poolPaise,
  };
}
