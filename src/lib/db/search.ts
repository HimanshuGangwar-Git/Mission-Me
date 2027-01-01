// Global search. One request per searched column, all run together. Row Level Security limits each one
// to the signed-in user's rows. If one area fails (for example, its table is missing because a migration
// has not been run), the other areas still show results and the failed areas are named.

import { likePattern, orderHits, RESULTS_PER_SOURCE, SEARCH_SOURCES, toHit, type SearchHit, type SearchRow, type SearchSource } from "../search";
import type { Db, Result } from "./data";

export type SearchOutcome = {
  hits: SearchHit[];
  /** Modules whose search failed. Shown to the user, so a partial result is never mistaken for a complete one. */
  failedModules: string[];
};

export async function runSearch(db: Db, userId: string, query: string): Promise<SearchOutcome> {
  const pattern = likePattern(query);
  const jobs = SEARCH_SOURCES.flatMap((source) => source.columns.map((column) => ({ source, column })));

  const results = await Promise.all(
    jobs.map(async ({ source, column }) => {
      let request = db
        .from(source.table)
        .select(["id", ...source.select].join(","))
        .eq("user_id", userId)
        .ilike(column, pattern);
      if (source.softDelete) request = request.is("deleted_at", null);
      for (const [key, value] of Object.entries(source.filters ?? {})) {
        const dot = value.indexOf(".");
        request = request.filter(key, value.slice(0, dot), value.slice(dot + 1));
      }
      const res = (await request.limit(RESULTS_PER_SOURCE)) as Result<SearchRow[]>;
      return { source, rows: res.error ? null : (res.data ?? []) };
    }),
  );

  const hits: SearchHit[] = [];
  const failed = new Set<string>();
  for (const result of results) {
    if (result.rows === null) {
      failed.add(result.source.module);
      continue;
    }
    for (const row of result.rows) {
      const hit = toHit(result.source as SearchSource, row);
      if (hit) hits.push(hit);
    }
  }
  return { hits: orderHits(hits, query), failedModules: [...failed] };
}
