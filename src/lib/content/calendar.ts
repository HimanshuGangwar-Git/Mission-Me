// The content calendar: posts planned by date, grouped into Monday-start weeks, with gaps against a weekly target. Pure.
// A planned post is an idea's main publish date, or one platform version with its own date.

import { addDays, weekdayMondayFirst } from "../time";
import type { ContentFormat } from "../types";

export const CALENDAR_WEEKS = 4;
export const DEFAULT_POSTS_PER_WEEK = 3;
export const MIN_POSTS_PER_WEEK = 1;
export const MAX_POSTS_PER_WEEK = 14;

export type CalendarIdea = { id: string; name: string; format: ContentFormat; publish_date: string | null; deleted_at: string | null };
export type CalendarVersion = { id: string; item_id: string; format: ContentFormat; publish_date: string | null; deleted_at: string | null };

export type PlannedPost = {
  key: string;
  date: string;
  itemId: string;
  name: string;
  format: ContentFormat;
  kind: "idea" | "version";
};

export type CalendarDay = { date: string; posts: PlannedPost[]; isToday: boolean };

export type CalendarWeek = {
  /** The Monday that starts the week. */
  start: string;
  days: CalendarDay[];
  planned: number;
  target: number;
  /** Posts still needed to reach the target. Zero when the week is on track. */
  gap: number;
  state: "gap" | "on-track";
};

/** Keeps a saved target inside the allowed range. A value that is not a number uses the default. */
export function clampPostsPerWeek(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_POSTS_PER_WEEK;
  return Math.min(MAX_POSTS_PER_WEEK, Math.max(MIN_POSTS_PER_WEEK, Math.round(value)));
}

/** The Monday of the week that holds this date. The week starts on Monday. */
export function weekStartOf(dateKey: string): string {
  return addDays(dateKey, -weekdayMondayFirst(dateKey));
}

function comparePosts(a: PlannedPost, b: PlannedPost): number {
  return a.name.localeCompare(b.name) || a.key.localeCompare(b.key);
}

export function plannedPosts(ideas: readonly CalendarIdea[], versions: readonly CalendarVersion[]): PlannedPost[] {
  const live = new Map(ideas.filter((idea) => idea.deleted_at === null).map((idea) => [idea.id, idea]));
  const posts: PlannedPost[] = [];
  for (const idea of live.values()) {
    if (idea.publish_date) {
      posts.push({ key: `idea:${idea.id}`, date: idea.publish_date, itemId: idea.id, name: idea.name, format: idea.format, kind: "idea" });
    }
  }
  for (const version of versions) {
    if (version.deleted_at !== null || !version.publish_date) continue;
    const idea = live.get(version.item_id);
    if (!idea) continue;
    posts.push({ key: `version:${version.id}`, date: version.publish_date, itemId: idea.id, name: idea.name, format: version.format, kind: "version" });
  }
  return posts;
}

/**
 * The calendar for the next weeks, starting with the week of today, so no week shown has passed.
 * A week with fewer planned posts than the target is a gap.
 */
export function buildCalendar(input: {
  today: string;
  postsPerWeek: number;
  ideas: readonly CalendarIdea[];
  versions: readonly CalendarVersion[];
  weeks?: number;
}): CalendarWeek[] {
  const weeks = input.weeks ?? CALENDAR_WEEKS;
  const target = clampPostsPerWeek(input.postsPerWeek);
  const posts = plannedPosts(input.ideas, input.versions);
  const firstMonday = weekStartOf(input.today);
  const out: CalendarWeek[] = [];

  for (let w = 0; w < weeks; w += 1) {
    const start = addDays(firstMonday, w * 7);
    const days: CalendarDay[] = [];
    for (let d = 0; d < 7; d += 1) {
      const date = addDays(start, d);
      days.push({
        date,
        posts: posts.filter((post) => post.date === date).sort(comparePosts),
        isToday: date === input.today,
      });
    }
    const planned = days.reduce((count, day) => count + day.posts.length, 0);
    const gap = Math.max(0, target - planned);
    out.push({ start, days, planned, target, gap, state: gap > 0 ? "gap" : "on-track" });
  }
  return out;
}
