// Small helpers shared by the Content screens. Pure, so they can be read and reasoned about on their own.

/** The message of an error, or the fallback when the error has none worth showing. */
export function reason(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** A count with Indian digit grouping, for example 12,450. */
export function countText(n: number): string {
  return n.toLocaleString("en-IN");
}

/** "Mon 4 Jan": a plain date key shown without any time zone shift. */
export function dayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** An engagement rate for the screen. No views means there is nothing to divide by, so say so. */
export function rateText(rate: number | null): string {
  return rate === null ? "No views yet" : `${rate}%`;
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
