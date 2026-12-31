import { describe, expect, it } from "vitest";
import { parseQuickAdd } from "@/lib/quickAdd";

// Today is Thursday 14 Jan 2027, so "tomorrow" is 15 Jan and "monday" is 18 Jan.
const TODAY = "2027-01-14";

type Case = { input: string; expect: Record<string, unknown> };

const cases: Case[] = [
  { input: "lunch 250 upi", expect: { type: "expense", title: "lunch", amountPaise: 25000, category: "Food", paymentMode: "UPI" } },
  { input: "call bank tomorrow 11am", expect: { type: "task", title: "call bank", dueDate: "2027-01-15", dueTime: "11:00" } },
  { input: "worked on budget report 2h", expect: { type: "work", title: "budget report", minutes: 120 } },
  { input: "ran 4 km", expect: { type: "workout", distanceKm: 4 } },
  { input: "reel idea: morning routine", expect: { type: "idea", title: "morning routine", platform: "Reel" } },
  { input: "dinner 380 cash", expect: { type: "expense", title: "dinner", amountPaise: 38000, category: "Food", paymentMode: "Cash" } },
  { input: "₹80 auto", expect: { type: "expense", title: "auto", amountPaise: 8000, category: "Transport" } },
  { input: "spent 1,250 on groceries gpay", expect: { type: "expense", amountPaise: 125000, category: "Food", paymentMode: "UPI" } },
  { input: "water 500ml", expect: { type: "water", waterMl: 500 } },
  { input: "2 glasses water", expect: { type: "water", waterMl: 500 } },
  { input: "water 1.5l", expect: { type: "water", waterMl: 1500 } },
  { input: "coffee 120", expect: { type: "expense", amountPaise: 12000, category: "Food" } },
  { input: "uber 340 card", expect: { type: "expense", amountPaise: 34000, category: "Transport", paymentMode: "Card" } },
  { input: "idea: budget tracker", expect: { type: "idea", title: "budget tracker", platform: undefined } },
  { input: "short idea: day in my life", expect: { type: "idea", platform: "Short" } },
  { input: "pay rent 15000 bank", expect: { type: "expense", title: "pay rent", amountPaise: 1500000, category: "Bills", paymentMode: "Bank" } },
  { input: "gym 1h", expect: { type: "workout", minutes: 60 } },
  { input: "jog 30 min", expect: { type: "workout", minutes: 30 } },
  { input: "meeting with client 45 min", expect: { type: "work", minutes: 45 } },
  { input: "email priya tomorrow", expect: { type: "task", title: "email priya", dueDate: "2027-01-15" } },
  { input: "buy milk", expect: { type: "task", title: "buy milk" } },
  { input: "book doctor monday 4pm", expect: { type: "task", title: "book doctor", dueDate: "2027-01-18", dueTime: "16:00" } },
  { input: "renew passport 14 feb", expect: { type: "task", dueDate: "2027-02-14" } },
  { input: "xyz", expect: { type: "unsure" } },
  { input: "random thoughts about life", expect: { type: "unsure" } },
  { input: "", expect: { type: "unsure" } },
  { input: "watched movie 500 upi", expect: { type: "expense", amountPaise: 50000, category: "Fun", paymentMode: "UPI" } },
  { input: "electricity bill 2300 netbanking", expect: { type: "expense", amountPaise: 230000, category: "Bills", paymentMode: "Bank" } },
  { input: "spent 300", expect: { type: "expense", amountPaise: 30000, category: "Other" } },
  { input: "medicine 120 cash", expect: { type: "expense", amountPaise: 12000, category: "Health", paymentMode: "Cash" } },
  { input: "ran 10k", expect: { type: "workout", distanceKm: 10 } },
  { input: "cab to office ₹250 upi", expect: { type: "expense", amountPaise: 25000, category: "Transport", paymentMode: "UPI" } },
  { input: "reel idea: 3 tips for focus", expect: { type: "idea", platform: "Reel" } },
  { input: "finish report by 5pm", expect: { type: "task", dueTime: "17:00" } },
  { input: "lunch with team 40 mins", expect: { type: "unsure" } },
  { input: "worked on proposal tomorrow", expect: { type: "task", dueDate: "2027-01-15" } },
  { input: "ideas for the weekend", expect: { type: "unsure" } },
];

describe("parseQuickAdd (rules-based, 30+ examples)", () => {
  it.each(cases)("parses '$input'", ({ input, expect: want }) => {
    const got = parseQuickAdd(input, TODAY) as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(want)) {
      expect(got[key], `field ${key}`).toEqual(value);
    }
  });

  it("has at least 30 examples", () => {
    expect(cases.length).toBeGreaterThanOrEqual(30);
  });
});
