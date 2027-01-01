import { describe, expect, it } from "vitest";
import {
  buildCalendar,
  clampPostsPerWeek,
  DEFAULT_POSTS_PER_WEEK,
  weekStartOf,
  type CalendarIdea,
  type CalendarVersion,
} from "@/lib/content/calendar";

// 2027-01-01 is a Friday, so the week of today starts on Monday 2026-12-28.
const TODAY = "2027-01-01";

const idea = (id: string, publish_date: string | null, extra: Partial<CalendarIdea> = {}): CalendarIdea => ({
  id,
  name: `Idea ${id}`,
  format: "reel",
  publish_date,
  deleted_at: null,
  ...extra,
});

const version = (id: string, item_id: string, publish_date: string | null, extra: Partial<CalendarVersion> = {}): CalendarVersion => ({
  id,
  item_id,
  format: "short",
  publish_date,
  deleted_at: null,
  ...extra,
});

describe("weeks start on Monday", () => {
  it("a Monday is its own week start", () => {
    expect(weekStartOf("2027-01-04")).toBe("2027-01-04");
  });

  it("a Sunday belongs to the week that began six days before", () => {
    expect(weekStartOf("2027-01-03")).toBe("2026-12-28");
  });

  it("works across a month and a year boundary", () => {
    expect(weekStartOf("2027-01-01")).toBe("2026-12-28");
    expect(weekStartOf("2027-02-03")).toBe("2027-02-01");
  });
});

describe("the calendar", () => {
  it("starts with the week of today and shows four weeks, each with seven days", () => {
    const weeks = buildCalendar({ today: TODAY, postsPerWeek: 3, ideas: [], versions: [] });
    expect(weeks.map((w) => w.start)).toEqual(["2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18"]);
    for (const week of weeks) expect(week.days).toHaveLength(7);
    expect(weeks[0]?.days[4]?.isToday).toBe(true);
  });

  it("counts an idea's main publish date and each dated version as a planned post", () => {
    const weeks = buildCalendar({
      today: TODAY,
      postsPerWeek: 3,
      ideas: [idea("a", "2027-01-05"), idea("b", "2027-01-06")],
      versions: [version("v1", "a", "2027-01-07")],
    });
    expect(weeks[1]?.planned).toBe(3);
    expect(weeks[1]?.state).toBe("on-track");
    expect(weeks[1]?.gap).toBe(0);
  });

  it("flags a week that is short of the target, and says how many posts are missing", () => {
    const weeks = buildCalendar({ today: TODAY, postsPerWeek: 3, ideas: [idea("a", "2027-01-05")], versions: [] });
    expect(weeks[1]).toMatchObject({ planned: 1, target: 3, gap: 2, state: "gap" });
  });

  it("flags an empty week as a full gap, with no posts at all", () => {
    const weeks = buildCalendar({ today: TODAY, postsPerWeek: 3, ideas: [], versions: [] });
    expect(weeks.every((w) => w.state === "gap" && w.gap === 3 && w.planned === 0)).toBe(true);
  });

  it("does not count a deleted idea, or a version of a deleted idea", () => {
    const weeks = buildCalendar({
      today: TODAY,
      postsPerWeek: 3,
      ideas: [idea("a", "2027-01-05", { deleted_at: "2027-01-02T00:00:00Z" }), idea("b", "2027-01-06")],
      versions: [version("v1", "a", "2027-01-07"), version("v2", "b", "2027-01-08", { deleted_at: "2027-01-02T00:00:00Z" })],
    });
    expect(weeks[1]?.planned).toBe(1);
  });

  it("puts each post on its own day, sorted by name", () => {
    const weeks = buildCalendar({
      today: TODAY,
      postsPerWeek: 3,
      ideas: [idea("z", "2027-01-05", { name: "Zebra" }), idea("m", "2027-01-05", { name: "Mango" })],
      versions: [],
    });
    expect(weeks[1]?.days[1]?.date).toBe("2027-01-05");
    expect(weeks[1]?.days[1]?.posts.map((p) => p.name)).toEqual(["Mango", "Zebra"]);
  });

  it("uses the default target when the saved value is not a number", () => {
    expect(clampPostsPerWeek(Number.NaN)).toBe(DEFAULT_POSTS_PER_WEEK);
  });

  it("keeps the target between 1 and 14, as whole numbers", () => {
    expect(clampPostsPerWeek(0)).toBe(1);
    expect(clampPostsPerWeek(99)).toBe(14);
    expect(clampPostsPerWeek(2.6)).toBe(3);
  });

  it("shows no posts and a full gap for an account with no ideas at all", () => {
    const weeks = buildCalendar({ today: TODAY, postsPerWeek: 5, ideas: [], versions: [], weeks: 2 });
    expect(weeks).toHaveLength(2);
    expect(weeks.every((w) => w.days.every((d) => d.posts.length === 0))).toBe(true);
    expect(weeks[0]?.gap).toBe(5);
  });
});
