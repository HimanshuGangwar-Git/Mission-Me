import { describe, expect, it } from "vitest";
import { addMonths, daysInMonthOf, monthStartOf, monthsBetween } from "@/lib/finance/dates";
import { netWorth } from "@/lib/finance/netWorth";
import { budgetState, goalProgress, investmentGain, loanOutstanding, monthlyNeeded, spentInCategory } from "@/lib/finance/planning";
import { RECEIPT_MAX_BYTES, ownsReceipt, receiptPath, validateReceipt } from "@/lib/finance/receipts";
import { validateTransfer } from "@/lib/finance/transfers";
import type { MoneyEntryRow } from "@/lib/types";

function row(p: Partial<MoneyEntryRow> & Pick<MoneyEntryRow, "kind" | "amount_paise" | "entry_date">): MoneyEntryRow {
  return {
    id: "x",
    category: "Food",
    payment_mode: null,
    note: "",
    account_id: null,
    obligation_id: null,
    receipt_path: null,
    import_batch_id: null,
    import_fingerprint: null,
    deleted_at: null,
    created_at: "",
    updated_at: "",
    ...p,
  };
}

describe("budget warnings at 80% and 100%", () => {
  const LIMIT = 10000; // ₹100

  it("is ok below 80%, including 79.99%", () => {
    expect(budgetState(LIMIT, 0).state).toBe("ok");
    expect(budgetState(LIMIT, 7999)).toMatchObject({ state: "ok", percent: 79, leftPaise: 2001 });
  });

  it("warns at exactly 80%", () => {
    expect(budgetState(LIMIT, 8000)).toMatchObject({ state: "warn80", percent: 80, leftPaise: 2000 });
  });

  it("stays at the 80% warning up to just under 100%", () => {
    expect(budgetState(LIMIT, 9999)).toMatchObject({ state: "warn80", percent: 99, leftPaise: 1 });
  });

  it("warns at exactly 100%", () => {
    expect(budgetState(LIMIT, 10000)).toMatchObject({ state: "warn100", percent: 100, leftPaise: 0 });
  });

  it("stays at the 100% warning when over, and shows how much is left as negative", () => {
    expect(budgetState(LIMIT, 12050)).toMatchObject({ state: "warn100", percent: 120, leftPaise: -2050 });
  });

  it("is exact for large limits", () => {
    expect(budgetState(15000000, 12000000).state).toBe("warn80");
    expect(budgetState(15000000, 11999999).state).toBe("ok");
  });
});

describe("savings goals", () => {
  it("shows progress and what is left", () => {
    expect(goalProgress(100000, 25000)).toEqual({ percent: 25, reached: false, leftPaise: 75000 });
  });

  it("is reached at the target and never shows a negative amount left", () => {
    expect(goalProgress(100000, 130000)).toEqual({ percent: 100, reached: true, leftPaise: 0 });
  });

  it("treats money taken out below zero as zero", () => {
    expect(goalProgress(100000, -5000)).toEqual({ percent: 0, reached: false, leftPaise: 100000 });
  });

  it("spreads what is left over the months to the target date, counting this month", () => {
    // January to December 2027 is 12 months.
    expect(monthlyNeeded(1200000, 0, "2027-12-31", "2027-01-15")).toBe(100000);
    expect(monthlyNeeded(1200000, 300000, "2027-12-31", "2027-01-15")).toBe(75000);
  });

  it("rounds the monthly amount up to the next paisa", () => {
    expect(monthlyNeeded(100001, 0, "2027-12-31", "2027-01-15")).toBe(8334);
  });

  it("needs the whole amount when the target is this month", () => {
    expect(monthlyNeeded(50000, 0, "2027-01-31", "2027-01-05")).toBe(50000);
  });

  it("is zero once reached, and null with no target date or a date that has passed", () => {
    expect(monthlyNeeded(50000, 60000, "2027-12-31", "2027-01-05")).toBe(0);
    expect(monthlyNeeded(50000, 0, null, "2027-01-05")).toBeNull();
    expect(monthlyNeeded(50000, 0, "2026-12-31", "2027-01-05")).toBeNull();
  });
});

describe("investments and loans", () => {
  it("shows gain or loss against the money put in", () => {
    expect(investmentGain(150000, 120000)).toBe(30000);
    expect(investmentGain(90000, 120000)).toBe(-30000);
  });

  it("adds up repayments and leaves out deleted ones", () => {
    const payments = [
      { amount_paise: 200000, deleted_at: null },
      { amount_paise: 100000, deleted_at: null },
      { amount_paise: 50000, deleted_at: "2027-01-09T00:00:00Z" },
    ];
    expect(loanOutstanding(500000, payments)).toEqual({ paidPaise: 300000, outstandingPaise: 200000, overPaidPaise: 0 });
  });

  it("shows an overpayment instead of a negative balance", () => {
    expect(loanOutstanding(500000, [{ amount_paise: 600000, deleted_at: null }])).toEqual({
      paidPaise: 600000,
      outstandingPaise: 0,
      overPaidPaise: 100000,
    });
  });
});

