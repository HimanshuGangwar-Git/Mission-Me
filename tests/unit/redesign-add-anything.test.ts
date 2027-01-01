import { describe, expect, it } from "vitest";
import { classifyAnything, type AnythingKind, type AnythingResult } from "@/lib/addAnything";

const TZ = "Asia/Kolkata";
// Thursday 14 Jan 2027 at 10:00 in Kolkata.
const NOW = Date.UTC(2027, 0, 14, 4, 30);
// Thursday 14 Jan 2027 at 20:00 in Kolkata, so the evening has already passed.
const NOW_EVENING = Date.UTC(2027, 0, 14, 14, 30);
// 20:00 UTC on 14 Jan is already 01:30 on 15 Jan in Kolkata.
const NOW_UTC_EVENING = Date.UTC(2027, 0, 14, 20, 0);

/** A Kolkata wall-clock time such as "2027-01-15 11:00" as a UTC timestamp. The offset is fixed at +05:30. */
function ist(when: string): number {
  return Date.parse(`${when.replace(" ", "T")}:00+05:30`);
}

function classify(line: string, now: number = NOW): AnythingResult {
  return classifyAnything(line, now, TZ);
}

type Row = {
  line: string;
  kind: AnythingKind;
  title?: string;
  when?: string;
  end?: string;
  minutes?: number;
  amountPaise?: number;
  paymentMode?: string;
  category?: string;
  now?: number;
};

