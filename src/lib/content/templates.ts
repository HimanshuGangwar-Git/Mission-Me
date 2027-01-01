// Templates: a reusable checklist with a default format and topic. Pure validation, checked with Zod.

import { z } from "zod";
import { FORMATS } from "./board";
import type { ContentTemplateStep } from "../types";

export const TEMPLATE_MAX_STEPS = 30;
export const TEMPLATE_MAX_LEAD_DAYS = 60;
/** The longest title a step may have. Matches the check on content_steps in migration 0005. */
export const STEP_TITLE_MAX = 120;

export const TemplateStepSchema = z.object({
  title: z.string().trim().min(1, "Every step needs a title.").max(STEP_TITLE_MAX, `Keep each step under ${STEP_TITLE_MAX} characters.`),
  lead_days: z
    .number()
    .int("Days before publishing must be a whole number.")
    .min(0, "Days before publishing cannot be negative.")
    .max(TEMPLATE_MAX_LEAD_DAYS, `Keep days before publishing to ${TEMPLATE_MAX_LEAD_DAYS} or fewer.`),
});

export const TemplateSchema = z.object({
  name: z.string().trim().min(1, "Give the template a name.").max(80, "Keep the name under 80 characters."),
  format: z.enum(FORMATS),
  topic: z.string().trim().max(80, "Keep the topic under 80 characters."),
  steps: z
    .array(TemplateStepSchema)
    .max(TEMPLATE_MAX_STEPS, `A template can have at most ${TEMPLATE_MAX_STEPS} steps.`),
});

export type TemplateDraft = z.infer<typeof TemplateSchema>;

/** Checks a template before it is saved. Returns the first problem, in plain words. */
export function parseTemplate(input: unknown): { ok: true; value: TemplateDraft } | { ok: false; message: string } {
  const result = TemplateSchema.safeParse(input);
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, message: result.error.issues[0]?.message ?? "Check the template and try again." };
}

/**
 * Reads one step typed into a form. `leadText` is the days-before-publishing box: blank means 0, and anything
 * other than whole digits is refused with a plain message, before the number rules run.
 */
export function parseStepInput(title: string, leadText: string): { ok: true; title: string; lead_days: number } | { ok: false; message: string } {
  const text = leadText.trim();
  if (text !== "" && !/^\d+$/.test(text)) return { ok: false, message: "Days before publishing must be a whole number." };
  const result = TemplateStepSchema.safeParse({ title: title.trim(), lead_days: text === "" ? 0 : Number(text) });
  if (!result.success) return { ok: false, message: result.error.issues[0]?.message ?? "Check the step and try again." };
  return { ok: true, title: result.data.title, lead_days: result.data.lead_days };
}

/** The steps a new idea gets from a template, in the template's order. */
export function stepsFromTemplate(steps: readonly ContentTemplateStep[]): Array<{ title: string; lead_days: number; sort_order: number }> {
  return steps.map((step, index) => ({ title: step.title, lead_days: step.lead_days, sort_order: index }));
}

/**
 * Reads the steps saved in a template row. A row that does not match the rules gives no steps,
 * rather than a broken screen.
 */
export function storedSteps(value: unknown): ContentTemplateStep[] {
  const result = z.array(TemplateStepSchema).safeParse(value);
  return result.success ? result.data : [];
}
