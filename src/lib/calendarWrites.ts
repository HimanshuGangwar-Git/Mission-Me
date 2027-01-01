// Plans the database changes for creating, editing, moving and deleting calendar events.
// A plan lists the full rows to write (next) and the same rows as they were before (undo), so a change can be reversed.
// Nothing is written here. Series rules come from calendarRules.applySeriesEdit.
//
// Write order matters. Events are written before exceptions, because an exception points at an event. Within
// the exceptions, rows that are deleted are written first, so a moved exception never clashes with its old row
// (at most one live exception may exist for each occurrence).

import { applySeriesEdit, localDateKey, type EditScope, type EventPatch, type Repeat } from "./calendarRules";
import { calendarEventOf, repeatOf } from "./calendarItems";
import { sameRepeat, type EventValue } from "./calendarForm";
import { startOfDayUtc } from "./calendarTime";
import type { CalendarEventRow, CalendarExceptionRow, CalendarRepeatJson } from "./types";

export type Scope = EditScope;

/** The rows to write. A row with deleted_at set is a removed row. */
export type ChangeSet = { events: CalendarEventRow[]; exceptions: CalendarExceptionRow[] };

export type Plan = { next: ChangeSet; undo: ChangeSet };

export type PlanResult = { ok: true; plan: Plan } | { ok: false; error: string };

export type PlanContext = {
  userId: string;
  /** The app's timezone. */
  tz: string;
  /** The current time as an ISO string. Used for created_at, updated_at and deleted_at. */
  now: string;
  /** A new unique id. */
  newId: () => string;
};

export type EditInput = {
  base: CalendarEventRow;
  /** The start of the occurrence being edited. For an event that does not repeat, its own start. */
  occurrenceStart: string;
  scope: Scope;
  /**
   * The form's values. For one occurrence of a series, startsAt and endsAt are that occurrence's times (as
   * draftFromEvent sets them), so a change of time is measured from the occurrence being edited.
   */
  value: EventValue;
  /** True when the form changed the repeat rule. A single occurrence cannot change its repeat. */
  repeatChanged: boolean;
  /** The live exceptions of the base event. */
  exceptions: readonly CalendarExceptionRow[];
};

export type DeleteInput = {
  base: CalendarEventRow;
  occurrenceStart: string;
  scope: Scope;
  /** The live exceptions of the base event. */
  exceptions: readonly CalendarExceptionRow[];
};

function isoOf(ms: number): string {
  return new Date(ms).toISOString();
}

function repeatJson(repeat: Repeat | null): CalendarRepeatJson | null {
  if (!repeat) return null;
  return repeat.weekdays ? { kind: repeat.kind, interval: repeat.interval, weekdays: [...repeat.weekdays] } : { kind: repeat.kind, interval: repeat.interval };
}

/** A new event row from the form. Its ICS UID is built from its id, so it is never reused. */
function eventRow(value: EventValue, id: string, seriesId: string | null, repeat: Repeat | null, ctx: PlanContext, times?: { startsAt: string; endsAt: string | null; title: string; allDay: boolean }): CalendarEventRow {
  return {
    id,
    user_id: ctx.userId,
    title: times?.title ?? value.title,
    starts_at: times?.startsAt ?? value.startsAt,
    ends_at: times ? times.endsAt : value.endsAt,
    all_day: times?.allDay ?? value.allDay,
    place: value.place,
    notes: value.notes,
    life_area: value.lifeArea,
    repeat: repeatJson(repeat),
    repeat_until: repeat ? value.until : null,
    reminder_minutes: value.reminderMinutes,
    ics_uid: `${id}@mission-me`,
    series_id: seriesId,
    deleted_at: null,
    created_at: ctx.now,
    updated_at: ctx.now,
  };
}

function removed<T extends { deleted_at: string | null; updated_at: string }>(row: T, now: string): T {
  return { ...row, deleted_at: now, updated_at: now };
}

/** Creates a new event, or a new series. */
export function planCreate(value: EventValue, ctx: PlanContext): Plan {
  const id = ctx.newId();
  const row = eventRow(value, id, value.repeat ? id : null, value.repeat, ctx);
  return { next: { events: [row], exceptions: [] }, undo: { events: [removed(row, ctx.now)], exceptions: [] } };
}