const rows: Row[] = [
  // Reminders: a clock time, with "tomorrow", "today" or a weekday.
  { line: "call the bank tomorrow 11am", kind: "reminder", title: "Call the bank", when: "2027-01-15 11:00" },
  { line: "dentist tomorrow 9:30 am", kind: "reminder", title: "Dentist", when: "2027-01-15 09:30" },
  { line: "remind me to call mom at 6pm", kind: "reminder", title: "Remind me to call mom", when: "2027-01-14 18:00" },
  { line: "book doctor monday 4pm", kind: "reminder", title: "Book doctor", when: "2027-01-18 16:00" },
  { line: "today 6pm", kind: "reminder", title: "Reminder", when: "2027-01-14 18:00" },
  { line: "day after tomorrow 9am call landlord", kind: "reminder", title: "Call landlord", when: "2027-01-16 09:00" },
  { line: "lunch with Riya tomorrow 1pm", kind: "reminder", title: "Lunch with Riya", when: "2027-01-15 13:00" },
  { line: "meeting tomorrow 3pm", kind: "reminder", title: "Meeting", when: "2027-01-15 15:00" },
  { line: "call mom at 9am", kind: "reminder", title: "Call mom", when: "2027-01-15 09:00", now: NOW_EVENING },
  { line: "tomorrow 11am", kind: "reminder", title: "Reminder", when: "2027-01-15 11:00" },
  // A date word without a time is not a reminder: it is a task.
  { line: "call the bank tomorrow", kind: "task", title: "Call the bank tomorrow" },

  // Events: a meeting or "with <name>", plus a weekday or a time range.
  { line: "meeting with Rahul Monday 3 to 4pm", kind: "event", title: "Meeting with Rahul", when: "2027-01-18 15:00", end: "2027-01-18 16:00" },
  { line: "meeting monday 10am", kind: "event", title: "Meeting", when: "2027-01-18 10:00", end: "2027-01-18 11:00" },
  { line: "standup with team 9 to 9:15am", kind: "event", title: "Standup with team", when: "2027-01-15 09:00", end: "2027-01-15 09:15" },
  { line: "meeting thursday 3pm", kind: "event", title: "Meeting", when: "2027-01-14 15:00", end: "2027-01-14 16:00" },
  { line: "meeting thursday 3pm", kind: "event", title: "Meeting", when: "2027-01-21 15:00", end: "2027-01-21 16:00", now: NOW_EVENING },
  { line: "meeting with Priya 11-12pm", kind: "event", title: "Meeting with Priya", when: "2027-01-14 11:00", end: "2027-01-14 12:00" },

  // Notes and ideas with a prefix.
  { line: "note: gift for Riya", kind: "note", title: "Gift for Riya" },
  { line: "note buy a gift card for Riya", kind: "note", title: "Buy a gift card for Riya" },
  { line: "idea: budget tracker app", kind: "note", title: "Budget tracker app" },

  // Timers.
  { line: "timer 25", kind: "timer", title: "Timer", minutes: 25 },
  { line: "timer 10 min", kind: "timer", title: "Timer", minutes: 10 },
  { line: "timer", kind: "timer", title: "Timer", minutes: 25 },
  { line: "timer 2 hours", kind: "timer", title: "Timer", minutes: 120 },

  // Content ideas.
  { line: "reel idea: morning routine", kind: "content", title: "Morning routine" },
  { line: "youtube idea: how I budget", kind: "content", title: "How I budget" },
  { line: "post: about my trip", kind: "content", title: "About my trip" },
  { line: "reel idea morning routine", kind: "content", title: "Morning routine" },

  // Expenses: whole paise, payment mode and category.
  { line: "lunch 250 upi", kind: "expense", title: "Lunch", amountPaise: 25000, paymentMode: "UPI", category: "Food" },
  { line: "lunch 12.5", kind: "expense", title: "Lunch", amountPaise: 1250, category: "Food" },
  { line: "coffee 120", kind: "expense", title: "Coffee", amountPaise: 12000, category: "Food" },
  { line: "₹80 auto", kind: "expense", title: "Auto", amountPaise: 8000, category: "Travel" },
  { line: "spent 1,250 on groceries gpay", kind: "expense", title: "Groceries", amountPaise: 125000, paymentMode: "UPI", category: "Food" },
  { line: "uber 340 card", kind: "expense", title: "Uber", amountPaise: 34000, paymentMode: "Card", category: "Travel" },
  { line: "pay rent 15000 bank", kind: "expense", title: "Pay rent", amountPaise: 1500000, paymentMode: "Bank", category: "Bills" },
  { line: "electricity bill 2300 netbanking", kind: "expense", title: "Electricity bill", amountPaise: 230000, paymentMode: "Bank", category: "Bills" },
  { line: "cab to office ₹250 upi", kind: "expense", title: "Cab to office", amountPaise: 25000, paymentMode: "UPI", category: "Travel" },
  { line: "bought shoes 1999 cash", kind: "expense", title: "Shoes", amountPaise: 199900, paymentMode: "Cash", category: "Shopping" },
  { line: "medicine 120 cash", kind: "expense", title: "Medicine", amountPaise: 12000, paymentMode: "Cash", category: "Other" },
  { line: "Rs 500 petrol", kind: "expense", title: "Petrol", amountPaise: 50000, category: "Travel" },
  { line: "₹1,20,000 rent", kind: "expense", title: "Rent", amountPaise: 12000000, category: "Bills" },
  { line: "groceries 1450.75 card", kind: "expense", title: "Groceries", amountPaise: 145075, paymentMode: "Card", category: "Food" },
  { line: "metro 30 cash", kind: "expense", title: "Metro", amountPaise: 3000, paymentMode: "Cash", category: "Travel" },
  { line: "recharge 239 upi", kind: "expense", title: "Recharge", amountPaise: 23900, paymentMode: "UPI", category: "Bills" },
  { line: "Dinner 800 upi with friends", kind: "expense", title: "Dinner with friends", amountPaise: 80000, paymentMode: "UPI", category: "Food" },
  { line: "tea 20 cash", kind: "expense", title: "Tea", amountPaise: 2000, paymentMode: "Cash", category: "Food" },
  { line: "buy milk 60 upi", kind: "expense", title: "Buy milk", amountPaise: 6000, paymentMode: "UPI", category: "Other" },

  // Work sessions, with minutes from the duration.
  { line: "worked on budget report 2h", kind: "work", title: "Budget report", minutes: 120 },
  { line: "focus 45 min", kind: "work", title: "Work", minutes: 45 },
  { line: "deep work 1.5 hours", kind: "work", title: "Deep work", minutes: 90 },
  { line: "worked 8 hours", kind: "work", title: "Work", minutes: 480 },

  // Health.
  { line: "water 500ml", kind: "health", title: "Water 500ml" },
  { line: "2 glasses water", kind: "health", title: "2 glasses water" },
  { line: "ran 4 km", kind: "health", title: "Ran 4 km" },
  { line: "gym 1h", kind: "health", title: "Gym 1h", minutes: 60 },
  { line: "jog 30 min", kind: "health", title: "Jog 30 min", minutes: 30 },
  { line: "slept 7 hours", kind: "health", title: "Slept 7 hours", minutes: 420 },
  { line: "feeling tired today", kind: "health", title: "Feeling tired today" },
  { line: "mood low", kind: "health", title: "Mood low" },

  // Tasks: anything else with text.
  { line: "buy milk", kind: "task", title: "Buy milk" },
  { line: "call mom", kind: "task", title: "Call mom" },
  { line: "email priya tomorrow", kind: "task", title: "Email priya tomorrow" },
  { line: "renew passport 14 feb", kind: "task", title: "Renew passport 14 feb" },
  { line: "Room 101", kind: "task", title: "Room 101" },
  { line: "hello there", kind: "task", title: "Hello there" },
];

