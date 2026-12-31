// Claude API feedback for the debrief. This file is pure logic: what may be sent, how the answer
// is checked, the monthly limit, and when to fall back to the rules-based feedback.
// The network call lives in the server route, so these rules can be tested without it.

import { z } from "zod";

/** Everything we know about the day. Only the parts the privacy switches allow are sent. */
export type AiDayInput = {
  date: string;
  score: number | null;
  scoredDays: number;
  missionsDone: number;
  missionsChosen: number;
  tasksDone: number;
  tasksPlanned: number;
  habitsDone: number;
  habitsDue: number;
  waterMl: number;
  sleepMinutes: number;
  workoutMinutes: number;
  mood: number | null;
  energy: number | null;
  /** The debrief note. This is journal text. */
  note: string;
  /** Money facts. Never includes amounts or categories. */
  moneyLogged: boolean;
  withinSafe: boolean | null;
};

/** Privacy switches from Settings. Both are off by default. */
export type AiPrivacy = {
  journal: boolean;
  money: boolean;
};

export type AiPayload = {
  date: string;
  score: number | null;
  scoredDays: number;
  missions: { done: number; chosen: number };
  tasks: { done: number; planned: number };
  habits: { done: number; due: number };
  health: { waterMl: number; sleepMinutes: number; workoutMinutes: number };
  mood: number | null;
  energy: number | null;
  journal?: { note: string };
  money?: { logged: boolean; withinSafe: boolean | null };
};

/** Builds exactly what is sent to Claude. Switched-off data is left out completely. */
export function buildAiPayload(day: AiDayInput, privacy: AiPrivacy): AiPayload {
  const payload: AiPayload = {
    date: day.date,
    score: day.score,
    scoredDays: day.scoredDays,
    missions: { done: day.missionsDone, chosen: day.missionsChosen },
    tasks: { done: day.tasksDone, planned: day.tasksPlanned },
    habits: { done: day.habitsDone, due: day.habitsDue },
    health: { waterMl: day.waterMl, sleepMinutes: day.sleepMinutes, workoutMinutes: day.workoutMinutes },
    mood: day.mood,
    energy: day.energy,
  };
  if (privacy.journal && day.note.trim()) payload.journal = { note: day.note.trim() };
  if (privacy.money) payload.money = { logged: day.moneyLogged, withinSafe: day.withinSafe };
  return payload;
}

/** The structure Claude must return. Each text is short, so the coach stays concise. */
export const AiFeedbackSchema = z
  .object({
    summary: z.string().trim().min(1).max(200),
    wentWell: z.array(z.string().trim().min(1).max(200)).max(3),
    slipped: z.array(z.string().trim().min(1).max(200)).max(3),
    pattern: z.string().trim().min(1).max(200).nullable(),
    tomorrowAction: z.string().trim().min(1).max(200),
  })
  .strict();

export type AiFeedback = z.infer<typeof AiFeedbackSchema>;

/** Every number in the payload. The answer may only state numbers from this set. */
export function numbersIn(value: unknown): Set<number> {
  const found = new Set<number>();
  const walk = (v: unknown) => {
    if (typeof v === "number" && Number.isFinite(v)) found.add(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(value);
  return found;
}

/** Numbers written in a sentence. Commas inside a number are thousands separators, so "2,500" is 2500. */
export function numbersInText(text: string): number[] {
  return [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, "")));
}

export type FeedbackCheck = { ok: true; value: AiFeedback } | { ok: false; reason: "invalid_output" };

/**
 * Checks Claude's answer. It must match the schema, must only state numbers we supplied,
 * and may include a pattern only when there are at least 7 scored days.
 */
export function checkAiFeedback(raw: unknown, payload: AiPayload): FeedbackCheck {
  const parsed = AiFeedbackSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "invalid_output" };
  const data = parsed.data;

  const allowed = numbersIn(payload);
  const texts = [data.summary, ...data.wentWell, ...data.slipped, data.pattern ?? "", data.tomorrowAction];
  for (const text of texts) {
    for (const n of numbersInText(text)) {
      if (!allowed.has(n)) return { ok: false, reason: "invalid_output" };
    }
  }
  if (data.pattern !== null && payload.scoredDays < 7) return { ok: false, reason: "invalid_output" };
  return { ok: true, value: data };
}

/** The result of trying the AI for one debrief. "api_failed" covers network errors, timeouts and bad status codes. */
export type AiAttempt = { ok: true; value: AiFeedback } | { ok: false; reason: "api_failed" | "invalid_output" };

export type FeedbackSource =
  | { source: "ai" }
  | { source: "rules"; reason: "disabled" | "limit_reached" | "not_requested" | "api_failed" | "invalid_output" };

/** Which feedback to show. The rules-based version is the fallback whenever the AI is not used. */
export function decideFeedbackSource(input: {
  aiEnabled: boolean;
  usedThisMonth: number;
  monthlyLimit: number;
  attempt: AiAttempt | null;
}): FeedbackSource {
  if (!input.aiEnabled) return { source: "rules", reason: "disabled" };
  if (input.usedThisMonth >= input.monthlyLimit) return { source: "rules", reason: "limit_reached" };
  if (!input.attempt) return { source: "rules", reason: "not_requested" };
  if (input.attempt.ok) return { source: "ai" };
  return { source: "rules", reason: input.attempt.reason };
}

/** True while another AI call is allowed this month. */
export function canCallAi(usedThisMonth: number, monthlyLimit: number): boolean {
  return usedThisMonth < monthlyLimit;
}

/**
 * The AI runs once per debrief. A saved result, even a fallback one, is not re-run when the page opens.
 * A failed or limited attempt is kept as a fallback until the user taps "Try again".
 */
export function needsAiCall(input: { aiEnabled: boolean; savedSource: "ai" | "rules" | null }): boolean {
  return input.aiEnabled && input.savedSource === null;
}

/** The first day of the month for a date key. Usage is counted per calendar month. */
export function usageMonth(dateKey: string): string {
  return `${dateKey.slice(0, 8)}01`;
}
