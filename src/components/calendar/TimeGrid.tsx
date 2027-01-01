"use client";

// The time grid for the week and day views. Blocks can be moved and resized by pointer: a mouse starts a drag after a
// few pixels of movement, a finger starts one after a long press (so scrolling still works). The keyboard moves a cursor
// over the grid; Enter opens what is under it. All times are minutes after local midnight.

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { formatDayTitle } from "@/lib/dayBlocks";
import { blockOnDay, itemsOnDay, type CalendarItem } from "@/lib/calendarItems";
import { PX_PER_HOUR, SLOT_MINUTES, dragMinutes, layoutLanes, moveCursor, type ArrowKey, type Cursor } from "@/lib/calendarView";
import { dayOfMonth, minutesToTime, weekdayMondayFirst } from "@/lib/time";
import { itemColour } from "./colour";

const PX_PER_MINUTE = PX_PER_HOUR / 60;
const DAY_MINUTES = 1440;
const HOLD_MS = 450;
const MOUSE_SLOP_PX = 4;
const TOUCH_SLOP_PX = 10;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ARROWS: readonly string[] = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];

/** Only an event that starts and ends on one day can be moved or resized on the grid. */
export function isMovable(item: CalendarItem): boolean {
  return item.source === "event" && !item.allDay && item.firstDay === item.lastDay;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** A minute count as a clock time. 1440 is the end of the day, shown as 24:00. */
export function clock(minutes: number): string {
  return minutes >= DAY_MINUTES ? "24:00" : minutesToTime(minutes);
}

type Gesture = {
  item: CalendarItem;
  mode: "move" | "resize";
  pointerId: number;
  pointerType: string;
  originX: number;
  originY: number;
  originDay: string;
  startMinutes: number;
  endMinutes: number;
  day: string;
  start: number;
  end: number;
  active: boolean;
  hold: number | null;
};

type Preview = { key: string; day: string; start: number; end: number };

type Placement = { key: string; item: CalendarItem; day: string; start: number; end: number; dragging: boolean };

export type TimeGridProps = {
  /** One date for the day view, seven for the week view, in order. */
  days: string[];
  tz: string;
  today: string;
  items: CalendarItem[];
  cursor: Cursor;
  onCursor: (cursor: Cursor) => void;
  /** Opens an event for editing, or a read-only item at its own screen. */
  onOpen: (item: CalendarItem) => void;
  /** Enter on the cursor: opens the item under it, or starts a new event there. */
  onEnter: (cursor: Cursor) => void;
  /** A double click on an empty part of a day: starts a new event there. */
  onCreate: (date: string, minutes: number) => void;
  /** A block was dropped in a new place or given a new length. */
  onMove: (item: CalendarItem, day: string, start: number, end: number) => void;
  /** Week view: a day name was chosen, so the day view opens on it. */
  onPickDay?: (date: string) => void;
};

function placementsFor(items: readonly CalendarItem[], days: readonly string[], tz: string, preview: Preview | null): Placement[] {
  const out: Placement[] = [];
  for (const item of items) {
    if (item.allDay || item.startsAt === null) continue;
    if (preview && preview.key === item.key) continue;
    for (const day of days) {
      const block = blockOnDay(item, day, tz);
      if (block) out.push({ key: item.key, item, day, start: block.start, end: block.end, dragging: false });
    }
  }
  if (preview && days.includes(preview.day)) {
    const item = items.find((i) => i.key === preview.key);
    if (item) out.push({ key: item.key, item, day: preview.day, start: preview.start, end: preview.end, dragging: true });
  }
  return out;
}

export function TimeGrid(props: TimeGridProps) {
  const { days, tz, today, items, cursor, onCursor, onOpen, onEnter, onCreate, onMove, onPickDay } = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const dragging = preview !== null;

  // Start the grid at 07:00, so the usual day is in view.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 7 * PX_PER_HOUR - 8;
  }, []);

  // While a block is held after a long press, a finger moving must not scroll the page.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !dragging) return;
    const stop = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, [dragging]);

  const placements = placementsFor(items, days, tz, preview);
  const cursorItems = cursorText(items, cursor, tz);

  function cancelHold(g: Gesture | null) {
    if (g && g.hold !== null) window.clearTimeout(g.hold);
    if (g) g.hold = null;
  }

  function activate() {
    const g = gestureRef.current;
    if (!g || g.active) return;
    g.active = true;
    setPreview({ key: g.item.key, day: g.day, start: g.start, end: g.end });
  }

  function dayAt(x: number, y: number): string | null {
    const element = document.elementFromPoint(x, y) as HTMLElement | null;
    return element?.closest<HTMLElement>("[data-day]")?.dataset.day ?? null;
  }

  function beginGesture(event: PointerEvent<HTMLDivElement>, placement: Placement) {
    if (!isMovable(placement.item)) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const mode = (event.target as HTMLElement).dataset.handle === "resize" ? "resize" : "move";
    const g: Gesture = {
      item: placement.item,
      mode,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      originX: event.clientX,
      originY: event.clientY,
      originDay: placement.day,
      startMinutes: placement.start,
      endMinutes: placement.end,
      day: placement.day,
      start: placement.start,
      end: placement.end,
      active: false,
      hold: null,
    };
    if (event.pointerType !== "mouse") g.hold = window.setTimeout(activate, HOLD_MS);
    gestureRef.current = g;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveGesture(event: PointerEvent<HTMLDivElement>) {
    const g = gestureRef.current;
    if (!g || event.pointerId !== g.pointerId) return;
    if (!g.active) {
      const distance = Math.hypot(event.clientX - g.originX, event.clientY - g.originY);
      if (g.pointerType === "mouse" && distance > MOUSE_SLOP_PX) activate();
      // A finger that moves before the hold is a scroll, so the gesture is dropped.
      if (g.pointerType !== "mouse" && distance > TOUCH_SLOP_PX) {
        cancelHold(g);
        gestureRef.current = null;
        return;
      }
      if (!g.active) return;
    }
    const delta = dragMinutes(event.clientY - g.originY);
    if (g.mode === "move") {
      const duration = g.endMinutes - g.startMinutes;
      g.day = dayAt(event.clientX, event.clientY) ?? g.day;
      g.start = clamp(g.startMinutes + delta, 0, DAY_MINUTES - duration);
      g.end = g.start + duration;
    } else {
      g.end = clamp(g.endMinutes + delta, g.startMinutes + SLOT_MINUTES, DAY_MINUTES);
    }
    setPreview({ key: g.item.key, day: g.day, start: g.start, end: g.end });
  }

  function endGesture(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    const g = gestureRef.current;
    if (!g || event.pointerId !== g.pointerId) return;
    cancelHold(g);
    gestureRef.current = null;
    setPreview(null);
    if (!g.active) return; // A plain press: the click opens the item.
    suppressClick.current = true;
    window.setTimeout(() => {
      suppressClick.current = false;
    }, 0);
    const changed = g.day !== g.originDay || g.start !== g.startMinutes || g.end !== g.endMinutes;
    if (commit && changed) onMove(g.item, g.day, g.start, g.end);
  }

  /** The minute under a pointer in a day column, rounded down to the slot it is in. */
  function minuteAt(event: MouseEvent<HTMLDivElement>): number {
    const rect = event.currentTarget.getBoundingClientRect();
    const minutes = (event.clientY - rect.top) / PX_PER_MINUTE;
    return clamp(Math.floor(minutes / SLOT_MINUTES) * SLOT_MINUTES, 0, DAY_MINUTES - SLOT_MINUTES);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      onEnter(cursor);
      return;
    }
    if (!ARROWS.includes(event.key)) return;
    event.preventDefault();
    const next = moveCursor(cursor, event.key as ArrowKey);
    if (days.includes(next.date)) onCursor(next);
  }

  const columnWidth = days.length > 1 ? "minmax(6rem, 1fr)" : "minmax(0, 1fr)";
  const gridColumns = `3.5rem repeat(${days.length}, ${columnWidth})`;
  const bodyHeight = DAY_MINUTES * PX_PER_MINUTE;
  const hourLines = Array.from({ length: 24 }, (_, hour) => (
    <div key={hour} aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-line" style={{ top: hour * PX_PER_HOUR }} />
  ));

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[14px] text-muted" aria-live="polite">
        {cursorItems}
      </p>
      <div
        ref={scrollRef}
        role="group"
        aria-label="Time grid. Arrow keys move the cursor, Enter opens the item under it."
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="max-h-[70vh] overflow-auto rounded-2xl border border-line focus:outline-2 focus:outline-offset-2 focus:outline-focus"
      >
        <div className="grid min-w-max" style={{ gridTemplateColumns: gridColumns }}>
          {/* Header: the day names, and the all-day row under them. */}
          <div className="sticky top-0 z-10 bg-sheet" />
          {days.map((day) => {
            const weekday = WEEKDAYS[weekdayMondayFirst(day)] ?? "";
            const isToday = day === today;
            return (
              <div key={`head-${day}`} className="sticky top-0 z-10 flex flex-col items-center gap-0.5 bg-sheet py-2">
                <button
                  type="button"
                  onClick={() => onPickDay?.(day)}
                  disabled={!onPickDay}
                  aria-label={formatDayTitle(day)}
                  className={`tap rounded-full px-3 text-[14px] ${isToday ? "bg-top-active font-bold text-top-active-fg" : "text-muted"} ${onPickDay ? "" : "cursor-default"}`}
                >
                  {weekday} {dayOfMonth(day)}
                </button>
              </div>
            );
          })}
          <div className="flex items-center justify-end pr-2 text-[13px] text-muted">All day</div>
          {days.map((day) => (
            <div key={`allday-${day}`} className="flex flex-col gap-1 border-l border-line px-1 py-1">
              {itemsOnDay(items.filter((i) => i.allDay), day).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onOpen(item)}
                  className="tap flex min-w-0 items-center gap-2 rounded-lg px-1 text-left text-[14px]"
                >
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: itemColour(item) }} aria-hidden />
                  <span className="truncate">{item.title}</span>
                </button>
              ))}
            </div>
          ))}

          {/* Body: the hour labels, then one column per day. */}
          <div className="relative" style={{ height: bodyHeight }}>
            {Array.from({ length: 24 }, (_, hour) => (
              <span key={hour} className="absolute right-2 -translate-y-1/2 text-[13px] tabular-nums text-muted" style={{ top: hour * PX_PER_HOUR }}>
                {String(hour).padStart(2, "0")}:00
              </span>
            ))}
          </div>
          {days.map((day) => {
            const laid = layoutLanes(placements.filter((p) => p.day === day));
            return (
              <div
                key={`col-${day}`}
                data-day={day}
                className="relative border-l border-line"
                style={{ height: bodyHeight }}
                onClick={(event) => onCursor({ date: day, minutes: minuteAt(event) })}
                onDoubleClick={(event) => onCreate(day, minuteAt(event))}
              >
                {hourLines}
                {cursor.date === day ? (
                  <div className="pointer-events-none absolute inset-x-0 h-0.5 bg-focus" style={{ top: cursor.minutes * PX_PER_MINUTE }} aria-hidden />
                ) : null}
                {laid.map((p) => {
                  const width = 100 / p.lanes;
                  const movable = isMovable(p.item);
                  const height = Math.max(22, (p.end - p.start) * PX_PER_MINUTE);
                  return (
                    <div
                      key={`${p.key}-${p.day}`}
                      role="button"
                      tabIndex={-1}
                      aria-label={`${p.item.title}, ${formatDayTitle(day)}, ${clock(p.start)} to ${clock(p.end)}${p.item.readOnly ? `. ${p.item.detail}` : ""}`}
                      onPointerDown={(event) => beginGesture(event, p)}
                      onPointerMove={moveGesture}
                      onPointerUp={(event) => endGesture(event, true)}
                      onPointerCancel={(event) => endGesture(event, false)}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (!suppressClick.current) onOpen(p.item);
                      }}
                      onDoubleClick={(event) => event.stopPropagation()}
                      onContextMenu={(event) => {
                        if (movable) event.preventDefault();
                      }}
                      className={`absolute select-none overflow-hidden rounded-xl px-2 py-1 text-left text-[14px] leading-tight text-on-accent ${movable ? "cursor-grab" : "cursor-pointer"} ${p.dragging ? "opacity-80 ring-2 ring-focus" : ""}`}
                      style={{
                        top: p.start * PX_PER_MINUTE,
                        height,
                        left: `calc(${p.lane * width}% + 2px)`,
                        width: `calc(${width}% - 4px)`,
                        background: itemColour(p.item),
                        WebkitTouchCallout: "none",
                      }}
                    >
                      <span className="block truncate font-semibold">{p.item.title}</span>
                      {height >= 40 ? <span className="block truncate text-[13px] opacity-90">{`${clock(p.start)} to ${clock(p.end)}`}</span> : null}
                      {movable ? <span data-handle="resize" className="absolute inset-x-0 bottom-0 h-3 cursor-ns-resize" aria-hidden /> : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** What is at the cursor, in words, for the line above the grid and for screen readers. */
function cursorText(items: readonly CalendarItem[], cursor: Cursor, tz: string): string {
  const at = `${formatDayTitle(cursor.date)}, ${minutesToTime(cursor.minutes)}.`;
  const here = items.find((item) => {
    const block = blockOnDay(item, cursor.date, tz);
    return block !== null && block.start <= cursor.minutes && cursor.minutes < block.end;
  });
  return here ? `${at} ${here.title}. Press Enter to open it.` : `${at} Nothing planned. Press Enter to add an event here.`;
}
