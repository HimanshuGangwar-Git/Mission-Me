import { describe, expect, it } from "vitest";
import { parseTemplate, stepsFromTemplate, storedSteps, TEMPLATE_MAX_STEPS } from "@/lib/content/templates";

const valid = (extra: Record<string, unknown> = {}) => ({
  name: "Reel routine",
  format: "reel",
  topic: "Routines",
  steps: [
    { title: "Script", lead_days: 3 },
    { title: "Film", lead_days: 1 },
  ],
  ...extra,
});

describe("checking a template before it is saved", () => {
  it("accepts a complete template", () => {
    const result = parseTemplate(valid());
    expect(result.ok).toBe(true);
  });

  it("accepts a template with no steps yet", () => {
    expect(parseTemplate(valid({ steps: [] })).ok).toBe(true);
  });

  it("needs a name, and says so", () => {
    expect(parseTemplate(valid({ name: "   " }))).toEqual({ ok: false, message: "Give the template a name." });
  });

  it("keeps the name under 80 characters", () => {
    const result = parseTemplate(valid({ name: "x".repeat(81) }));
    expect(result).toEqual({ ok: false, message: "Keep the name under 80 characters." });
  });

  it("accepts only the five formats", () => {
    expect(parseTemplate(valid({ format: "reel" })).ok).toBe(true);
    expect(parseTemplate(valid({ format: "tiktok" })).ok).toBe(false);
  });

  it("allows 30 steps and no more", () => {
    const steps = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `Step ${i + 1}`, lead_days: 0 }));
    expect(parseTemplate(valid({ steps: steps(TEMPLATE_MAX_STEPS) })).ok).toBe(true);
    expect(parseTemplate(valid({ steps: steps(TEMPLATE_MAX_STEPS + 1) }))).toEqual({
      ok: false,
      message: "A template can have at most 30 steps.",
    });
  });

  it("every step needs a title", () => {
    expect(parseTemplate(valid({ steps: [{ title: "  ", lead_days: 0 }] }))).toEqual({ ok: false, message: "Every step needs a title." });
  });

  it("lead days are whole numbers from 0 to 60", () => {
    expect(parseTemplate(valid({ steps: [{ title: "a", lead_days: 2.5 }] }))).toEqual({
      ok: false,
      message: "Days before publishing must be a whole number.",
    });
    expect(parseTemplate(valid({ steps: [{ title: "a", lead_days: -1 }] }))).toEqual({
      ok: false,
      message: "Days before publishing cannot be negative.",
    });
    expect(parseTemplate(valid({ steps: [{ title: "a", lead_days: 61 }] }))).toEqual({
      ok: false,
      message: "Keep days before publishing to 60 or fewer.",
    });
    expect(parseTemplate(valid({ steps: [{ title: "a", lead_days: 60 }] })).ok).toBe(true);
  });

  it("trims spaces from names and step titles", () => {
    const result = parseTemplate(valid({ name: "  Reel  ", steps: [{ title: "  Script  ", lead_days: 0 }] }));
    expect(result.ok && result.value.name).toBe("Reel");
    expect(result.ok && result.value.steps[0]?.title).toBe("Script");
  });

  it("returns a message, not an exception, for something that is not a template at all", () => {
    const result = parseTemplate(null);
    expect(result.ok).toBe(false);
  });
});

describe("a new idea from a template", () => {
  it("gets the steps in the template's order, with their lead days", () => {
    expect(
      stepsFromTemplate([
        { title: "Script", lead_days: 3 },
        { title: "Film", lead_days: 1 },
        { title: "Post", lead_days: 0 },
      ]),
    ).toEqual([
      { title: "Script", lead_days: 3, sort_order: 0 },
      { title: "Film", lead_days: 1, sort_order: 1 },
      { title: "Post", lead_days: 0, sort_order: 2 },
    ]);
  });

  it("a template with no steps gives an idea with no steps", () => {
    expect(stepsFromTemplate([])).toEqual([]);
  });
});

describe("reading steps saved in a template", () => {
  it("reads a valid list", () => {
    expect(storedSteps([{ title: "Script", lead_days: 2 }])).toEqual([{ title: "Script", lead_days: 2 }]);
  });

  it("gives no steps for a row that does not match the rules, rather than breaking the screen", () => {
    expect(storedSteps({ title: "not a list" })).toEqual([]);
    expect(storedSteps([{ title: "", lead_days: 2 }])).toEqual([]);
    expect(storedSteps(undefined)).toEqual([]);
  });
});