/** The exceptions of a series that move with it: a soft-deleted copy of each old row, and a new row at the new place. */
function movedExceptions(
  rows: readonly CalendarExceptionRow[],
  ctx: PlanContext,
  move: (row: CalendarExceptionRow) => { eventId: string; occurrenceStart: string } | null,
): { next: CalendarExceptionRow[]; undo: CalendarExceptionRow[] } {
  const next: CalendarExceptionRow[] = [];
  const undo: CalendarExceptionRow[] = [];
  for (const row of rows) {
    const target = move(row);
    if (!target) continue;
    const copy: CalendarExceptionRow = {
      ...row,
      id: ctx.newId(),
      event_id: target.eventId,
      occurrence_start: target.occurrenceStart,
      deleted_at: null,
      created_at: ctx.now,
      updated_at: ctx.now,
    };
    next.push(removed(row, ctx.now), copy);
    undo.push(removed(copy, ctx.now), row);
  }
  return { next, undo };
}

/** Edits one event, or one occurrence of a series, with the scope the person chose. */
export function planEdit(input: EditInput, ctx: PlanContext): PlanResult {
  const { base, value } = input;
  // Only this event's own live exceptions move with it. Other events' exceptions are never touched.
  const exceptions = input.exceptions.filter((ex) => ex.event_id === base.id && ex.deleted_at === null);
  const scope: Scope = base.repeat === null ? "all" : input.scope;
  const patch: EventPatch = { title: value.title, startsAt: value.startsAt, endsAt: value.endsAt, allDay: value.allDay };
  if (input.repeatChanged) patch.repeat = value.repeat;
  const result = applySeriesEdit(calendarEventOf(base), input.occurrenceStart, scope, patch, ctx.tz);
  if (!result.ok) return { ok: false, error: result.reason };

  // The repeat rule the rows take: the form's when the person changed it, otherwise the stored one.
  const repeat = input.repeatChanged ? value.repeat : repeatOf(base.repeat);
  const occurrenceMs = Date.parse(input.occurrenceStart);

  if (result.scope === "all") {
    const patched = result.patched;
    const shift = Date.parse(patched.startsAt) - Date.parse(base.starts_at);
    const row: CalendarEventRow = {
      ...base,
      title: value.title,
      starts_at: patched.startsAt,
      ends_at: patched.endsAt,
      all_day: value.allDay,
      place: value.place,
      notes: value.notes,
      life_area: value.lifeArea,
      repeat: repeatJson(repeat),
      repeat_until: repeat ? value.until : null,
      reminder_minutes: value.reminderMinutes,
      series_id: repeat ? (base.series_id ?? base.id) : base.series_id,
      updated_at: ctx.now,
    };
    // Skipped occurrences move with the series, so a moved series does not bring a skipped occurrence back.
    const moved =
      repeat && shift !== 0
        ? movedExceptions(exceptions, ctx, (ex) => ({ eventId: base.id, occurrenceStart: isoOf(Date.parse(ex.occurrence_start) + shift) }))
        : { next: [], undo: [] };
    return {
      ok: true,
      plan: {
        next: { events: [row], exceptions: moved.next },
        undo: { events: [base], exceptions: moved.undo },
      },
    };
  }

  if (result.scope === "this") {
    const exception: CalendarExceptionRow = {
      id: ctx.newId(),
      user_id: ctx.userId,
      event_id: base.id,
      occurrence_start: result.exception.occurrenceStartsAt,
      kind: "skip",
      override: null,
      deleted_at: null,
      created_at: ctx.now,
      updated_at: ctx.now,
    };
    const overrideId = ctx.newId();
    const override = eventRow(value, overrideId, base.series_id ?? base.id, null, ctx, {
      title: result.override.title,
      startsAt: result.override.startsAt,
      endsAt: result.override.endsAt,
      allDay: result.override.allDay,
    });
    return {
      ok: true,
      plan: {
        next: { events: [override], exceptions: [exception] },
        undo: { events: [removed(override, ctx.now)], exceptions: [removed(exception, ctx.now)] },
      },
    };
  }

  // "thisAndLater": the original stops the day before, and a new series starts at the occurrence.
  const successorId = ctx.newId();
  const successor = eventRow(value, successorId, base.series_id ?? base.id, repeat, ctx, {
    title: result.successor.title,
    startsAt: result.successor.startsAt,
    endsAt: result.successor.endsAt,
    allDay: result.successor.allDay,
  });
  const stopsAt = result.truncate.until;
  const originalGone = Date.parse(stopsAt) < Date.parse(base.starts_at);
  const trimmed: CalendarEventRow = originalGone ? removed(base, ctx.now) : { ...base, repeat_until: stopsAt, updated_at: ctx.now };
  const shift = Date.parse(result.successor.startsAt) - occurrenceMs;
  const moved = movedExceptions(
    exceptions.filter((ex) => Date.parse(ex.occurrence_start) >= occurrenceMs),
    ctx,
    (ex) => ({ eventId: successorId, occurrenceStart: isoOf(Date.parse(ex.occurrence_start) + shift) }),
  );
  return {
    ok: true,
    plan: {
      next: { events: [trimmed, successor], exceptions: moved.next },
      undo: { events: [base, removed(successor, ctx.now)], exceptions: moved.undo },
    },
  };
}

