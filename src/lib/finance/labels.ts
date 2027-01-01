// Fixed lists and the words shown for them. Keep these in step with the database checks in migration 0004.

import type { AccountKind, InvestmentKind, ObligationFrequency, ObligationKind } from "../types";

export const MONEY_CATEGORIES = ["Food", "Transport", "Shopping", "Bills", "Health", "Fun", "Other"] as const;

export const PAYMENT_MODES = ["UPI", "Cash", "Card", "Bank", "Wallet"] as const;

export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = {
  cash: "Cash",
  bank: "Bank account",
  credit_card: "Credit card",
  wallet: "Wallet",
};

export const INVESTMENT_KIND_LABEL: Record<InvestmentKind, string> = {
  fixed_deposit: "Fixed deposit",
  mutual_fund: "Mutual fund",
  stocks: "Stocks",
  ppf: "PPF",
  gold: "Gold",
  other: "Other",
};

export const OBLIGATION_KIND_LABEL: Record<ObligationKind, string> = {
  bill: "Bill",
  emi: "EMI",
  subscription: "Subscription",
};

export const FREQUENCY_LABEL: Record<ObligationFrequency, string> = {
  monthly: "Every month",
  quarterly: "Every 3 months",
  yearly: "Every year",
};

/** Only the last 4 digits of a card or account are stored, and only when they are given. */
export function isLast4(value: string): boolean {
  return /^[0-9]{4}$/.test(value);
}
