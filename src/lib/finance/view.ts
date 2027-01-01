// Every number the Money screens show, worked out in one place from the raw rows.
// Pure: rows in, numbers out. Each screen reads from this, so two screens cannot disagree.

import { calculateSafeToSpend, type SafeToSpendResult } from "../safeToSpend";
import type {
  AccountRow,
  BudgetRow,
  InvestmentRow,
  LoanPaymentRow,
  LoanRow,
  MoneyEntryRow,
  ObligationRow,
  ProfileRow,
  SavingsGoalRow,
  TransferRow,
} from "../types";
import { commitmentsForMonth, emiLeftPaise, flexibleSpent, paymentsLeft, type CommitmentPlan } from "./commitments";
import { monthStartOf, sameMonth } from "./dates";
import { computeLedger, monthSummary, type LedgerResult } from "./ledger";
import { netWorth, type NetWorthResult } from "./netWorth";
import { budgetState, goalProgress, investmentGain, loanOutstanding, monthlyNeeded, spentInCategory, type BudgetState } from "./planning";

/** Every money row for one user. Deleted rows are included where they matter (see each field). */
export type MoneyData = {
  accounts: AccountRow[];
  /** Deleted rows included: an imported row that was deleted is still remembered, so it is not imported again. */
  entries: MoneyEntryRow[];
  transfers: TransferRow[];
  budgets: BudgetRow[];
  obligations: ObligationRow[];
  goals: SavingsGoalRow[];
  investments: InvestmentRow[];
  loans: LoanRow[];
  loanPayments: LoanPaymentRow[];
};

export type ProfileMoney = Pick<ProfileRow, "monthly_income_paise" | "savings_target_paise">;

export type MoneyView = {
  today: string;
  monthKey: string;
  /** False would mean a balance does not match its rows. Shown as an error, never hidden. */
  balancesAddUp: boolean;
  ledger: LedgerResult;
  /** This month's income and expense. Transfers never appear here. */
  month: { incomePaise: number; expensePaise: number; netPaise: number };
  safe: SafeToSpendResult;
  /** Fixed spending this month, bill by bill. */
  commitments: CommitmentPlan;
  /** Spending that is not a bill payment, before today and today. */
  flexible: { beforeTodayPaise: number; todayPaise: number };
  /** All expenses dated today, bill payments included. Shown as "Spent today". */
  spentTodayPaise: number;
  budgets: Array<{ budget: BudgetRow; spentPaise: number; state: BudgetState; percent: number; leftPaise: number }>;
  /** Live loans only, with repayments so far. */
  loans: Array<{ loan: LoanRow; paidPaise: number; outstandingPaise: number; overPaidPaise: number }>;
  lentOutstandingPaise: number;
  borrowedOutstandingPaise: number;
  /** Every goal, archived ones included (their money is still held). */
  goals: Array<{
    goal: SavingsGoalRow;
    savedPaise: number;
    percent: number;
    reached: boolean;
    leftPaise: number;
    monthlyNeededPaise: number | null;
  }>;
  /** Every investment: money put in from transfers, the value typed in by hand, and the gain. */
  investments: Array<{ investment: InvestmentRow; investedPaise: number; gainPaise: number }>;
  /** EMIs that are not archived. A bill with no end has null for the numbers left. */
  emis: Array<{
    obligation: ObligationRow;
    paidThisMonth: boolean;
    paymentsLeft: number | null;
    leftPaise: number | null;
  }>;
  netWorth: NetWorthResult;
  /** Money rows with no account. They count in month totals but in no balance. */
  unassigned: { count: number; incomePaise: number; expensePaise: number };
};