describe("category spending for a budget", () => {
  it("adds up this month's expenses in one category, and counts bill payments in their category", () => {
    const entries = [
      row({ kind: "expense", amount_paise: 1000, entry_date: "2027-01-03", category: "Food" }),
      row({ kind: "expense", amount_paise: 2000, entry_date: "2027-01-30", category: "Food" }),
      row({ kind: "expense", amount_paise: 500, entry_date: "2027-01-03", category: "Fun" }),
      row({ kind: "income", amount_paise: 9000, entry_date: "2027-01-04", category: "Food" }),
      row({ kind: "expense", amount_paise: 700, entry_date: "2026-12-30", category: "Food" }),
      row({ kind: "expense", amount_paise: 800, entry_date: "2027-01-05", category: "Food", deleted_at: "2027-01-06T00:00:00Z" }),
      row({ kind: "expense", amount_paise: 1500000, entry_date: "2027-01-02", category: "Bills", obligation_id: "rent" }),
    ];
    expect(spentInCategory(entries, "Food", "2027-01-01")).toBe(3000);
    expect(spentInCategory(entries, "Bills", "2027-01-01")).toBe(1500000);
  });
});

describe("transfer checks", () => {
  const today = "2027-01-20";
  const base = {
    from: { kind: "account" as const, id: "bank" },
    to: { kind: "goal" as const, id: "g1" },
    amountPaise: 1000,
    date: today,
    today,
  };

  it("allows a valid transfer", () => {
    expect(validateTransfer(base)).toBeNull();
  });

  it("asks for both ends", () => {
    expect(validateTransfer({ ...base, from: null })).toBe("Choose where the money comes from.");
    expect(validateTransfer({ ...base, to: null })).toBe("Choose where the money goes.");
  });

  it("refuses the same place at both ends, but allows the same id under two different kinds", () => {
    expect(validateTransfer({ ...base, to: { kind: "account", id: "bank" } })).toBe("Choose two different places.");
    expect(validateTransfer({ ...base, from: { kind: "account", id: "x" }, to: { kind: "goal", id: "x" } })).toBeNull();
  });

  it("needs a whole amount above zero", () => {
    expect(validateTransfer({ ...base, amountPaise: 0 })).toBe("Enter an amount above zero.");
    expect(validateTransfer({ ...base, amountPaise: -500 })).toBe("Enter an amount above zero.");
    expect(validateTransfer({ ...base, amountPaise: 10.5 })).toBe("Enter an amount above zero.");
  });

  it("needs a real date that is not in the future", () => {
    expect(validateTransfer({ ...base, date: "2027-1-5" })).toBe("Enter a valid date.");
    expect(validateTransfer({ ...base, date: "2027-01-21" })).toBe("That date is in the future.");
    expect(validateTransfer({ ...base, date: today })).toBeNull();
  });

  it("a goal or an investment cannot give out more than it holds", () => {
    const fromGoal = { ...base, from: { kind: "goal" as const, id: "g1" }, to: { kind: "account" as const, id: "bank" } };
    expect(validateTransfer({ ...fromGoal, amountPaise: 5000, fromHeldPaise: 4000 })).toBe("That goal does not have that much saved.");
    expect(validateTransfer({ ...fromGoal, amountPaise: 4000, fromHeldPaise: 4000 })).toBeNull();

    const fromInvestment = { ...base, from: { kind: "investment" as const, id: "i1" }, to: { kind: "account" as const, id: "bank" } };
    expect(validateTransfer({ ...fromInvestment, amountPaise: 5000, fromHeldPaise: 4000 })).toBe(
      "That investment does not have that much put in.",
    );
  });

  it("an account is not limited, because a card or an overdraft can go below zero", () => {
    expect(validateTransfer({ ...base, amountPaise: 999999999, fromHeldPaise: 0 })).toBeNull();
  });
});

