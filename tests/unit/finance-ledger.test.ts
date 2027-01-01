import { describe, expect, it } from "vitest";
import { categorySpent, computeLedger, monthSummary, potBalanceFromTransfers, type LedgerInput } from "@/lib/finance/ledger";
import { seededRandom } from "@/lib/rng";
import type { MoneyEntryRow, PotKind, TransferRow } from "@/lib/types";

let seq = 0;
function entry(p: Partial<MoneyEntryRow> & Pick<MoneyEntryRow, "kind" | "amount_paise">): MoneyEntryRow {
  seq += 1;
  return {
    id: `e${seq}`,
    entry_date: "2027-01-10",
    category: "Food",
    payment_mode: null,
    note: "",
    account_id: null,
    obligation_id: null,
    receipt_path: null,
    import_batch_id: null,
    import_fingerprint: null,
    deleted_at: null,
    created_at: "2027-01-10T00:00:00Z",
    updated_at: "2027-01-10T00:00:00Z",
    ...p,
  };
}

function transfer(from: [PotKind, string], to: [PotKind, string], amount: number, deleted: string | null = null): TransferRow {
  seq += 1;
  return {
    id: `t${seq}`,
    from_kind: from[0],
    from_id: from[1],
    to_kind: to[0],
    to_id: to[1],
    amount_paise: amount,
    transfer_date: "2027-01-10",
    note: "",
    deleted_at: deleted,
    created_at: "",
    updated_at: "",
  };
}

const empty: LedgerInput = {
  accounts: [],
  entries: [],
  transfers: [],
  goals: [],
  investments: [],
  loans: [],
  loanPayments: [],
};

describe("transfers never count as income or expense", () => {
  it("moves money between two accounts and leaves income and expense alone", () => {
    const entries = [
      entry({ kind: "income", amount_paise: 50000, account_id: "A" }),
      entry({ kind: "expense", amount_paise: 20000, account_id: "A" }),
    ];
    const before = monthSummary(entries, "2027-01-01");
    const ledger = computeLedger({
      ...empty,
      accounts: [
        { id: "A", opening_balance_paise: 100000 },
        { id: "B", opening_balance_paise: 0 },
      ],
      entries,
      transfers: [transfer(["account", "A"], ["account", "B"], 30000)],
    });
    expect(monthSummary(entries, "2027-01-01")).toEqual(before);
    expect(before).toEqual({ incomePaise: 50000, expensePaise: 20000, netPaise: 30000 });
    expect(ledger.accountBalance.get("A")).toBe(100000);
    expect(ledger.accountBalance.get("B")).toBe(30000);
    expect(ledger.check.ok).toBe(true);
  });

  it("nets to zero across accounts, savings goals and investments", () => {
    const ledger = computeLedger({
      ...empty,
      accounts: [{ id: "A", opening_balance_paise: 100000 }],
      goals: [{ id: "G" }],
      investments: [{ id: "I" }],
      transfers: [
        transfer(["account", "A"], ["goal", "G"], 10000),
        transfer(["goal", "G"], ["investment", "I"], 4000),
        transfer(["investment", "I"], ["account", "A"], 1000),
      ],
    });
    expect(ledger.accountBalance.get("A")).toBe(91000);
    expect(ledger.goalSaved.get("G")).toBe(6000);
    expect(ledger.investmentInvested.get("I")).toBe(3000);
    expect(ledger.check.heldInAccountsAndPots).toBe(100000);
    expect(ledger.check.ok).toBe(true);
    expect(potBalanceFromTransfers("goal", "G", [transfer(["account", "A"], ["goal", "G"], 10000), transfer(["goal", "G"], ["investment", "I"], 4000)])).toBe(6000);
  });

  it("a deleted transfer moves no money", () => {
    const ledger = computeLedger({
      ...empty,
      accounts: [
        { id: "A", opening_balance_paise: 5000 },
        { id: "B", opening_balance_paise: 0 },
      ],
      transfers: [transfer(["account", "A"], ["account", "B"], 3000, "2027-01-11T00:00:00Z")],
    });
    expect(ledger.accountBalance.get("A")).toBe(5000);
    expect(ledger.accountBalance.get("B")).toBe(0);
  });
});