export function buildMoneyView(data: MoneyData, profile: ProfileMoney, today: string): MoneyView {
  const monthKey = monthStartOf(today);

  const ledger = computeLedger({
    accounts: data.accounts,
    entries: data.entries,
    transfers: data.transfers,
    goals: data.goals,
    investments: data.investments,
    loans: data.loans,
    loanPayments: data.loanPayments,
  });

  const commitments = commitmentsForMonth({ obligations: data.obligations, entries: data.entries, monthKey, today });
  const flexible = flexibleSpent(data.entries, monthKey, today);
  const safe = calculateSafeToSpend({
    incomePaise: profile.monthly_income_paise,
    savingsTargetPaise: profile.savings_target_paise,
    fixedBillsPaise: commitments.fixedPaise,
    flexibleSpentBeforeTodayPaise: flexible.beforeTodayPaise,
    flexibleSpentTodayPaise: flexible.todayPaise,
    today,
  });

  let spentToday = 0;
  for (const e of data.entries) {
    if (e.deleted_at || e.kind !== "expense" || e.entry_date !== today) continue;
    spentToday += e.amount_paise;
  }

  const budgets = data.budgets.map((budget) => {
    const spentPaise = spentInCategory(data.entries, budget.category, monthKey);
    return { budget, spentPaise, ...budgetState(budget.amount_paise, spentPaise) };
  });

  const loans = data.loans
    .filter((loan) => loan.deleted_at === null)
    .map((loan) => {
      const payments = data.loanPayments.filter((p) => p.loan_id === loan.id);
      return { loan, ...loanOutstanding(loan.principal_paise, payments) };
    });
  const lentOutstandingPaise = loans.filter((l) => l.loan.direction === "lent").reduce((sum, l) => sum + l.outstandingPaise, 0);
  const borrowedOutstandingPaise = loans.filter((l) => l.loan.direction === "borrowed").reduce((sum, l) => sum + l.outstandingPaise, 0);

  const goals = data.goals.map((goal) => {
    const savedPaise = ledger.goalSaved.get(goal.id) ?? 0;
    const progress = goalProgress(goal.target_paise, savedPaise);
    return {
      goal,
      savedPaise,
      percent: progress.percent,
      reached: progress.reached,
      leftPaise: progress.leftPaise,
      monthlyNeededPaise: monthlyNeeded(goal.target_paise, savedPaise, goal.target_date, today),
    };
  });

  const investments = data.investments.map((investment) => {
    const investedPaise = ledger.investmentInvested.get(investment.id) ?? 0;
    return { investment, investedPaise, gainPaise: investmentGain(investment.current_value_paise, investedPaise) };
  });

  // Paid this month, per bill: a bill counts as paid for an EMI only when the full installment is in.
  const paidThisMonthBy = new Map<string, number>();
  for (const e of data.entries) {
    if (e.deleted_at || e.kind !== "expense" || e.obligation_id === null || !sameMonth(e.entry_date, monthKey)) continue;
    paidThisMonthBy.set(e.obligation_id, (paidThisMonthBy.get(e.obligation_id) ?? 0) + e.amount_paise);
  }
  const emis = data.obligations
    .filter((o) => o.kind === "emi" && !o.archived)
    .map((obligation) => {
      const paidThisMonth = (paidThisMonthBy.get(obligation.id) ?? 0) >= obligation.amount_paise;
      return {
        obligation,
        paidThisMonth,
        paymentsLeft: paymentsLeft(obligation, monthKey, paidThisMonth),
        leftPaise: emiLeftPaise(obligation, monthKey, paidThisMonth),
      };
    });

  const nw = netWorth({
    accounts: data.accounts.map((a) => ({ id: a.id, kind: a.kind })),
    accountBalance: ledger.accountBalance,
    goalSaved: ledger.goalSaved,
    investments: data.investments.map((i) => ({ id: i.id, archived: i.archived, current_value_paise: i.current_value_paise })),
    lentOutstandingPaise,
    borrowedOutstandingPaise,
    emiLeftPaise: emis.reduce((sum, e) => sum + (e.leftPaise ?? 0), 0),
  });

  const unassignedRows = data.entries.filter((e) => !e.deleted_at && e.kind !== "no_spend" && e.account_id === null);

  return {
    today,
    monthKey,
    balancesAddUp: ledger.check.ok,
    ledger,
    month: monthSummary(data.entries, monthKey),
    safe,
    commitments,
    flexible,
    spentTodayPaise: spentToday,
    budgets,
    loans,
    lentOutstandingPaise,
    borrowedOutstandingPaise,
    goals,
    investments,
    emis,
    netWorth: nw,
    unassigned: {
      count: unassignedRows.length,
      incomePaise: ledger.unassignedIncome,
      expensePaise: ledger.unassignedExpense,
    },
  };
}
