// The ledger: what each account, savings goal and investment holds, and proof that the totals add up.
// Pure: the rows come in as arrays, so every rule can be tested.
//
// Rules:
// - Income and expenses change the account they are in. Rows with no account are counted in the
//   month totals but not in any balance, and they are reported separately.
// - A transfer moves money out of one place and into another. It never changes income or expenses,
//   and across all places it nets to zero.
// - Lent money leaves an account and borrowed money arrives in one. Repayments move money back.
//   None of these is income or expense.
//
// So, for every set of rows: balances in accounts and pots = opening balances + income - expenses
// + loan cash flows. `check.ok` says whether that holds.

import type {
  AccountRow,
  InvestmentRow,
  LoanPaymentRow,
  LoanRow,
  MoneyEntryRow,
  PotKind,
  SavingsGoalRow,
  TransferRow,
} from "../types";
import { sameMonth } from "./dates";

export type LedgerInput = {
  /** Every account, including archived ones: their money is still real. */
  accounts: Pick<AccountRow, "id" | "opening_balance_paise">[];
  /** Every money entry. Deleted rows are ignored. */
  entries: MoneyEntryRow[];
  transfers: TransferRow[];
  goals: Pick<SavingsGoalRow, "id">[];
  investments: Pick<InvestmentRow, "id">[];
  loans: Pick<LoanRow, "id" | "direction" | "principal_paise" | "account_id" | "deleted_at">[];
  loanPayments: Pick<LoanPaymentRow, "loan_id" | "account_id" | "amount_paise" | "deleted_at">[];
};

export type LedgerResult = {
  /** Balance of each account, opening balance included. Negative means overdrawn or owed. */
  accountBalance: Map<string, number>;
  /** Money in each savings goal: put in minus taken out. */
  goalSaved: Map<string, number>;
  /** Money put into each investment: in minus out. Not the current value, which is typed in by hand. */
  investmentInvested: Map<string, number>;
  /** Income and expenses that have no account. They are not in any balance. */
  unassignedIncome: number;
  unassignedExpense: number;
  /** Rows that point at something that does not exist. This must be 0. */
  unmatched: number;
  check: {
    openings: number;
    incomeInAccounts: number;
    expenseInAccounts: number;
    /** Net cash from loans: lent out is negative, borrowed in is positive, repayments follow. */
    loanFlowsInAccounts: number;
    /** Sum of every account and pot balance right now. */
    heldInAccountsAndPots: number;
    /** What that sum must equal: openings + income - expenses + loan flows. */
    expected: number;
    ok: boolean;
  };
};

/** Money in a pot (account, goal or investment) from transfers only: in minus out. */
export function potBalanceFromTransfers(kind: PotKind, id: string, transfers: TransferRow[]): number {
  let total = 0;
  for (const t of transfers) {
    if (t.deleted_at) continue;
    if (t.to_kind === kind && t.to_id === id) total += t.amount_paise;
    if (t.from_kind === kind && t.from_id === id) total -= t.amount_paise;
  }
  return total;
}

export function computeLedger(input: LedgerInput): LedgerResult {
  const accountBalance = new Map<string, number>();
  const goalSaved = new Map<string, number>();
  const investmentInvested = new Map<string, number>();
  let openings = 0;
  let unmatched = 0;

  for (const a of input.accounts) {
    accountBalance.set(a.id, a.opening_balance_paise);
    openings += a.opening_balance_paise;
  }
  for (const g of input.goals) goalSaved.set(g.id, 0);
  for (const i of input.investments) investmentInvested.set(i.id, 0);

  const pots: Record<PotKind, Map<string, number>> = {
    account: accountBalance,
    goal: goalSaved,
    investment: investmentInvested,
  };
  const move = (kind: PotKind, id: string, delta: number) => {
    const map = pots[kind];
    if (!map.has(id)) {
      unmatched += 1;
      return;
    }
    map.set(id, (map.get(id) ?? 0) + delta);
  };

  for (const t of input.transfers) {
    if (t.deleted_at) continue;
    move(t.from_kind, t.from_id, -t.amount_paise);
    move(t.to_kind, t.to_id, t.amount_paise);
  }

  let incomeInAccounts = 0;
  let expenseInAccounts = 0;
  let unassignedIncome = 0;
  let unassignedExpense = 0;
  for (const e of input.entries) {
    if (e.deleted_at || e.kind === "no_spend") continue;
    if (e.account_id === null) {
      if (e.kind === "income") unassignedIncome += e.amount_paise;
      else unassignedExpense += e.amount_paise;
      continue;
    }
    if (e.kind === "income") {
      incomeInAccounts += e.amount_paise;
      move("account", e.account_id, e.amount_paise);
    } else {
      expenseInAccounts += e.amount_paise;
      move("account", e.account_id, -e.amount_paise);
    }
  }

  const allLoanIds = new Set(input.loans.map((l) => l.id));
  const liveLoans = new Map<string, LedgerInput["loans"][number]>();
  for (const l of input.loans) if (!l.deleted_at) liveLoans.set(l.id, l);
  let loanFlows = 0;
  for (const loan of liveLoans.values()) {
    const sign = loan.direction === "lent" ? -1 : 1;
    move("account", loan.account_id, sign * loan.principal_paise);
    loanFlows += sign * loan.principal_paise;
  }
  for (const p of input.loanPayments) {
    if (p.deleted_at) continue;
    const loan = liveLoans.get(p.loan_id);
    if (!loan) {
      // Payments of a deleted loan are left out with it. A payment for a loan that never existed is an error.
      if (!allLoanIds.has(p.loan_id)) unmatched += 1;
      continue;
    }
    const sign = loan.direction === "lent" ? 1 : -1;
    move("account", p.account_id, sign * p.amount_paise);
    loanFlows += sign * p.amount_paise;
  }

  let heldInAccountsAndPots = 0;
  for (const map of [accountBalance, goalSaved, investmentInvested]) {
    for (const value of map.values()) heldInAccountsAndPots += value;
  }
  const expected = openings + incomeInAccounts - expenseInAccounts + loanFlows;

  return {
    accountBalance,
    goalSaved,
    investmentInvested,
    unassignedIncome,
    unassignedExpense,
    unmatched,
    check: {
      openings,
      incomeInAccounts,
      expenseInAccounts,
      loanFlowsInAccounts: loanFlows,
      heldInAccountsAndPots,
      expected,
      ok: unmatched === 0 && heldInAccountsAndPots === expected,
    },
  };
}

/** Income, expenses and net for one month. Transfers are not in the input, so they cannot count. */
export function monthSummary(entries: MoneyEntryRow[], monthKey: string): { incomePaise: number; expensePaise: number; netPaise: number } {
  let income = 0;
  let expense = 0;
  for (const e of entries) {
    if (e.deleted_at || !sameMonth(e.entry_date, monthKey)) continue;
    if (e.kind === "income") income += e.amount_paise;
    else if (e.kind === "expense") expense += e.amount_paise;
  }
  return { incomePaise: income, expensePaise: expense, netPaise: income - expense };
}

/** Expenses this month by category. Includes bill payments, because they are spending too. */
export function categorySpent(entries: MoneyEntryRow[], monthKey: string): Map<string, number> {
  const totals = new Map<string, number>();
  for (const e of entries) {
    if (e.deleted_at || e.kind !== "expense" || !sameMonth(e.entry_date, monthKey)) continue;
    totals.set(e.category, (totals.get(e.category) ?? 0) + e.amount_paise);
  }
  return totals;
}
