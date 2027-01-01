import { describe, expect, it } from "vitest";
import { calculateSafeToSpend } from "@/lib/safeToSpend";
import {
  commitmentsForMonth,
  dueDateFor,
  emiLeftPaise,
  flexibleSpent,
  isDueInMonth,
  paymentsLeft,
} from "@/lib/finance/commitments";
import { monthStartOf } from "@/lib/finance/dates";
import type { MoneyEntryRow, ObligationRow } from "@/lib/types";

let seq = 0;
function entry(p: Partial<MoneyEntryRow> & Pick<MoneyEntryRow, "kind" | "amount_paise" | "entry_date">): MoneyEntryRow {
  seq += 1;
  return {
    id: `e${seq}`,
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

function bill(p: Partial<ObligationRow> & Pick<ObligationRow, "id" | "amount_paise">): ObligationRow {
  return {
    name: "Rent",
    kind: "bill",
    frequency: "monthly",
    due_day: 5,
    start_month: "2027-01-01",
    installments: null,
    category: "Bills",
    note: "",
    archived: false,
    created_at: "",
    updated_at: "",
    ...p,
  };
}

describe("when a bill is due", () => {
  it("a monthly bill is due every month from its first month", () => {
    const rent = bill({ id: "r", amount_paise: 100 });
    expect(isDueInMonth(rent, "2027-01-01")).toBe(true);
    expect(isDueInMonth(rent, "2027-12-01")).toBe(true);
    expect(isDueInMonth(rent, "2026-12-01")).toBe(false);
  });

  it("a quarterly bill is due every third month", () => {
    const b = bill({ id: "q", amount_paise: 100, frequency: "quarterly" });
    expect(isDueInMonth(b, "2027-01-01")).toBe(true);
    expect(isDueInMonth(b, "2027-02-01")).toBe(false);
    expect(isDueInMonth(b, "2027-04-01")).toBe(true);
  });

  it("a yearly bill is due once a year", () => {
    const b = bill({ id: "y", amount_paise: 100, frequency: "yearly" });
    expect(isDueInMonth(b, "2027-07-01")).toBe(false);
    expect(isDueInMonth(b, "2028-01-01")).toBe(true);
  });

  it("an EMI stops after its last installment", () => {
    const emi = bill({ id: "e", amount_paise: 100, kind: "emi", installments: 3 });
    expect(isDueInMonth(emi, "2027-03-01")).toBe(true);
    expect(isDueInMonth(emi, "2027-04-01")).toBe(false);
  });

  it("an archived bill is never due", () => {
    expect(isDueInMonth(bill({ id: "x", amount_paise: 100, archived: true }), "2027-01-01")).toBe(false);
  });

  it("uses the last day of a short month for a due day of 31", () => {
    expect(dueDateFor(31, "2027-02-01")).toBe("2027-02-28");
    expect(dueDateFor(31, "2027-04-01")).toBe("2027-04-30");
    expect(dueDateFor(5, "2027-01-01")).toBe("2027-01-05");
  });
});

describe("fixed spending counts each bill once", () => {
  const rent = bill({ id: "rent", amount_paise: 1000000 });
  const plan = (entries: MoneyEntryRow[], today: string) =>
    commitmentsForMonth({ obligations: [rent], entries, monthKey: "2027-01-01", today });

  it("an unpaid bill is fixed spending and is due before its due date", () => {
    const p = plan([], "2027-01-03");
    expect(p.fixedPaise).toBe(1000000);
    expect(p.lines[0]).toMatchObject({ status: "due", dueDate: "2027-01-05", remainingPaise: 1000000 });
  });

  it("an unpaid bill past its due date is overdue", () => {
    expect(plan([], "2027-01-14").lines[0]?.status).toBe("overdue");
  });

  it("a paid bill is counted once, and its payment is not flexible spending", () => {
    const payment = entry({ kind: "expense", amount_paise: 1000000, entry_date: "2027-01-04", obligation_id: "rent" });
    const p = plan([payment], "2027-01-14");
    expect(p.fixedPaise).toBe(1000000);
    expect(p.lines[0]).toMatchObject({ status: "paid", remainingPaise: 0 });
    expect(flexibleSpent([payment], "2027-01-01", "2027-01-14")).toEqual({ beforeTodayPaise: 0, todayPaise: 0 });
  });

  it("a part payment still counts the full bill, and the rest stays due", () => {
    const part = entry({ kind: "expense", amount_paise: 400000, entry_date: "2027-01-02", obligation_id: "rent" });
    const p = plan([part], "2027-01-03");
    expect(p.fixedPaise).toBe(1000000);
    expect(p.lines[0]).toMatchObject({ status: "partial", committedPaise: 1000000, remainingPaise: 600000 });
  });

  it("a part payment past the due date is overdue", () => {
    const part = entry({ kind: "expense", amount_paise: 400000, entry_date: "2027-01-02", obligation_id: "rent" });
    expect(plan([part], "2027-01-14").lines[0]?.status).toBe("overdue");
  });

  it("an overpayment counts the amount actually paid", () => {
    const over = entry({ kind: "expense", amount_paise: 1200000, entry_date: "2027-01-02", obligation_id: "rent" });
    const p = plan([over], "2027-01-14");
    expect(p.fixedPaise).toBe(1200000);
    expect(p.lines[0]?.status).toBe("paid");
  });

  it("a payment made before the bill is due counts in the month it was paid", () => {
    const feb = bill({ id: "gym", amount_paise: 500000, start_month: "2027-02-01" });
    const early = entry({ kind: "expense", amount_paise: 500000, entry_date: "2027-01-28", obligation_id: "gym" });
    const jan = commitmentsForMonth({ obligations: [feb], entries: [early], monthKey: "2027-01-01", today: "2027-01-28" });
    expect(jan.fixedPaise).toBe(500000);
    const febPlan = commitmentsForMonth({ obligations: [feb], entries: [early], monthKey: "2027-02-01", today: "2027-02-01" });
    expect(febPlan.fixedPaise).toBe(500000);
    expect(febPlan.lines[0]?.paidPaise).toBe(0);
  });

  it("a bill that is neither due nor paid this month is left out", () => {
    const feb = bill({ id: "gym", amount_paise: 500000, start_month: "2027-02-01" });
    expect(commitmentsForMonth({ obligations: [feb], entries: [], monthKey: "2027-01-01", today: "2027-01-10" })).toEqual({ fixedPaise: 0, lines: [] });
  });

  it("a payment with no bill link is flexible spending", () => {
    const entries = [
      entry({ kind: "expense", amount_paise: 20000, entry_date: "2027-01-03" }),
      entry({ kind: "expense", amount_paise: 15000, entry_date: "2027-01-14" }),
      entry({ kind: "expense", amount_paise: 100000, entry_date: "2027-01-05", obligation_id: "rent" }),
      entry({ kind: "income", amount_paise: 50000, entry_date: "2027-01-02" }),
      entry({ kind: "expense", amount_paise: 7000, entry_date: "2027-02-01" }),
      entry({ kind: "expense", amount_paise: 9000, entry_date: "2027-01-20" }),
    ];
    expect(flexibleSpent(entries, "2027-01-01", "2027-01-14")).toEqual({ beforeTodayPaise: 20000, todayPaise: 15000 });
  });
});

describe("safe to spend at month start, month end and when overspent", () => {
  // Income ₹1,00,000, savings target ₹10,000, rent ₹20,000 due on the 1st.
  const INCOME = 10000000;
  const SAVINGS = 1000000;
  const rent = bill({ id: "rent", amount_paise: 2000000, due_day: 1 });

  function safeFor(today: string, entries: MoneyEntryRow[]) {
    const monthKey = monthStartOf(today);
    const plan = commitmentsForMonth({ obligations: [rent], entries, monthKey, today });
    const flex = flexibleSpent(entries, monthKey, today);
    return calculateSafeToSpend({
      incomePaise: INCOME,
      savingsTargetPaise: SAVINGS,
      fixedBillsPaise: plan.fixedPaise,
      flexibleSpentBeforeTodayPaise: flex.beforeTodayPaise,
      flexibleSpentTodayPaise: flex.todayPaise,
      today,
    });
  }

  it("on the first of the month, the whole month is ahead", () => {
    const result = safeFor("2027-01-01", []);
    expect(result).toEqual({
      status: "ok",
      safePaise: 225806,
      overByPaise: 0,
      perDayPaise: 225806,
      daysLeft: 31,
      poolPaise: 7000000,
    });
  });

  it("paying the rent on the first changes nothing: it is not counted twice", () => {
    const paid = entry({ kind: "expense", amount_paise: 2000000, entry_date: "2027-01-01", obligation_id: "rent" });
    expect(safeFor("2027-01-01", [paid])).toEqual(safeFor("2027-01-01", []));
  });

  it("on the last day of the month, what is left is all for today", () => {
    const entries = [
      entry({ kind: "expense", amount_paise: 5000000, entry_date: "2027-01-10" }),
      entry({ kind: "expense", amount_paise: 2000000, entry_date: "2027-01-02", obligation_id: "rent" }),
      entry({ kind: "expense", amount_paise: 300000, entry_date: "2027-01-31" }),
    ];
    const result = safeFor("2027-01-31", entries);
    expect(result).toMatchObject({ status: "ok", daysLeft: 1, poolPaise: 2000000, perDayPaise: 2000000, safePaise: 1700000 });
  });

  it("the last day gives the same answer whether or not the rent is paid", () => {
    const base = [entry({ kind: "expense", amount_paise: 5000000, entry_date: "2027-01-10" })];
    const withPayment = [...base, entry({ kind: "expense", amount_paise: 2000000, entry_date: "2027-01-02", obligation_id: "rent" })];
    expect(safeFor("2027-01-31", withPayment)).toEqual(safeFor("2027-01-31", base));
  });

  it("when overspent, the result is negative and shows how much over", () => {
    const entries = [entry({ kind: "expense", amount_paise: 8000000, entry_date: "2027-01-05" })];
    const result = safeFor("2027-01-20", entries);
    expect(result).toMatchObject({ status: "over", daysLeft: 12, poolPaise: -1000000, perDayPaise: -83334, safePaise: -83334, overByPaise: 83334 });
  });

  it("spending today on top of an overspend adds to how much over", () => {
    const entries = [
      entry({ kind: "expense", amount_paise: 8000000, entry_date: "2027-01-05" }),
      entry({ kind: "expense", amount_paise: 100000, entry_date: "2027-01-20" }),
    ];
    expect(safeFor("2027-01-20", entries)).toMatchObject({ status: "over", safePaise: -183334, overByPaise: 183334 });
  });

  it("an overspend stays the same whether or not the rent is paid", () => {
    const base = [entry({ kind: "expense", amount_paise: 8000000, entry_date: "2027-01-05" })];
    const paid = [...base, entry({ kind: "expense", amount_paise: 2000000, entry_date: "2027-01-03", obligation_id: "rent" })];
    expect(safeFor("2027-01-20", paid)).toEqual(safeFor("2027-01-20", base));
  });
});

describe("EMIs: payments left and money still owed", () => {
  const emi = bill({ id: "car", kind: "emi", amount_paise: 500000, installments: 12, start_month: "2027-01-01" });

  it("counts the payments left, with this month included while it is unpaid", () => {
    expect(paymentsLeft(emi, "2027-01-01", false)).toBe(12);
    expect(paymentsLeft(emi, "2027-01-01", true)).toBe(11);
    expect(paymentsLeft(emi, "2027-03-01", false)).toBe(10);
    expect(paymentsLeft(emi, "2027-03-01", true)).toBe(9);
  });

  it("is zero after the last installment", () => {
    expect(paymentsLeft(emi, "2028-02-01", false)).toBe(0);
  });

  it("works out money still owed as the amount times the payments left", () => {
    expect(emiLeftPaise(emi, "2027-03-01", false)).toBe(5000000);
  });

  it("counts quarterly installments", () => {
    const q = bill({ id: "q", kind: "emi", amount_paise: 100, installments: 4, frequency: "quarterly", start_month: "2027-01-01" });
    expect(paymentsLeft(q, "2027-02-01", false)).toBe(3);
    expect(paymentsLeft(q, "2027-04-01", false)).toBe(3);
    expect(paymentsLeft(q, "2027-04-01", true)).toBe(2);
  });

  it("has no end when there is no number of installments", () => {
    const open = bill({ id: "open", kind: "subscription", amount_paise: 100 });
    expect(paymentsLeft(open, "2027-03-01", false)).toBeNull();
    expect(emiLeftPaise(open, "2027-03-01", false)).toBeNull();
  });
});