describe("net worth", () => {
  type Input = Parameters<typeof netWorth>[0];
  const nw = (p: Partial<Input>) =>
    netWorth({
      accounts: [],
      accountBalance: new Map(),
      goalSaved: new Map(),
      investments: [],
      lentOutstandingPaise: 0,
      borrowedOutstandingPaise: 0,
      emiLeftPaise: 0,
      ...p,
    });
  const ACCOUNTS = [
    { id: "bank", kind: "bank" },
    { id: "card", kind: "credit_card" },
  ];

  it("adds accounts, goals, live investments and lent money as assets, and owed money, borrowed money and EMIs as liabilities", () => {
    const r = nw({
      accounts: [...ACCOUNTS, { id: "wallet", kind: "wallet" }],
      accountBalance: new Map([
        ["bank", 100000],
        ["card", -30000],
        ["wallet", 5000],
      ]),
      goalSaved: new Map([["g", 20000]]),
      investments: [
        { id: "i1", archived: false, current_value_paise: 50000 },
        { id: "i2", archived: true, current_value_paise: 99999 },
      ],
      lentOutstandingPaise: 10000,
      borrowedOutstandingPaise: 15000,
      emiLeftPaise: 40000,
    });
    expect(r.assets).toEqual({ accountsPositive: 105000, goals: 20000, investments: 50000, lent: 10000, total: 185000 });
    expect(r.liabilities).toEqual({ creditCardsOwed: 30000, borrowed: 15000, emis: 40000, total: 85000 });
    expect(r.netPaise).toBe(100000);
  });

  it("paying a credit card from the bank does not change net worth", () => {
    const before = nw({ accounts: ACCOUNTS, accountBalance: new Map([["bank", 100000], ["card", -30000]]) });
    const after = nw({ accounts: ACCOUNTS, accountBalance: new Map([["bank", 70000], ["card", 0]]) });
    expect(after.netPaise).toBe(before.netPaise);
  });

  it("moving money into a savings goal does not change net worth", () => {
    const before = nw({ accounts: ACCOUNTS, accountBalance: new Map([["bank", 100000], ["card", 0]]) });
    const after = nw({ accounts: ACCOUNTS, accountBalance: new Map([["bank", 80000], ["card", 0]]), goalSaved: new Map([["g", 20000]]) });
    expect(after.netPaise).toBe(before.netPaise);
  });

  it("paying an EMI installment from the bank does not change net worth", () => {
    const before = nw({ accounts: ACCOUNTS, accountBalance: new Map([["bank", 100000], ["card", 0]]), emiLeftPaise: 500000 });
    const after = nw({ accounts: ACCOUNTS, accountBalance: new Map([["bank", 95000], ["card", 0]]), emiLeftPaise: 495000 });
    expect(after.netPaise).toBe(before.netPaise);
  });

  it("an archived account still counts, because its money is real", () => {
    const r = nw({ accounts: [{ id: "old", kind: "bank" }], accountBalance: new Map([["old", 7000]]) });
    expect(r.netPaise).toBe(7000);
  });
});

describe("receipt photos", () => {
  it("accepts JPG, PNG and WebP up to 5 MB", () => {
    expect(validateReceipt({ type: "image/jpeg", size: 1024 })).toBeNull();
    expect(validateReceipt({ type: "image/png", size: 1024 })).toBeNull();
    expect(validateReceipt({ type: "image/webp", size: RECEIPT_MAX_BYTES })).toBeNull();
  });

  it("rejects other types, empty files and files over 5 MB, with a reason", () => {
    expect(validateReceipt({ type: "application/pdf", size: 1024 })).toBe("Use a JPG, PNG or WebP photo.");
    expect(validateReceipt({ type: "constructor", size: 1024 })).toBe("Use a JPG, PNG or WebP photo.");
    expect(validateReceipt({ type: "image/png", size: 0 })).toBe("That file is empty.");
    expect(validateReceipt({ type: "image/png", size: RECEIPT_MAX_BYTES + 1 })).toBe("That photo is larger than 5 MB. Try a smaller photo.");
  });

  it("stores each file in its owner's folder, named by entry", () => {
    expect(receiptPath("u1", "e1", "image/png", "r1")).toBe("u1/e1/r1.png");
    expect(() => receiptPath("u1", "e1", "constructor", "r1")).toThrow();
  });

  it("only the owner's own folder counts as theirs", () => {
    expect(ownsReceipt("u1/e1/r1.png", "u1")).toBe(true);
    expect(ownsReceipt("u10/e1/r1.png", "u1")).toBe(false);
  });
});

describe("month arithmetic", () => {
  it("finds the first day of a month and the number of days in it", () => {
    expect(monthStartOf("2027-01-14")).toBe("2027-01-01");
    expect(daysInMonthOf("2028-02-10")).toBe(29);
    expect(daysInMonthOf("2027-02-10")).toBe(28);
    expect(daysInMonthOf("2027-12-01")).toBe(31);
  });

  it("moves across year ends", () => {
    expect(addMonths("2027-11-01", 3)).toBe("2028-02-01");
    expect(addMonths("2027-01-01", -1)).toBe("2026-12-01");
  });

  it("counts whole months between dates in both directions", () => {
    expect(monthsBetween("2027-01-31", "2027-03-01")).toBe(2);
    expect(monthsBetween("2027-03-01", "2027-01-31")).toBe(-2);
  });
});
