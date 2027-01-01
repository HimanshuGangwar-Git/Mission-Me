// The performance log: what posts did, and which topics and formats did best. Pure.
// Engagement = likes + comments + saves. Rate = engagement per 100 views. Nothing is invented:
// with too little data the summary says so, and no number is shown where there are no views.

import type { ContentFormat } from "../types";

/** A topic or format is compared only once it has this many posts. */
export const MIN_POSTS_TO_RANK = 2;

/** One logged post, as it is saved. */
export type PerformanceInput = {
  item_id: string | null;
  version_id: string | null;
  format: ContentFormat;
  topic: string;
  posted_on: string;
  views: number;
  likes: number;
  comments: number;
  saves: number;
  followers_gained: number;
  note: string;
};

/**
 * Reads a number typed into a form. Counts (views, likes, comments, saves) must be whole numbers from 0.
 * Followers gained may be negative. Returns null for anything else, so the form can say what to fix.
 */
export function parseCount(text: string, options: { allowNegative?: boolean } = {}): number | null {
  const trimmed = text.trim().replace(/,/g, "");
  if (trimmed === "") return null;
  if (!/^-?\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) return null;
  if (value < 0 && !options.allowNegative) return null;
  return value;
}

export type PerformancePost = {
  topic: string;
  format: ContentFormat;
  views: number;
  likes: number;
  comments: number;
  saves: number;
  followers_gained: number;
};

export function engagementsOf(post: Pick<PerformancePost, "likes" | "comments" | "saves">): number {
  return post.likes + post.comments + post.saves;
}

/**
 * Engagements per 100 views, to one decimal. Null when there are no views, so nothing divides by zero
 * and no "NaN" or "Infinity" can reach the screen.
 */
export function engagementRate(views: number, engagements: number): number | null {
  if (!Number.isFinite(views) || !Number.isFinite(engagements) || views <= 0) return null;
  return Math.round((engagements / views) * 1000) / 10;
}

export type Group = {
  key: string;
  posts: number;
  views: number;
  engagements: number;
  followers: number;
  rate: number | null;
};

/** Totals for each topic or format. Posts with a blank topic are left out of the grouping. */
export function groupPosts(posts: readonly PerformancePost[], keyOf: (post: PerformancePost) => string): Group[] {
  const groups = new Map<string, Omit<Group, "rate">>();
  for (const post of posts) {
    const key = keyOf(post).trim();
    if (key === "") continue;
    const group = groups.get(key) ?? { key, posts: 0, views: 0, engagements: 0, followers: 0 };
    group.posts += 1;
    group.views += post.views;
    group.engagements += engagementsOf(post);
    group.followers += post.followers_gained;
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, rate: engagementRate(group.views, group.engagements) }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

/** The groups that can be compared, best first: a higher rate, then more views, then the name. */
export function rankGroups(groups: readonly Group[]): Group[] {
  return groups
    .filter((group) => group.posts >= MIN_POSTS_TO_RANK && group.rate !== null)
    .sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0) || b.views - a.views || a.key.localeCompare(b.key));
}

export type PerformanceSummary = {
  posts: number;
  totals: { views: number; likes: number; comments: number; saves: number; followers: number; engagements: number };
  /** Overall rate, or null when there are no views. */
  rate: number | null;
  topics: { ranked: Group[]; best: Group | null; note: string | null };
  formats: { ranked: Group[]; best: Group | null; note: string | null };
};

function noteFor(kind: "topic" | "format", ranked: Group[], posts: number): string | null {
  if (ranked.length > 0) return null;
  if (posts === 0) return null;
  if (posts < MIN_POSTS_TO_RANK) return `Log one more post to compare ${kind}s.`;
  return `No ${kind} has ${MIN_POSTS_TO_RANK} posts with views yet, so none can be ranked.`;
}

export function summarisePerformance(posts: readonly PerformancePost[]): PerformanceSummary {
  const totals = posts.reduce(
    (sum, post) => ({
      views: sum.views + post.views,
      likes: sum.likes + post.likes,
      comments: sum.comments + post.comments,
      saves: sum.saves + post.saves,
      followers: sum.followers + post.followers_gained,
      engagements: sum.engagements + engagementsOf(post),
    }),
    { views: 0, likes: 0, comments: 0, saves: 0, followers: 0, engagements: 0 },
  );

  const topics = rankGroups(groupPosts(posts, (post) => post.topic));
  const formats = rankGroups(groupPosts(posts, (post) => post.format));

  return {
    posts: posts.length,
    totals,
    rate: engagementRate(totals.views, totals.engagements),
    topics: { ranked: topics, best: topics[0] ?? null, note: noteFor("topic", topics, posts.length) },
    formats: { ranked: formats, best: formats[0] ?? null, note: noteFor("format", formats, posts.length) },
  };
}
