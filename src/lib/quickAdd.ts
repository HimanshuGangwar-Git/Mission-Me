// Rules-based Quick Add parser. Instant, free, works offline.
// If it is not sure, it returns type "unsure" and the UI shows type buttons
// instead of guessing.

import { addDays, parseTimeToMinutes, minutesToTime, weekdayMondayFirst } from "./time";
import { parseRupeesToPaise } from "./money";

export type QuickAddType = "expense" | "task" | "work" | "workout" | "idea" | "water" | "unsure";

export type ContentPlatform = "Reel" | "Post" | "Story" | "Short" | "Long video";

export type QuickAddDraft = {
  type: QuickAddType;
  title: string;
  amountPaise?: number;
  category?: string;
  paymentMode?: string;
  dueDate?: string; // YYYY-MM-DD
  dueTime?: string; // HH:MM
  minutes?: number;
  distanceKm?: number;
  waterMl?: number;
  platform?: ContentPlatform;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const WEEKDAY_SHORT = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

const CATEGORIES: Array<[string, RegExp]> = [
  ["Food", /\b(lunch|dinner|breakfast|snacks?|coffee|tea|chai|food|zomato|swiggy|groceries|grocery|meals?|pizza|burgers?)\b/],
  ["Transport", /\b(uber|ola|auto|rickshaw|metro|bus|train|petrol|fuel|diesel|cab|taxi|parking|toll)\b/],
  ["Shopping", /\b(shopping|clothes|shoes|amazon|flipkart|myntra)\b/],
  ["Bills", /\b(bills?|electricity|rent|wifi|internet|recharge|emi|subscription|netflix|spotify)\b/],
  ["Health", /\b(medicines?|pharmacy|doctor|clinic)\b/],
  ["Fun", /\b(movies?|games?|drinks?|concert|outing)\b/],
];

/** The category a text most likely belongs to, or null. Used for lines from a bank statement. */
export function guessCategory(text: string): string | null {
  const lower = text.toLowerCase();
  const match = CATEGORIES.find(([, re]) => re.test(lower));
  return match ? match[0] : null;
}

const PAYMENT_MODES: Array<[string, RegExp]> = [
  ["UPI", /\b(upi|gpay|phonepe|paytm)\b/],
  ["Cash", /\bcash\b/],
  ["Card", /\b(card|credit|debit)\b/],
  ["Bank", /\b(bank|netbanking|neft|imps)\b/],
  ["Wallet", /\bwallet\b/],
];

const SPEND_WORDS = /\b(spent|paid|bought|expense)\b/;
const WORKOUT_WORDS = /\b(ran|run|running|walked|walk|jog|jogged|cycled|cycling|cycle|swam|swim|gym|workout|yoga|lifted|hiit|pushups?)\b/;
const WORK_WORDS = /\b(worked|working|work on|focused|focus on|coding|wrote|writing|meeting|designed|designing)\b/;
const TASK_WORDS =
  /\b(call|buy|pay|email|mail|send|book|remind|finish|submit|meet|fix|renew|schedule|clean|pick up|visit|reply|check|follow up|prepare|review|apply|cancel|order|return|collect|drop|confirm|plan|get|do|done)\b/;

// A bare number that is not a time, date, distance, volume or duration.
const UNIT_WORDS = "am|pm|h|hrs?|hours?|mins?|minutes?|km|kms|k|ml|l|litres?|liters?|glass(?:es)?|kg|miles?|m|st|nd|rd|th";
const BARE_NUMBER = new RegExp(
  `(?<![\\w.:])(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)(?![\\w:.])(?!\\s*(?:${UNIT_WORDS})\\b)(?!\\s*(?:${MONTHS.join("|")})[a-z]*\\b)`,
  "g",
);
const CURRENCY_NUMBER = /(?:₹|\brs\.?\s*|\binr\s*)(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:₹|\brs\b|\binr\b)/;

function titleCase(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function findAmountPaise(text: string): { paise: number; raw: string } | null {
  const cur = CURRENCY_NUMBER.exec(text);
  if (cur) {
    const num = cur[1] ?? cur[2] ?? "";
    const paise = parseRupeesToPaise(num);
    if (paise !== null && paise > 0) return { paise, raw: cur[0] };
  }
  for (const match of text.matchAll(BARE_NUMBER)) {
    const paise = parseRupeesToPaise(match[1] ?? "");
    if (paise !== null && paise > 0) return { paise, raw: match[0] };
  }
  return null;
}

function findDuration(text: string): number | undefined {
  const hours = /(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?)\b/.exec(text);
  if (hours) return Math.round(Number(hours[1]) * 60);
  const mins = /(\d+)\s*(?:m|mins?|minutes?)\b/.exec(text);
  if (mins) return Number(mins[1]);
  return undefined;
}

function findDistanceKm(text: string): number | undefined {
  const km = /(\d+(?:\.\d+)?)\s*(?:km|kms|k)\b/.exec(text);
  if (km) return Number(km[1]);
  const mi = /(\d+(?:\.\d+)?)\s*miles?\b/.exec(text);
  if (mi) return Math.round(Number(mi[1]) * 1.609 * 100) / 100;
  return undefined;
}

function findWaterMl(text: string): number | undefined {
  const ml = /(\d+(?:\.\d+)?)\s*ml\b/.exec(text);
  if (ml) return Math.round(Number(ml[1]));
  const litres = /(\d+(?:\.\d+)?)\s*(?:l|litres?|liters?)\b/.exec(text);
  if (litres) return Math.round(Number(litres[1]) * 1000);
  const glasses = /(\d+)\s*glass(?:es)?\b/.exec(text);
  if (glasses) return Number(glasses[1]) * 250;
  return undefined;
}

function findDateAndTime(text: string, today: string) {
  let dueDate: string | undefined;
  let dueTime: string | undefined;
  const matched: string[] = [];

  if (/\bday after tomorrow\b/.test(text)) {
    dueDate = addDays(today, 2);
    matched.push("day after tomorrow");
  } else if (/\btomorrow\b|\btmrw\b/.test(text)) {
    dueDate = addDays(today, 1);
    matched.push("tomorrow");
  } else if (/\btoday\b/.test(text)) {
    dueDate = today;
    matched.push("today");
  } else {
    const wd = new RegExp(`\\b(?:(?:on|this|next)\\s+)?(${WEEKDAYS.join("|")}|${WEEKDAY_SHORT.join("|")})\\b`).exec(text);
    if (wd) {
      const idx = WEEKDAYS.indexOf(wd[1]!) !== -1 ? WEEKDAYS.indexOf(wd[1]!) : WEEKDAY_SHORT.indexOf(wd[1]!);
      const todayIdx = weekdayMondayFirst(today);
      let delta = (idx - todayIdx + 7) % 7;
      if (delta === 0) delta = 7;
      dueDate = addDays(today, delta);
      matched.push(wd[0]);
    }
  }

  const monthDate = new RegExp(`\\b(\\d{1,2})\\s+(${MONTHS.join("|")})[a-z]*\\b`).exec(text);
  if (monthDate && !dueDate) {
    const day = Number(monthDate[1]);
    const month = MONTHS.indexOf(monthDate[2]!) + 1;
    const year = Number(today.slice(0, 4));
    const candidate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (day >= 1 && day <= 31 && !Number.isNaN(Date.parse(candidate))) {
      dueDate = candidate;
      matched.push(monthDate[0]);
    }
  }

  const ampm = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/.exec(text);
  if (ampm) {
    let h = Number(ampm[1]);
    const m = Number(ampm[2] ?? "0");
    if (h >= 1 && h <= 12 && m <= 59) {
      if (ampm[3] === "pm" && h !== 12) h += 12;
      if (ampm[3] === "am" && h === 12) h = 0;
      dueTime = minutesToTime(h * 60 + m);
      matched.push(ampm[0]);
    }
  } else {
    const h24 = /\bat\s+(\d{1,2}):(\d{2})\b/.exec(text);
    if (h24 && parseTimeToMinutes(`${h24[1]}:${h24[2]}`) !== null) {
      dueTime = minutesToTime(parseTimeToMinutes(`${h24[1]}:${h24[2]}`)!);
      matched.push(h24[0]);
    } else if (/\bnoon\b/.test(text)) {
      dueTime = "12:00";
      matched.push("noon");
    }
  }

  return { dueDate, dueTime, matched };
}

function stripPhrases(text: string, phrases: string[]): string {
  let out = text;
  for (const p of phrases) out = out.replace(new RegExp(escapeRegExp(p), "i"), " ");
  return titleCase(out.replace(/[:,]+/g, " ").replace(/\s+/g, " "));
}

export function parseQuickAdd(input: string, today: string): QuickAddDraft {
  const original = titleCase(input);
  const text = original.toLowerCase();

  if (text.length === 0) return { type: "unsure", title: "" };

  // 1. Content idea: "reel idea: morning routine"
  const idea = /^(reel|post|story|short|long video|video|content)?\s*idea\b\s*[:\-]?\s*(.+)$/i.exec(original);
  if (idea && idea[2]) {
    const prefix = (idea[1] ?? "").toLowerCase();
    const platform: ContentPlatform | undefined =
      prefix === "reel" ? "Reel" :
      prefix === "post" ? "Post" :
      prefix === "story" ? "Story" :
      prefix === "short" ? "Short" :
      prefix === "long video" || prefix === "video" ? "Long video" : undefined;
    return { type: "idea", title: titleCase(idea[2]), platform };
  }

  // 2. Water: "water 500ml", "2 glasses water"
  if (/\bwater\b/.test(text)) {
    const waterMl = findWaterMl(text);
    if (waterMl !== undefined) {
      return { type: "water", title: "Water", waterMl };
    }
  }

  const amount = findAmountPaise(text);
  const hasCurrency = CURRENCY_NUMBER.test(text);
  const paymentMatch = PAYMENT_MODES.find(([, re]) => re.test(text));
  const spendWord = SPEND_WORDS.test(text);
  const categoryMatch = CATEGORIES.find(([, re]) => re.test(text));

  // 3. Expense with explicit money signals: "lunch 250 upi", "spent 300 on dinner", "₹80 auto"
  const explicitMoney = hasCurrency || paymentMatch !== undefined || spendWord;
  if (amount && (explicitMoney || categoryMatch)) {
    const paymentMode = paymentMatch?.[0];
    const strippedPayments = PAYMENT_MODES.flatMap(([, re]) => {
      const m = re.exec(text);
      return m ? [m[0]] : [];
    });
    const currencyText = hasCurrency ? (CURRENCY_NUMBER.exec(text)?.[0] ?? "") : "";
    const title = stripPhrases(original, [amount.raw, currencyText, ...strippedPayments].filter(Boolean));
    if (!WORKOUT_WORDS.test(text) || explicitMoney) {
      return {
        type: "expense",
        title: cleanTitle(title, /\b(spent|paid|bought|expense)\b/gi) || "Expense",
        amountPaise: amount.paise,
        category: categoryMatch?.[0] ?? (spendWord || paymentMode ? "Other" : undefined),
        paymentMode,
      };
    }
  }

  // 4. Workout: "ran 4 km", "gym 1h"
  if (WORKOUT_WORDS.test(text)) {
    const distanceKm = findDistanceKm(text);
    const minutes = findDuration(text);
    return {
      type: "workout",
      title: cleanTitle(original, /\b\d+(\.\d+)?\s*(km|kms|k|miles?|h|hrs?|hours?|m|mins?|minutes?)\b/gi) || "Workout",
      distanceKm,
      minutes,
    };
  }

  // 5. Work log: "worked on budget report 2h"
  if (WORK_WORDS.test(text)) {
    const minutes = findDuration(text);
    const { dueDate, dueTime } = findDateAndTime(text, today);
    if (minutes !== undefined || (!dueDate && !dueTime)) {
      const title = cleanTitle(original, /\b\d+(\.\d+)?\s*(h|hrs?|hours?|m|mins?|minutes?)\b/gi, /^(worked on|working on|work on|worked|working|focused on|focus on)\s+/i);
      return { type: "work", title: title || "Work", minutes };
    }
  }

  // 6. Task: "call bank tomorrow 11am"
  const { dueDate, dueTime, matched } = findDateAndTime(text, today);
  if (TASK_WORDS.test(text) || dueDate || dueTime) {
    const title = stripPhrases(original, matched);
    return { type: "task", title: title || original, dueDate, dueTime };
  }

  // 7. Unsure: the user chooses the type
  return { type: "unsure", title: original };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Removes regex matches from `title`, plus an optional leading phrase, and tidies the result. */
function cleanTitle(title: string, remove: RegExp, leading?: RegExp): string {
  let out = title.replace(remove, " ");
  if (leading) out = out.replace(leading, "");
  return titleCase(out.replace(/[:,]+/g, " ")).replace(/^(on|for|at)\s+/i, "");
}
