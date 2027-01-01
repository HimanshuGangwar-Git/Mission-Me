import { describe, expect, it } from "vitest";
import { buildSocialDeskPayload, SOCIAL_DESK_SCHEMA } from "@/lib/content/socialDesk";
import { coverPath, ownsCover, validateCover } from "@/lib/content/covers";
import type { ContentItemRow, ContentVersionRow } from "@/lib/types";

const item = (extra: Partial<ContentItemRow> = {}): ContentItemRow => ({
  id: "i1",
  name: "Morning routine",
  stage: "script",
  sort_order: 0,
  format: "reel",
  topic: "Routines",
  publish_date: "2027-01-10",
  hook: "Stop scrolling",
  script: "Wake up. Drink water.",
  shot_list: "Close-up of the glass",
  caption: "My morning",
  hashtags: "#routine",
  publish_title: "Morning routine",
  description: "A short routine",
  reference_links: " https://example.com/a \n\n  https://example.com/b  \n",
  cover_path: null,
  template_id: null,
  deleted_at: null,
  created_at: "2027-01-01T00:00:00Z",
  updated_at: "2027-01-01T00:00:00Z",
  ...extra,
});

const version = (extra: Partial<ContentVersionRow> = {}): ContentVersionRow => ({
  id: "v1",
  item_id: "i1",
  format: "short",
  publish_date: "2027-01-11",
  status: "planned",
  posted_on: null,
  deleted_at: null,
  created_at: "2027-01-01T00:00:00Z",
  updated_at: "2027-01-01T00:00:00Z",
  ...extra,
});

describe("the content export", () => {
  it("leaves out deleted ideas and deleted versions", () => {
    const payload = buildSocialDeskPayload(
      [item(), item({ id: "i2", name: "Gone", deleted_at: "2027-01-02T00:00:00Z" })],
      [version(), version({ id: "v2", deleted_at: "2027-01-03T00:00:00Z" })],
      "2027-01-05T00:00:00Z",
    );
    expect(payload.ideas.map((i) => i.id)).toEqual(["i1"]);
    expect(payload.ideas[0]?.versions.map((v) => v.format)).toEqual(["short"]);
  });

  it("carries the schema name and the export time", () => {
    const payload = buildSocialDeskPayload([], [], "2027-01-05T00:00:00Z");
    expect(payload).toEqual({ schema: SOCIAL_DESK_SCHEMA, exported_at: "2027-01-05T00:00:00Z", ideas: [] });
  });

  it("splits reference links into trimmed lines and drops blank ones", () => {
    const [idea] = buildSocialDeskPayload([item()], [], "2027-01-05T00:00:00Z").ideas;
    expect(idea?.reference_links).toEqual(["https://example.com/a", "https://example.com/b"]);
  });

  it("only attaches versions to the idea they belong to", () => {
    const payload = buildSocialDeskPayload([item(), item({ id: "i3" })], [version({ item_id: "i3" })], "2027-01-05T00:00:00Z");
    expect(payload.ideas.find((i) => i.id === "i1")?.versions).toEqual([]);
    expect(payload.ideas.find((i) => i.id === "i3")?.versions).toHaveLength(1);
  });

  it("survives a round trip through JSON, so a file or another app can read it", () => {
    const payload = buildSocialDeskPayload([item()], [version()], "2027-01-05T00:00:00Z");
    expect(JSON.parse(JSON.stringify(payload))).toEqual(payload);
  });

  it("an empty plan exports as an empty list, not an error", () => {
    expect(buildSocialDeskPayload([], [], "2027-01-05T00:00:00Z").ideas).toEqual([]);
  });
});

describe("cover photos", () => {
  it("accepts JPG, PNG and WebP up to 5 MB", () => {
    expect(validateCover({ type: "image/jpeg", size: 1000 })).toBeNull();
    expect(validateCover({ type: "image/png", size: 1000 })).toBeNull();
    expect(validateCover({ type: "image/webp", size: 5 * 1024 * 1024 })).toBeNull();
  });

  it("refuses other types, empty files and files over 5 MB, with a reason", () => {
    expect(validateCover({ type: "image/gif", size: 1000 })).toBe("Use a JPG, PNG or WebP picture.");
    expect(validateCover({ type: "image/png", size: 0 })).toBe("That file is empty.");
    expect(validateCover({ type: "image/png", size: 5 * 1024 * 1024 + 1 })).toBe("That picture is larger than 5 MB. Try a smaller one.");
  });

  it("stores each cover under the owner's id, and recognises the owner's paths", () => {
    const path = coverPath("user-1", "idea-2", "image/webp", "abc");
    expect(path).toBe("user-1/idea-2/abc.webp");
    expect(ownsCover(path, "user-1")).toBe(true);
    expect(ownsCover(path, "user-2")).toBe(false);
  });

  it("refuses to build a path for a type it does not accept", () => {
    expect(() => coverPath("user-1", "idea-2", "image/gif", "abc")).toThrow("Unsupported cover type");
  });
});
