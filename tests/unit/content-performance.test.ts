import { describe, expect, it } from "vitest";
import { engagementRate, engagementsOf, groupPosts, MIN_POSTS_TO_RANK, summarisePerformance, type PerformancePost } from "@/lib/content/performance";

const post = (extra: Partial<PerformancePost> = {}): PerformancePost => ({
  topic: "Routines",
  format: "reel",
  views: 1000,
  likes: 50,
  comments: 10,
  saves: 40,
  followers_gained: 0,
  ...extra,
});

describe("engagement", () => {
  it("is likes, comments and saves together", () => {
    expect(engagementsOf({ likes: 5, comments: 2, saves: 3 })).toBe(10);
  });

  it("is a percentage of views, to one decimal", () => {
    expect(engagementRate(1000, 100)).toBe(10);
    expect(engagementRate(3, 1)).toBe(33.3);
  });

  it("is null when there are no views, so nothing divides by zero", () => {
    expect(engagementRate(0, 10)).toBeNull();
    expect(engagementRate(0, 0)).toBeNull();
  });

  it("is null for numbers that are not finite", () => {
    expect(engagementRate(Number.NaN, 10)).toBeNull();
    expect(engagementRate(100, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("performance with little or no data", () => {
  it("with no posts, says nothing is logged and shows no numbers", () => {
    const s = summarisePerformance([]);
    expect(s.posts).toBe(0);
    expect(s.rate).toBeNull();
    expect(s.totals).toEqual({ views: 0, likes: 0, comments: 0, saves: 0, followers: 0, engagements: 0 });
    expect(s.topics.best).toBeNull();
    expect(s.formats.best).toBeNull();
  });

  it("with one post, gives its numbers and asks for one more before comparing", () => {
    const s = summarisePerformance([post()]);
    expect(s.rate).toBe(10);
    expect(s.topics.best).toBeNull();
    expect(s.topics.note).toBe("Log one more post to compare topics.");
    expect(s.formats.note).toBe("Log one more post to compare formats.");
  });

  it("with one post that has no views, shows no rate and no ranking, and no NaN", () => {
    const s = summarisePerformance([post({ views: 0, likes: 4 })]);
    expect(s.rate).toBeNull();
    expect(JSON.stringify(s)).not.toMatch(/NaN|Infinity/);
  });

  it("with posts that all have zero views, nothing can be ranked", () => {
    const s = summarisePerformance([post({ views: 0 }), post({ views: 0, topic: "Food" })]);
    expect(s.topics.best).toBeNull();
    expect(s.topics.note).toBe("No topic has 2 posts with views yet, so none can be ranked.");
  });

  it("a topic with one post is not ranked, even if that post did well", () => {
    const s = summarisePerformance([
      post({ topic: "Viral", views: 100, likes: 90 }),
      post({ topic: "Steady", views: 1000, likes: 50 }),
      post({ topic: "Steady", views: 1000, likes: 30 }),
    ]);
    expect(s.topics.best?.key).toBe("Steady");
    expect(s.topics.ranked.map((g) => g.key)).toEqual(["Steady"]);
  });

  it("posts with no topic count in the totals, but not in topic ranking", () => {
    const s = summarisePerformance([post({ topic: "   " }), post({ topic: "   " })]);
    expect(s.posts).toBe(2);
    expect(s.topics.ranked).toEqual([]);
  });
});

describe("best topics and formats", () => {
  it("works out the rate from the totals, not an average of the rates", () => {
    // Post 1: 100 engagements from 100 views (100%). Post 2: 48 engagements from 1900 views (about 2.5%).
    // The total is 148 from 2000 views = 7.4%. An average of the two rates would be about 51%.
    const groups = groupPosts(
      [
        post({ topic: "A", views: 100, likes: 100, comments: 0, saves: 0 }),
        post({ topic: "A", views: 1900, likes: 30, comments: 10, saves: 8 }),
      ],
      (p) => p.topic,
    );
    expect(groups[0]).toMatchObject({ key: "A", posts: 2, views: 2000, engagements: 148, rate: 7.4 });
  });

  it("ranks the best topic first, needing at least two posts", () => {
    const s = summarisePerformance([
      post({ topic: "Routines", views: 1000, likes: 50, comments: 0, saves: 0 }),
      post({ topic: "Routines", views: 1000, likes: 70, comments: 0, saves: 0 }),
      post({ topic: "Food", views: 1000, likes: 200, comments: 0, saves: 0 }),
      post({ topic: "Food", views: 1000, likes: 10, comments: 0, saves: 0 }),
    ]);
    // Routines: 120 in 2000 = 6%. Food: 210 in 2000 = 10.5%. Food is the best topic.
    expect(s.topics.best).toMatchObject({ key: "Food", posts: 2, rate: 10.5 });
    expect(s.topics.ranked.map((g) => g.key)).toEqual(["Food", "Routines"]);
  });

  it("breaks a tie on rate by views, then by name", () => {
    const s = summarisePerformance([
      post({ topic: "Small", views: 100, likes: 10, comments: 0, saves: 0 }),
      post({ topic: "Small", views: 100, likes: 10, comments: 0, saves: 0 }),
      post({ topic: "Big", views: 1000, likes: 100, comments: 0, saves: 0 }),
      post({ topic: "Big", views: 1000, likes: 100, comments: 0, saves: 0 }),
    ]);
    // Both are 10%. Big has more views, so it comes first.
    expect(s.topics.ranked.map((g) => g.key)).toEqual(["Big", "Small"]);
  });

  it("ranks formats the same way as topics", () => {
    const s = summarisePerformance([
      post({ format: "short", views: 1000, likes: 80, comments: 0, saves: 0 }),
      post({ format: "short", views: 1000, likes: 60, comments: 0, saves: 0 }),
      post({ format: "reel", views: 1000, likes: 20, comments: 0, saves: 0 }),
      post({ format: "reel", views: 1000, likes: 20, comments: 0, saves: 0 }),
    ]);
    expect(s.formats.best?.key).toBe("short");
    expect(MIN_POSTS_TO_RANK).toBe(2);
  });

  it("adds up followers gained, and allows a loss", () => {
    const s = summarisePerformance([post({ followers_gained: 12 }), post({ followers_gained: -5 })]);
    expect(s.totals.followers).toBe(7);
  });

  it("totals match the posts", () => {
    const s = summarisePerformance([
      post({ views: 500, likes: 10, comments: 2, saves: 3 }),
      post({ views: 700, likes: 20, comments: 1, saves: 4 }),
    ]);
    expect(s.totals).toEqual({ views: 1200, likes: 30, comments: 3, saves: 7, followers: 0, engagements: 40 });
    expect(s.rate).toBe(3.3);
  });
});
