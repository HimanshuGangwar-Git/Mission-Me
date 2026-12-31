import { describe, expect, it } from "vitest";
import { calculateSafeToSpend } from "@/lib/safeToSpend";

const base = {
  incomePaise: 12500000, // ₹1,25,000
  savingsTargetPaise: 2500000, // ₹25,000
  fixedBillsPaise: 1500000, // ₹15,000
  flexibleSpentBeforeTodayPaise: 0,
  flexibleSpentTodayPaise: 0,
  today: "2027-01-14",
};

describe("safe to spend", () => {
  it("is not set when income is missing", () => {
    expect(calculateSafeToSpend({ ...base, incomePaise: null })).toEqual({ status: "not_set" });
  });

  it("divides the pool by days left including today", () => {
    // pool = 125000 - 25000 - 15000 = 85000 rupees; days left = 31 - 14 + 1 = 18
    const r = calculateSafeToSpend(base);
    expect(r.status).toBe("ok");
    if (r.status === "not_set") throw new Error("unexpected");
    expect(r.daysLeft).toBe(18);
    expect(r.perDayPaise).toBe(Math.floor(8500000 / 18));
    expect(r.safePaise).toBe(Math.floor(8500000 / 18));
  });

  it("subtracts today's flexible spending", () => {
    const r = calculateSafeToSpend({ ...base, flexibleSpentTodayPaise: 50000 });
    if (r.status === "not_set") throw new Error("unexpected");
    expect(r.safePaise).toBe(Math.floor(8500000 / 18) - 50000);
  });

  it("uses only 1 day left on the last day of the month", () => {
    const r = calculateSafeToSpend({ ...base, today: "2027-01-31", flexibleSpentBeforeTodayPaise: 1000000 });
    if (r.status === "not_set") throw new Error("unexpected");
    expect(r.daysLeft).toBe(1);
    expect(r.poolPaise).toBe(8500000 - 1000000);
    expect(r.safePaise).toBe(7500000);
  });

  it("handles February in a non-leap year", () => {
    const r = calculateSafeToSpend({ ...base, today: "2027-02-28" });
    if (r.status === "not_set") throw new Error("unexpected");
    expect(r.daysLeft).toBe(1);
  });

  it("shows overspending plainly, by how much", () => {
    // pool 85000 rupees, already spent 84,000 before today, 1,000 more today
    const r = calculateSafeToSpend({
      ...base,
      today: "2027-01-31",
      flexibleSpentBeforeTodayPaise: 8400000,
      flexibleSpentTodayPaise: 200000,
    });
    if (r.status === "not_set") throw new Error("unexpected");
    expect(r.status).toBe("over");
    expect(r.safePaise).toBe(100000 - 200000);
    expect(r.overByPaise).toBe(100000);
  });

  it("reports no overspend when safe is zero or above", () => {
    const r = calculateSafeToSpend({ ...base, flexibleSpentTodayPaise: 0 });
    if (r.status === "not_set") throw new Error("unexpected");
    expect(r.overByPaise).toBe(0);
  });
});