/** Unclear or ambiguous lines. Each must give "unclear", or a task or note with alternatives. */
const AMBIGUOUS = [
  "hmm", "asdf", "???", "   ", "1", "x", "ok", "maybe later", "call", "stuff", "250", "12 13 14",
  "!!!", "the", "note:", "tomorrow", "today", "—", "🙂",
];

describe("classifyAnything: example lines", () => {
  it.each(rows)("classifies '$line'", (row) => {
    const got = classify(row.line, row.now ?? NOW);
    expect(got.kind).toBe(row.kind);
    if (row.title !== undefined) expect(got.title).toBe(row.title);
    if (row.when !== undefined) expect(got.whenMs).toBe(ist(row.when));
    if (row.end !== undefined) expect(got.endMs).toBe(ist(row.end));
    if (row.minutes !== undefined) expect(got.minutes).toBe(row.minutes);
    if (row.amountPaise !== undefined) expect(got.amountPaise).toBe(row.amountPaise);
    if (row.paymentMode !== undefined) expect(got.paymentMode).toBe(row.paymentMode);
    if (row.category !== undefined) expect(got.category).toBe(row.category);
  });

  it("has at least 50 example lines", () => {
    expect(rows.length).toBeGreaterThanOrEqual(50);
  });
});

describe("classifyAnything: wording", () => {
  it("explains a reminder in plain English", () => {
    expect(classify("call the bank tomorrow 11am").explanation).toBe("Saved as a reminder for tomorrow at 11:00 am.");
  });

  it("explains an event with its weekday and both times", () => {
    expect(classify("meeting with Rahul Monday 3 to 4pm").explanation).toBe(
      "Saved as an event on Monday 18 Jan from 3:00 pm to 4:00 pm.",
    );
  });
});

describe("classifyAnything: money", () => {
  it.each(rows.filter((r) => r.amountPaise !== undefined))("stores '$line' as whole paise", (row) => {
    const { amountPaise } = classify(row.line);
    expect(Number.isInteger(amountPaise)).toBe(true);
    expect(amountPaise).toBe(row.amountPaise);
  });

  it("turns 12.5 rupees into 1250 paise, not a decimal", () => {
    expect(classify("lunch 12.5").amountPaise).toBe(1250);
  });

  it.each(["room 101", "250", "1", "call 9876543210", "ok 2", "12 13 14"])(
    "does not read '%s' as an expense without money context",
    (line) => {
      const got = classify(line);
      expect(got.kind).not.toBe("expense");
      expect(got.amountPaise).toBeUndefined();
    },
  );
});

describe("classifyAnything: dates and time zones", () => {
  it("uses the next calendar day in Asia/Kolkata even when UTC is still the day before", () => {
    const got = classifyAnything("call the bank tomorrow 11am", NOW_UTC_EVENING, TZ);
    expect(got.whenMs).toBe(ist("2027-01-16 11:00"));
  });

  it("reads 'today' in Asia/Kolkata too", () => {
    const got = classifyAnything("dentist today 9am", NOW_UTC_EVENING, TZ);
    expect(got.whenMs).toBe(ist("2027-01-15 09:00"));
  });

  it("reads the date in the zone it is given, not the machine's", () => {
    const got = classifyAnything("call the bank tomorrow 11am", NOW_UTC_EVENING, "America/New_York");
    expect(got.whenMs).toBe(Date.parse("2027-01-15T11:00:00-05:00"));
  });
});

describe("classifyAnything: unclear and ambiguous lines", () => {
  it.each(AMBIGUOUS)("gives unclear, or a task or note with alternatives, for '%s'", (line) => {
    const got = classify(line);
    expect(["unclear", "task", "note"]).toContain(got.kind);
    expect(got.amountPaise).toBeUndefined();
    if (got.kind !== "unclear") expect(got.alternatives.length).toBeGreaterThan(0);
  });

  it.each(["", "   ", "\n\t "])("returns unclear with no title and no alternatives for %j", (line) => {
    expect(classify(line)).toEqual({ kind: "unclear", title: "", alternatives: [], explanation: expect.any(String) });
  });

  it.each(["\u0000", "₹", "rs", "::::", "99999999999999999999 upi", "timer 99999", "timer 0", "9:99 pm", "25:00", "13pm", "-", "idea:", "🙂"])(
    "does not throw on %j",
    (line) => {
      expect(() => classify(line)).not.toThrow();
    },
  );
});

describe("classifyAnything: alternatives", () => {
  const everyLine = [...rows.map((r) => r.line), ...AMBIGUOUS];

  it.each(everyLine)("never lists the chosen kind as an alternative, and explains itself: '%s'", (line) => {
    const got = classify(line);
    expect(got.alternatives).not.toContain(got.kind);
    expect(got.explanation.length).toBeGreaterThan(0);
    if (line.trim() !== "") expect(got.alternatives.length).toBeGreaterThan(0);
  });
});