describe("balances always add up", () => {
  it("keeps the unassigned income and expense out of the balances but in the totals", () => {
    const entries = [
      entry({ kind: "income", amount_paise: 9000, account_id: null }),
      entry({ kind: "expense", amount_paise: 3000, account_id: null }),
      entry({ kind: "expense", amount_paise: 1000, account_id: "A" }),
    ];
    const ledger = computeLedger({ ...empty, accounts: [{ id: "A", opening_balance_paise: 0 }], entries });
    expect(ledger.unassignedIncome).toBe(9000);
    expect(ledger.unassignedExpense).toBe(3000);
    expect(ledger.accountBalance.get("A")).toBe(-1000);
    expect(monthSummary(entries, "2027-01-01")).toEqual({ incomePaise: 9000, expensePaise: 4000, netPaise: 5000 });
    expect(ledger.check.ok).toBe(true);
  });

  it("ignores deleted entries", () => {
    const ledger = computeLedger({
      ...empty,
      accounts: [{ id: "A", opening_balance_paise: 1000 }],
      entries: [entry({ kind: "expense", amount_paise: 400, account_id: "A", deleted_at: "2027-01-11T00:00:00Z" })],
    });
    expect(ledger.accountBalance.get("A")).toBe(1000);
    expect(ledger.check.ok).toBe(true);
  });

  it("lent money leaves the account and comes back as repayments; borrowed money arrives and is repaid", () => {
    const ledger = computeLedger({
      ...empty,
      accounts: [
        { id: "A", opening_balance_paise: 20000 },
        { id: "B", opening_balance_paise: 0 },
      ],
      loans: [
        { id: "L1", direction: "lent", principal_paise: 5000, account_id: "A", deleted_at: null },
        { id: "L2", direction: "borrowed", principal_paise: 3000, account_id: "B", deleted_at: null },
      ],
      loanPayments: [
        { loan_id: "L1", account_id: "A", amount_paise: 2000, deleted_at: null },
        { loan_id: "L2", account_id: "B", amount_paise: 1000, deleted_at: null },
      ],
    });
    expect(ledger.accountBalance.get("A")).toBe(17000);
    expect(ledger.accountBalance.get("B")).toBe(2000);
    expect(ledger.check.loanFlowsInAccounts).toBe(-5000 + 2000 + 3000 - 1000);
    expect(ledger.check.ok).toBe(true);
  });

  it("a deleted loan takes its payments with it", () => {
    const ledger = computeLedger({
      ...empty,
      accounts: [{ id: "A", opening_balance_paise: 20000 }],
      loans: [{ id: "L1", direction: "lent", principal_paise: 5000, account_id: "A", deleted_at: "2027-01-12T00:00:00Z" }],
      loanPayments: [{ loan_id: "L1", account_id: "A", amount_paise: 2000, deleted_at: null }],
    });
    expect(ledger.accountBalance.get("A")).toBe(20000);
    expect(ledger.check.ok).toBe(true);
  });

  it("a credit card that is owed is a negative balance and the check still holds", () => {
    const ledger = computeLedger({
      ...empty,
      accounts: [
        { id: "CARD", opening_balance_paise: -5000 },
        { id: "BANK", opening_balance_paise: 100000 },
      ],
      entries: [entry({ kind: "expense", amount_paise: 1200, account_id: "CARD" })],
      transfers: [transfer(["account", "BANK"], ["account", "CARD"], 6200)],
    });
    expect(ledger.accountBalance.get("CARD")).toBe(0);
    expect(ledger.accountBalance.get("BANK")).toBe(93800);
    expect(ledger.check.ok).toBe(true);
  });

  it("a row that points at nothing is reported and breaks the check", () => {
    const ledger = computeLedger({
      ...empty,
      accounts: [{ id: "A", opening_balance_paise: 1000 }],
      transfers: [transfer(["account", "A"], ["account", "MISSING"], 100)],
    });
    expect(ledger.unmatched).toBe(1);
    expect(ledger.check.ok).toBe(false);
  });

  it("holds for 300 random sets of rows", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = seededRandom(seed);
      const pick = <T,>(items: T[]): T => items[Math.floor(r() * items.length)] as T;
      const accounts = Array.from({ length: 1 + Math.floor(r() * 4) }, (_, i) => ({
        id: `acc${i}`,
        opening_balance_paise: Math.round((r() * 250000 - 50000) / 100) * 100,
      }));
      const goals = Array.from({ length: Math.floor(r() * 3) }, (_, i) => ({ id: `goal${i}` }));
      const investments = Array.from({ length: Math.floor(r() * 3) }, (_, i) => ({ id: `inv${i}` }));
      const pots: Array<[PotKind, string]> = [
        ...accounts.map((a): [PotKind, string] => ["account", a.id]),
        ...goals.map((g): [PotKind, string] => ["goal", g.id]),
        ...investments.map((i): [PotKind, string] => ["investment", i.id]),
      ];

      const entries = Array.from({ length: Math.floor(r() * 40) }, () => {
        const kind = pick(["income", "expense", "no_spend"] as const);
        const amount = kind === "no_spend" ? 0 : (1 + Math.floor(r() * 500)) * 100;
        const account = r() < 0.2 ? null : pick(accounts).id;
        return entry({ kind, amount_paise: amount, account_id: account, deleted_at: r() < 0.1 ? "2027-01-02T00:00:00Z" : null });
      });

      const loans = Array.from({ length: Math.floor(r() * 3) }, (_, i) => ({
        id: `loan${i}`,
        direction: pick(["lent", "borrowed"] as const),
        principal_paise: (1 + Math.floor(r() * 500)) * 100,
        account_id: pick(accounts).id,
        deleted_at: r() < 0.15 ? "2027-01-02T00:00:00Z" : null,
      }));
      // A payment always belongs to a loan that exists (the database foreign key enforces it).
      const loanPayments = Array.from({ length: loans.length > 0 ? Math.floor(r() * 4) : 0 }, () => ({
        loan_id: pick(loans).id,
        account_id: pick(accounts).id,
        amount_paise: (1 + Math.floor(r() * 300)) * 100,
        deleted_at: r() < 0.1 ? "2027-01-02T00:00:00Z" : null,
      }));
      const transfers: TransferRow[] = [];
      for (let k = 0; k < Math.floor(r() * 30); k++) {
        const from = pick(pots);
        const to = pick(pots);
        if (from[0] === to[0] && from[1] === to[1]) continue;
        transfers.push(transfer(from, to, (1 + Math.floor(r() * 300)) * 100, r() < 0.1 ? "2027-01-02T00:00:00Z" : null));
      }

      const ledger = computeLedger({ accounts, entries, transfers, goals, investments, loans, loanPayments });
      expect(ledger.unmatched, `seed ${seed}`).toBe(0);
      expect(ledger.check.ok, `seed ${seed}`).toBe(true);
      for (const g of goals) {
        expect(ledger.goalSaved.get(g.id), `seed ${seed} goal`).toBe(potBalanceFromTransfers("goal", g.id, transfers));
      }
    }
  });
});

describe("month totals and categories", () => {
  it("counts only this month, and only income and expense", () => {
    const entries = [
      entry({ kind: "expense", amount_paise: 1000, entry_date: "2027-01-03", category: "Food" }),
      entry({ kind: "expense", amount_paise: 500, entry_date: "2026-12-31", category: "Food" }),
      entry({ kind: "income", amount_paise: 7000, entry_date: "2027-01-20", category: "Income" }),
      entry({ kind: "no_spend", amount_paise: 0, entry_date: "2027-01-05", category: "Other" }),
    ];
    expect(monthSummary(entries, "2027-01-01")).toEqual({ incomePaise: 7000, expensePaise: 1000, netPaise: 6000 });
    expect(categorySpent(entries, "2027-01-01").get("Food")).toBe(1000);
  });
});
