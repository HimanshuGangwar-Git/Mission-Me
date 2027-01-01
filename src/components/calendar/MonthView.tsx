"use client";

// The month view: a Monday-first grid of the month's days, and the selected day's items as plain rows under it.

import type { KeyboardEvent } from "react";
import { Button, EmptyBlock } from "@/components/ui";
import { blockOnDay, itemsOnDay, type CalendarItem } from "@/lib/calendarItems";
import { formatDayTitle } from "@/lib/dayBlocks";
import { moveDate, type ArrowKey } from "@/lib/calendarView";
import { dayOfMonth, monthKeyOf } from "@/lib/time";
import { itemColour } from "./colour";
import { clock } from "./TimeGrid";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ARROWS: readonly string[] = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
const DOTS = 3;

export type MonthViewProps = {
  /** Whole weeks, Monday first, as dates. */
  days: string[];
  /** The month being shown, as YYYY-MM. Days from other months are dimmed. */
  month: string;
  today: string;
  items: CalendarItem[];
  selected: string;
  tz: string;
  onSelect: (date: string) => void;
  /** Enter or a double click: opens the day view on that date. */
  onOpenDay: (date: string) => void;
  onOpen: (item: CalendarItem) => void;
  onAdd: (date: string) => void;
};

export function MonthView(props: MonthViewProps) {
  const { days, month, today, items, selected, tz, onSelect, onOpenDay, onOpen, onAdd } = props;
  const dayItems = itemsOnDay(items, selected);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      onOpenDay(selected);
      return;
    }
    if (!ARROWS.includes(event.key)) return;
    event.preventDefault();
    const next = moveDate(selected, event.key as ArrowKey);
    if (days.includes(next)) onSelect(next);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="grid grid-cols-7 pb-1 text-center text-[13px] text-muted">
          {WEEKDAYS.map((name) => (
            <span key={name}>{name}</span>
          ))}
        </div>
        <div
          role="group"
          aria-label="Days of the month. Arrow keys move between days, Enter opens the day."
          tabIndex={0}
          onKeyDown={onKeyDown}
          className="grid grid-cols-7 gap-1 rounded-2xl focus:outline-2 focus:outline-offset-2 focus:outline-focus"
        >
          {days.map((day) => {
            const inMonth = monthKeyOf(day) === month;
            const isSelected = day === selected;
            const isToday = day === today;
            const onDay = itemsOnDay(items, day);
            const count = onDay.length;
            return (
              <button
                key={day}
                type="button"
                onClick={() => onSelect(day)}
                onDoubleClick={() => onOpenDay(day)}
                aria-label={`${formatDayTitle(day)}${count > 0 ? `, ${count} ${count === 1 ? "item" : "items"}` : ""}`}
                aria-pressed={isSelected}
                className={`tap flex min-h-14 flex-col items-center justify-start gap-1 rounded-2xl px-1 py-2 text-[16px] tabular-nums ${
                  isSelected ? "bg-accent text-on-accent font-semibold" : inMonth ? "text-fg" : "text-muted"
                } ${isToday && !isSelected ? "ring-2 ring-inset ring-focus font-semibold" : ""}`}
              >
                <span>{dayOfMonth(day)}</span>
                <span className="flex h-1.5 items-center gap-1" aria-hidden>
                  {onDay.slice(0, DOTS).map((item) => (
                    <span key={item.key} className="h-1.5 w-1.5 rounded-full" style={{ background: isSelected ? "currentColor" : itemColour(item) }} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <section aria-labelledby="agenda-heading" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h2 id="agenda-heading" className="font-display text-xl font-semibold">
            {formatDayTitle(selected)}
          </h2>
          <Button variant="secondary" onClick={() => onOpenDay(selected)}>
            Open day
          </Button>
        </div>
        {dayItems.length === 0 ? (
          <EmptyBlock title="Nothing on this day" text="Add an event, or pick another day." action={<Button variant="primary" onClick={() => onAdd(selected)}>Add an event</Button>} />
        ) : (
          <ul className="flex flex-col">
            {dayItems.map((item) => {
              const block = blockOnDay(item, selected, tz);
              const when = item.allDay || !block ? "All day" : `${clock(block.start)} to ${clock(block.end)}`;
              return (
                <li key={item.key} className="border-b border-line last:border-b-0">
                  <button type="button" onClick={() => onOpen(item)} className="tap flex w-full min-w-0 items-stretch gap-3 py-3 text-left">
                    <span className="w-1 shrink-0 rounded-full" style={{ background: itemColour(item) }} aria-hidden />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[15px] tabular-nums text-muted">{when}</span>
                      <span className="truncate text-[16px] font-semibold">{item.title}</span>
                      {item.detail ? <span className="truncate text-[14px] text-muted">{item.detail}</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
