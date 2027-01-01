// Global search rules. Each searchable table lists the columns to match and where a result opens.
// The database does the matching (Row Level Security limits it to the signed-in user's rows).
// This file only prepares the query, lists the sources, and orders and groups the results.

export const SEARCH_MIN_CHARS = 2;
export const SEARCH_MAX_CHARS = 80;
export const RESULTS_PER_SOURCE = 8;

export type SearchModule =
  | "Plan"
  | "Journal"
  | "People"
  | "Learning"
  | "Health"
  | "Home"
  | "Documents"
  | "Content"
  | "Money"
  | "Work"
  | "Habits";

/** The order groups appear in the results. */
export const MODULE_ORDER: readonly SearchModule[] = [
  "Plan",
  "Journal",
  "People",
  "Learning",
  "Health",
  "Home",
  "Documents",
  "Content",
  "Money",
  "Work",
  "Habits",
];

export type SearchRow = Record<string, unknown>;

export type SearchSource = {
  table: string;
  module: SearchModule;
  /** Columns searched one at a time. */
  columns: readonly string[];
  /** Extra filter in PostgREST form, for example { kind: "in.(workout,meal)" }. */
  filters?: Record<string, string>;
  /** Tables that have deleted_at: soft-deleted rows are left out. */
  softDelete: boolean;
  /** Columns to read besides the id, so the result can be shown and linked. */
  select: readonly string[];
  title: (row: SearchRow) => string;
  subtitle: (row: SearchRow) => string;
  /** The date shown on the result, as a date key, or null. */
  date: (row: SearchRow) => string | null;
  href: (row: SearchRow) => string;
};

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const preview = (value: unknown, max = 70): string => {
  const flat = text(value).replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max).trimEnd()}…` : flat;
};
const dateOf = (value: unknown): string | null => (typeof value === "string" && value.length >= 10 ? value.slice(0, 10) : null);

export const SEARCH_SOURCES: readonly SearchSource[] = [
  {
    table: "tasks",
    module: "Plan",
    columns: ["title", "notes"],
    softDelete: true,
    select: ["title", "life_area", "planned_date", "status"],
    title: (r) => text(r.title),
    subtitle: (r) => [text(r.life_area), r.status === "done" ? "Done" : "Open"].filter(Boolean).join(" · "),
    date: (r) => dateOf(r.planned_date),
    href: () => "/plan",
  },
  {
    table: "journal_entries",
    module: "Journal",
    columns: ["body", "prompt"],
    softDelete: true,
    select: ["entry_date", "body", "prompt"],
    title: (r) => preview(r.body) || "Entry without text",
    subtitle: (r) => preview(r.prompt, 90),
    date: (r) => dateOf(r.entry_date),
    href: (r) => `/life/journal?date=${text(r.entry_date)}`,
  },
  {
    table: "people",
    module: "People",
    columns: ["name", "relationship", "notes"],
    softDelete: true,
    select: ["name", "relationship"],
    title: (r) => text(r.name),
    subtitle: (r) => text(r.relationship),
    date: () => null,
    href: (r) => `/life/people/${text(r.id)}`,
  },
  {
    table: "learning_items",
    module: "Learning",
    columns: ["title", "provider"],
    softDelete: true,
    select: ["title", "provider", "status"],
    title: (r) => text(r.title),
    subtitle: (r) => text(r.provider),
    date: () => null,
    href: (r) => `/life/learning/${text(r.id)}`,
  },
  {
    table: "learning_notes",
    module: "Learning",
    columns: ["body"],
    softDelete: true,
    select: ["item_id", "body", "created_at"],
    title: (r) => preview(r.body) || "Note",
    subtitle: () => "Note",
    date: (r) => dateOf(r.created_at),
    href: (r) => `/life/learning/${text(r.item_id)}`,
  },
  {
    table: "health_logs",
    module: "Health",
    columns: ["title"],
    filters: { kind: "in.(workout,meal)" },
    softDelete: true,
    select: ["kind", "title", "log_date"],
    title: (r) => text(r.title) || (r.kind === "meal" ? "Meal" : "Workout"),
    subtitle: (r) => (r.kind === "meal" ? "Meal" : "Workout"),
    date: (r) => dateOf(r.log_date),
    href: () => "/life/health",
  },
  {
    table: "health_medicines",
    module: "Health",
    columns: ["name", "notes"],
    softDelete: false,
    select: ["name", "dose"],
    title: (r) => text(r.name),
    subtitle: (r) => text(r.dose),
    date: () => null,
    href: () => "/life/health/medicines",
  },
  {
    table: "health_appointments",
    module: "Health",
    columns: ["title", "place", "notes"],
    softDelete: true,
    select: ["title", "place", "starts_at"],
    title: (r) => text(r.title),
    subtitle: (r) => text(r.place),
    date: (r) => dateOf(r.starts_at),
    href: () => "/life/health/appointments",
  },
  {
    table: "home_items",
    module: "Home",
    columns: ["title", "notes"],
    softDelete: true,
    select: ["kind", "title", "item_date"],
    title: (r) => text(r.title),
    subtitle: (r) => (text(r.kind) ? text(r.kind).charAt(0).toUpperCase() + text(r.kind).slice(1) : ""),
    date: (r) => dateOf(r.item_date),
    href: () => "/life/home",
  },
  {
    table: "shopping_items",
    module: "Home",
    columns: ["name"],
    softDelete: true,
    select: ["name", "list_name"],
    title: (r) => text(r.name),
    subtitle: (r) => `Shopping: ${text(r.list_name)}`,
    date: () => null,
    href: () => "/life/home",
  },
  {
    table: "documents",
    module: "Documents",
    columns: ["title", "notes", "file_name"],
    softDelete: true,
    select: ["title", "category", "expires_on"],
    title: (r) => text(r.title),
    subtitle: (r) => text(r.category),
    date: (r) => dateOf(r.expires_on),
    href: () => "/life/home/documents",
  },
  {
    table: "content_items",
    module: "Content",
    columns: ["name", "hook", "caption"],
    softDelete: true,
    select: ["name", "stage", "publish_date"],
    title: (r) => text(r.name),
    subtitle: (r) => text(r.stage),
    date: (r) => dateOf(r.publish_date),
    href: (r) => `/life/content/${text(r.id)}`,
  },
  {
    table: "money_entries",
    module: "Money",
    columns: ["note", "category"],
    softDelete: true,
    select: ["kind", "category", "note", "entry_date"],
    title: (r) => text(r.note) || text(r.category),
    subtitle: (r) => text(r.category),
    date: (r) => dateOf(r.entry_date),
    href: () => "/life/money",
  },
  {
    table: "work_logs",
    module: "Work",
    columns: ["what", "project", "result"],
    softDelete: true,
    select: ["what", "project", "log_date"],
    title: (r) => text(r.what),
    subtitle: (r) => text(r.project),
    date: (r) => dateOf(r.log_date),
    href: () => "/life/work",
  },
  {
    table: "habits",
    module: "Habits",
    columns: ["name"],
    softDelete: false,
    select: ["name", "frequency"],
    title: (r) => text(r.name),
    subtitle: () => "Habit",
    date: () => null,
    href: () => "/life/habits",
  },
];

/** A search query cleaned for use: trimmed, with runs of spaces collapsed. Null when too short. */
export function cleanQuery(input: string): string | null {
  const cleaned = input.trim().replace(/\s+/g, " ").slice(0, SEARCH_MAX_CHARS);
  return cleaned.length >= SEARCH_MIN_CHARS ? cleaned : null;
}

/** Escapes the LIKE wildcards, so "50%" or "a_b" match only what was typed. */
export function escapeLike(query: string): string {
  return query.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** The pattern sent to the database: the query, anywhere in the text, ignoring case. */
export function likePattern(query: string): string {
  return `%${escapeLike(query)}%`;
}

export type SearchHit = {
  module: SearchModule;
  id: string;
  title: string;
  subtitle: string;
  date: string | null;
  href: string;
};

/** Turns one database row into a result. Rows without an id are skipped. */
export function toHit(source: SearchSource, row: SearchRow): SearchHit | null {
  const id = text(row.id);
  if (!id) return null;
  const withId = { ...row, id };
  return {
    module: source.module,
    id,
    title: source.title(withId) || "Untitled",
    subtitle: source.subtitle(withId),
    date: source.date(withId),
    href: source.href(withId),
  };
}

/**
 * Orders results: titles that start with the query come first, then the newest dates, then by title.
 * Duplicates (same module, id and link) are removed.
 */
export function orderHits(hits: readonly SearchHit[], query: string): SearchHit[] {
  const needle = query.toLowerCase();
  const seen = new Set<string>();
  const unique = hits.filter((h) => {
    const key = `${h.module}|${h.id}|${h.href}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.sort((a, b) => {
    const aStarts = a.title.toLowerCase().startsWith(needle) ? 0 : 1;
    const bStarts = b.title.toLowerCase().startsWith(needle) ? 0 : 1;
    if (aStarts !== bStarts) return aStarts - bStarts;
    const aDate = a.date ?? "";
    const bDate = b.date ?? "";
    if (aDate !== bDate) return bDate.localeCompare(aDate);
    return a.title.localeCompare(b.title, "en", { sensitivity: "base" });
  });
}

export function groupHits(hits: readonly SearchHit[]): Array<{ module: SearchModule; hits: SearchHit[] }> {
  return MODULE_ORDER.map((module) => ({ module, hits: hits.filter((h) => h.module === module) })).filter((g) => g.hits.length > 0);
}

/** Splits text into parts, marking the ones that match the query, so the match can be shown in bold. */
export function highlightParts(value: string, query: string): Array<{ text: string; match: boolean }> {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [{ text: value, match: false }];
  const lower = value.toLowerCase();
  const parts: Array<{ text: string; match: boolean }> = [];
  let cursor = 0;
  while (cursor < value.length) {
    const at = lower.indexOf(needle, cursor);
    if (at === -1) break;
    if (at > cursor) parts.push({ text: value.slice(cursor, at), match: false });
    parts.push({ text: value.slice(at, at + needle.length), match: true });
    cursor = at + needle.length;
  }
  if (cursor < value.length) parts.push({ text: value.slice(cursor), match: false });
  return parts;
}
