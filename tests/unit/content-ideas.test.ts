import { describe, expect, it } from "vitest";
import { draftFromRow, emptyIdeaDraft, IDEA_LIMITS, lengthHint, parseIdeaDraft } from "@/lib/content/ideas";
import type { ContentItemRow } from "@/lib/types";

describe("parseIdeaDraft", () => {
  it("accepts a plain new idea and trims the single-line fields", () => {
    const parsed = parseIdeaDraft({ ...emptyIdeaDraft("short"), name: "  Morning routine  ", topic: " habits ", hashtags: " #a " });
    expect(parsed).toEqual({
      ok: true,
      value: {
        name: "Morning routine",
        stage: "idea",
        format: "short",
        topic: "habits",
        publish_date: null,
        hook: "",
        script: "",
        shot_list: "",
        caption: "",
        hashtags: "#a",
        publish_title: "",
        description: "",
        reference_links: "",
      },
    });
  });

  it("needs a name", () => {
    const parsed = parseIdeaDraft({ ...emptyIdeaDraft(), name: "   " });
    expect(parsed).toEqual({ ok: false, errors: { name: "Give the idea a name." } });
  });

  it("limits the name to 120 characters, and allows exactly 120", () => {
    expect(parseIdeaDraft({ ...emptyIdeaDraft(), name: "a".repeat(IDEA_LIMITS.name) }).ok).toBe(true);
    const long = parseIdeaDraft({ ...emptyIdeaDraft(), name: "a".repeat(IDEA_LIMITS.name + 1) });
    expect(long).toMatchObject({ ok: false, errors: { name: "Keep the name to 120 characters or fewer." } });
  });

  it("checks each long field against its own limit", () => {
    const script = parseIdeaDraft({ ...emptyIdeaDraft(), name: "x", script: "s".repeat(IDEA_LIMITS.script + 1) });
    expect(script).toMatchObject({ ok: false, errors: { script: "Keep the script to 10000 characters or fewer." } });
    const links = parseIdeaDraft({ ...emptyIdeaDraft(), name: "x", reference_links: "l".repeat(IDEA_LIMITS.reference_links + 1) });
    expect(links).toMatchObject({ ok: false, errors: { reference_links: "Keep the reference links to 2000 characters or fewer." } });
  });

  it("turns an empty publish date into null and rejects a date that is not a date", () => {
    expect(parseIdeaDraft({ ...emptyIdeaDraft(), name: "x", publish_date: "" })).toMatchObject({ ok: true, value: { publish_date: null } });
    expect(parseIdeaDraft({ ...emptyIdeaDraft(), name: "x", publish_date: "2027-01-20" })).toMatchObject({
      ok: true,
      value: { publish_date: "2027-01-20" },
    });
    expect(parseIdeaDraft({ ...emptyIdeaDraft(), name: "x", publish_date: "next week" })).toMatchObject({
      ok: false,
      errors: { publish_date: "Pick a real date, or leave it empty." },
    });
  });

  it("reports every problem at once, so the form can show them together", () => {
    const parsed = parseIdeaDraft({ ...emptyIdeaDraft(), name: "", topic: "t".repeat(IDEA_LIMITS.topic + 1), publish_date: "bad" });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(Object.keys(parsed.errors).sort()).toEqual(["name", "publish_date", "topic"]);
  });
});

describe("draftFromRow", () => {
  it("copies a saved idea into the form, with an empty string for no date", () => {
    const row = {
      id: "i1",
      name: "Reel one",
      stage: "script",
      sort_order: 2,
      format: "reel",
      topic: "money",
      publish_date: null,
      hook: "h",
      script: "s",
      shot_list: "sl",
      caption: "c",
      hashtags: "#x",
      publish_title: "t",
      description: "d",
      reference_links: "https://example.com",
      cover_path: null,
      template_id: null,
      deleted_at: null,
      created_at: "2027-01-01T00:00:00Z",
      updated_at: "2027-01-01T00:00:00Z",
    } satisfies ContentItemRow;
    const draft = draftFromRow(row);
    expect(draft).toMatchObject({ name: "Reel one", stage: "script", publish_date: "", reference_links: "https://example.com" });
    expect(parseIdeaDraft(draft).ok).toBe(true);
  });
});

describe("lengthHint", () => {
  it("shows how full a field is", () => {
    expect(lengthHint("abc", 500)).toBe("3 of 500");
    expect(lengthHint("", 80)).toBe("0 of 80");
  });
});