/** Moves one timed occurrence (or a one-off event) to new times. The rest of the form stays as it is. */
export function planMove(input: Omit<EditInput, "value" | "repeatChanged"> & { startsAt: string; endsAt: string }, ctx: PlanContext): PlanResult {
  const { base } = input;
  const value: EventValue = {
    title: base.title,
    allDay: false,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    place: base.place,
    notes: base.notes,
    lifeArea: base.life_area,
    repeat: repeatOf(base.repeat),
    until: base.repeat_until,
    reminderMinutes: base.reminder_minutes,
  };
  return planEdit({ ...input, value, repeatChanged: false }, ctx);
}

/** Removes one occurrence, the rest of the series from that occurrence on, or the whole event. */
export function planDelete(input: DeleteInput, ctx: PlanContext): Plan {
  const { base } = input;
  const exceptions = input.exceptions.filter((ex) => ex.event_id === base.id && ex.deleted_at === null);
  const scope: Scope = base.repeat === null ? "all" : input.scope;

  if (scope === "this") {
    const exception: CalendarExceptionRow = {
      id: ctx.newId(),
      user_id: ctx.userId,
      event_id: base.id,
      occurrence_start: input.occurrenceStart,
      kind: "skip",
      override: null,
      deleted_at: null,
      created_at: ctx.now,
      updated_at: ctx.now,
    };
    return { next: { events: [], exceptions: [exception] }, undo: { events: [], exceptions: [removed(exception, ctx.now)] } };
  }

  if (scope === "thisAndLater") {
    const previousDayEnd = new Date(Date.parse(startOfDayUtc(localDateKey(input.occurrenceStart, ctx.tz), ctx.tz)) - 1).toISOString();
    const gone = Date.parse(previousDayEnd) < Date.parse(base.starts_at);
    const trimmed: CalendarEventRow = gone ? removed(base, ctx.now) : { ...base, repeat_until: previousDayEnd, updated_at: ctx.now };
    // Skipped occurrences from this point on belong to the part that is removed, so they go too.
    const fromMs = Date.parse(input.occurrenceStart);
    const later = exceptions.filter((ex) => Date.parse(ex.occurrence_start) >= fromMs);
    return {
      next: { events: [trimmed], exceptions: later.map((ex) => removed(ex, ctx.now)) },
      undo: { events: [base], exceptions: later },
    };
  }

  // "all", or a one-off event
  return { next: { events: [removed(base, ctx.now)], exceptions: [] }, undo: { events: [base], exceptions: [] } };
}

/** The rows of `changed`, placed over `rows`: a row with the same id is replaced in place, and new rows go at the end. */
export function replaceById<T extends { id: string }>(rows: readonly T[], changed: readonly T[]): T[] {
  const byId = new Map(rows.map((row) => [row.id, row] as const));
  for (const row of changed) byId.set(row.id, row);
  return [...byId.values()];
}

/** Two changes made one after the other, as one change. The later row wins when both change the same id. */
export function mergeChanges(earlier: ChangeSet, later: ChangeSet): ChangeSet {
  return { events: replaceById(earlier.events, later.events), exceptions: replaceById(earlier.exceptions, later.exceptions) };
}

/** Whether the form's repeat differs from the stored one. Used to decide whether "This event" is allowed. */
export function repeatDiffers(base: CalendarEventRow, value: EventValue): boolean {
  return !sameRepeat(repeatOf(base.repeat), value.repeat);
}
