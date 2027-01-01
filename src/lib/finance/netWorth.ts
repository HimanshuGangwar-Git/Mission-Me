// Net worth: what you hold, minus what you owe. Pure.
//
// Assets:      positive account balances, savings goals, investments (current value), money lent out.
// Liabilities: negative account balances (credit cards owed), money borrowed, EMIs still to pay.
//
// Each cash movement is counted once, so moving money between your own places changes nothing.
// Archived investments are left out, because they are treated as sold.

export type NetWorthInput = {
  accounts: { id: string; kind: string }[];
  accountBalance: Map<string, number>;
  goalSaved: Map<string, number>;
  investments: { id: string; archived: boolean; current_value_paise: number }[];
  lentOutstandingPaise: number;
  borrowedOutstandingPaise: number;
  /** EMIs still to pay. The caller leaves out an EMI with no set number of payments. */
  emiLeftPaise: number;
};

export type NetWorthResult = {
  assets: { accountsPositive: number; goals: number; investments: number; lent: number; total: number };
  liabilities: { creditCardsOwed: number; borrowed: number; emis: number; total: number };
  netPaise: number;
};

export function netWorth(input: NetWorthInput): NetWorthResult {
  let positive = 0;
  let owed = 0;
  for (const a of input.accounts) {
    const balance = input.accountBalance.get(a.id) ?? 0;
    if (balance >= 0) positive += balance;
    else owed += -balance;
  }
  let goals = 0;
  for (const value of input.goalSaved.values()) goals += Math.max(0, value);
  let investments = 0;
  for (const i of input.investments) if (!i.archived) investments += i.current_value_paise;

  const assetsTotal = positive + goals + investments + input.lentOutstandingPaise;
  const liabilitiesTotal = owed + input.borrowedOutstandingPaise + input.emiLeftPaise;
  return {
    assets: {
      accountsPositive: positive,
      goals,
      investments,
      lent: input.lentOutstandingPaise,
      total: assetsTotal,
    },
    liabilities: {
      creditCardsOwed: owed,
      borrowed: input.borrowedOutstandingPaise,
      emis: input.emiLeftPaise,
      total: liabilitiesTotal,
    },
    netPaise: assetsTotal - liabilitiesTotal,
  };
}
