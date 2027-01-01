// Home rules: renewals, warranties, chores, travel plans and shopping lists. No database or screen code here.

import { addDays, diffDays } from "./time";
import type { HomeItemRow, HomeKind, ShoppingItemRow } from "./types";

export const HOME_LIMITS = { title: 160, notes: 2000, shopItem: 160, quantity: 40, listName: 60, repeatMax: 366 } as const;
export const RENEWAL_SOON_DAYS = 30;

export const HOME_KIND_LABEL: Record<HomeKind, string> = { renewal: "Renewal", warranty: "Warranty", chore: "Chore", travel: "Travel" };

export type DateState = "none" | "overdue" | "soon" | "later";

/** Where a date sits against today: overdue, due within `soonDays`, later, or no date at all. */
export function dateState(date: string | null, today: string, soonDays: number = RENEWAL_SOON_DAYS): DateState {
  if (!date) return "none";
  if (date < today) return "overdue";
  if (diffDays(today, date) <= soonDays) return "soon";
  return "later";
}

/** The words for a date against today: "Due today" for today itself, otherwise the state label. */
export function dueWording(date: string | null, today: string, soonDays: number = RENEWAL_SOON_DAYS): string {
  if (date !== null && date === today) return "Due today";
  return stateLabel(dateState(date, today, soonDays));
}

export function stateLabel(state: DateState): string {
  switch (state) {
    case "overdue":
      return "Overdue";
    case "soon":
      return "Due soon";
    case "later":
      return "Later";
    default:
      return "No date";
  }
}

/** When a chore is next due. A repeating chore counts from the day it was last done. */
export function choreDueOn(item: Pick<HomeItemRow, "item_date" | "last_done_on" | "repeat_every_days">): string | null {
  if (item.repeat_every_days !== null && item.last_done_on !== null) return addDays(item.last_done_on, item.repeat_every_days);
  return item.item_date;
}

/** The date that decides a renewal, warranty or chore. Done items have no date that needs attention. */
export function itemDueOn(item: HomeItemRow): string | null {
  return item.kind === "chore" ? choreDueOn(item) : item.item_date;
}

/** Renewals, warranties and chores that are overdue or due soon, most urgent first. */
export function attentionItems(items: readonly HomeItemRow[], today: string, soonDays: number = RENEWAL_SOON_DAYS): HomeItemRow[] {
  return items
    .filter((i) => i.deleted_at === null && !i.archived && !i.done && i.kind !== "travel")
    .filter((i) => {
      const state = dateState(itemDueOn(i), today, soonDays);
      return state === "overdue" || state === "soon";
    })
    .sort((a, b) => (itemDueOn(a) ?? "").localeCompare(itemDueOn(b) ?? ""));
}

/**
 * The change to save when a chore is ticked off. A chore that repeats is due again after its interval.
 * A chore that does not repeat is finished.
 */
export function choreDonePatch(item: Pick<HomeItemRow, "repeat_every_days">, today: string): Pick<HomeItemRow, "last_done_on" | "done"> {
  return item.repeat_every_days !== null ? { last_done_on: today, done: false } : { last_done_on: today, done: true };
}

export type TravelState = "undated" | "upcoming" | "now" | "past";

export function travelState(start: string | null, end: string | null, today: string): TravelState {
  if (!start) return "undated";
  const last = end ?? start;
  if (last < today) return "past";
  if (start > today) return "upcoming";
  return "now";
}

export function repeatLabel(days: number | null): string {
  if (days === null) return "Does not repeat";
  if (days === 1) return "Every day";
  if (days === 7) return "Every week";
  return `Every ${days} days`;
}

export type ShoppingGroup = { listName: string; open: ShoppingItemRow[]; done: ShoppingItemRow[] };

/** Shopping items grouped by list. Lists are sorted by name. Open items come before ticked ones. */
export function groupShopping(items: readonly ShoppingItemRow[]): ShoppingGroup[] {
  const byList = new Map<string, ShoppingItemRow[]>();
  for (const item of items) {
    if (item.deleted_at !== null) continue;
    const list = byList.get(item.list_name) ?? [];
    list.push(item);
    byList.set(item.list_name, list);
  }
  const order = (a: ShoppingItemRow, b: ShoppingItemRow) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);
  return [...byList.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "en", { sensitivity: "base" }))
    .map(([listName, list]) => ({
      listName,
      open: list.filter((i) => !i.done).sort(order),
      done: list.filter((i) => i.done).sort(order),
    }));
}

/** Documents that have expired or expire soon are flagged on the Home screen. */
export function documentState(expiresOn: string | null, today: string): DateState {
  return dateState(expiresOn, today);
}
