// Reads every row of a table, one page at a time. The server returns at most 1000 rows per request,
// so a single request could silently drop rows. Each page is checked for errors.

import { unwrap, type Result } from "./data";

export const PAGE_SIZE = 1000;

export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<unknown>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const got = unwrap((await page(from, from + PAGE_SIZE - 1)) as Result<T[]>);
    rows.push(...got);
    if (got.length < PAGE_SIZE) return rows;
  }
}
