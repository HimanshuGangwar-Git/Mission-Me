import { blockColour } from "@/lib/dayBlocks";
import type { CalendarItem } from "@/lib/calendarItems";

/**
 * The colour of an item, as a CSS value. An event takes its life area's colour (the stored label is lowercased first,
 * because blockColour expects lowercase). Other modules have a colour of their own, and holidays are grey.
 */
export function itemColour(item: CalendarItem): string {
  switch (item.source) {
    case "event":
      return blockColour(item.lifeArea ? item.lifeArea.toLowerCase() : null);
    case "task":
      return "var(--arc-work)";
    case "bill":
      return "var(--arc-money)";
    case "content":
      return "var(--arc-content)";
    case "holiday":
      return "var(--muted)";
  }
}
