import { describe, expect, it } from "vitest";
import type { EventValue } from "@/lib/calendarForm";
import { mergeChanges, planCreate, planDelete, planEdit, planMove, repeatDiffers, replaceById, type Plan, type PlanContext, type PlanResult } from "@/lib/calendarWrites";
import type { CalendarEventRow, CalendarExceptionRow } from "@/lib/types";

// Asia/Kolkata: 09:00 on Monday 11 January 2027 is 03:30 UTC. Weekly series on Mondays from that day.
const TZ = "Asia/Kolkata";
const NOW = "2027-01-01T00:00:00.000Z";
const MON_11 = "2027-01-11T03:30:00.000Z";
const MON_18 = "2027-01-18T03:30:00.000Z";
const MON_25 = "2027-01-25T03:30:00.000Z";
// The form's times when it edits the occurrence on 18 January at its usual time.
const onMon18 = { startsAt: MON_18, endsAt: "2027-01-18T04:30:00.000Z" };

function makeCtx(): PlanContext {
  let count = 0;
  return { userId: "u1", tz: TZ, now: NOW, newId: () => `n${++count}` };
}

function planOf(result: PlanResult): Plan {
  if (!result.ok) throw new Error(`expected a plan, got: ${result.error}`);
  return result.plan;
}

const series: CalendarEventRow = {
  id: "s1",
  user_id: "u1",
  title: "Team call",
  starts_at: MON_11,
  ends_at: "2027-01-11T04:30:00.000Z",
  all_day: false,
  place: "Room 2",
  notes: "Bring the plan",
  life_area: "Work",
  repeat: { kind: "weekly", interval: 1, weekdays: [0] },
  repeat_until: null,
  reminder_minutes: 10,
  ics_uid: "s1@mission-me",
  series_id: "s1",
  deleted_at: null,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const oneOff: CalendarEventRow = {
  ...series,
  id: "o1",
  title: "Dentist",
  starts_at: "2027-01-14T04:00:00.000Z",
  ends_at: "2027-01-14T05:00:00.000Z",
  repeat: null,
  series_id: null,
  ics_uid: "o1@mission-me",
  reminder_minutes: null,
};

/** A form value shaped like the series as it is stored. Tests change the fields they need. */
function valueOf(row: CalendarEventRow, over: Partial<EventValue> = {}): EventValue {
  return {
    title: row.title,
    allDay: row.all_day,
    startsAt: row.starts_at,
    endsAt: row.ends_at ?? row.starts_at,
    place: row.place,
    notes: row.notes,
    lifeArea: row.life_area,
    repeat: row.repeat ? { kind: "weekly", interval: 1, weekdays: [0] } : null,
    until: row.repeat_until,
    reminderMinutes: row.reminder_minutes,
    ...over,
  };
}

function skip(id: string, occurrence: string, over: Partial<CalendarExceptionRow> = {}): CalendarExceptionRow {
  return {
    id,
    user_id: "u1",
    event_id: "s1",
    occurrence_start: occurrence,
    kind: "skip",
    override: null,
    deleted_at: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...over,
  };
}

const ONE_HOUR_LATER = { startsAt: "2027-01-18T05:30:00.000Z", endsAt: "2027-01-18T06:30:00.000Z" };

describe("creating", () => {
  it("writes a one-off event as one new row, with its own ICS UID and no series", () => {
    const plan = planCreate(valueOf(oneOff), makeCtx());
    expect(plan.next.events).toHaveLength(1);
    expect(plan.next.events[0]).toMatchObject({ id: "n1", user_id: "u1", series_id: null, repeat: null, ics_uid: "n1@mission-me" });
    expect(plan.next.exceptions).toEqual([]);
    expect(plan.undo.events[0]).toMatchObject({ id: "n1", deleted_at: NOW });
  });

  it("makes a repeating event the first event of its own series", () => {
    const value = valueOf(series, { repeat: { kind: "weekly", interval: 2, weekdays: [0, 2] } });
    const plan = planCreate(value, makeCtx());
    expect(plan.next.events[0]).toMatchObject({
      id: "n1",
      series_id: "n1",
      repeat: { kind: "weekly", interval: 2, weekdays: [0, 2] },
    });
  });
});

describe("editing one occurrence (this)", () => {
  it("skips the occurrence and saves the change as a one-off event in its place", () => {
    const value = valueOf(series, { title: "Team call (moved)", ...ONE_HOUR_LATER });
    const plan = planOf(planEdit({ base: series, occurrenceStart: MON_18, scope: "this", value, repeatChanged: false, exceptions: [] }, makeCtx()));

    expect(plan.next.exceptions).toEqual([
      expect.objectContaining({ id: "n1", event_id: "s1", occurrence_start: MON_18, kind: "skip", deleted_at: null }),
    ]);
    expect(plan.next.events).toEqual([
      expect.objectContaining({
        id: "n2",
        title: "Team call (moved)",
        starts_at: ONE_HOUR_LATER.startsAt,
        ends_at: ONE_HOUR_LATER.endsAt,
        repeat: null,
        series_id: "s1",
        ics_uid: "n2@mission-me",
      }),
    ]);
  });

  it("undoes to removed rows, so the series is back as it was", () => {
    const plan = planOf(planEdit({ base: series, occurrenceStart: MON_18, scope: "this", value: valueOf(series, ONE_HOUR_LATER), repeatChanged: false, exceptions: [] }, makeCtx()));
    expect(plan.undo.events.map((r) => r.deleted_at)).toEqual([NOW]);
    expect(plan.undo.exceptions.map((r) => r.deleted_at)).toEqual([NOW]);
  });

  it("refuses a change of repeat for a single occurrence", () => {
    const result = planEdit(
      { base: series, occurrenceStart: MON_18, scope: "this", value: valueOf(series, { repeat: { kind: "daily", interval: 1 } }), repeatChanged: true, exceptions: [] },
      makeCtx(),
    );
    expect(result).toEqual({ ok: false, error: "A single occurrence cannot change its repeat." });
  });

  it("moves one timed occurrence through planMove, keeping the rest of the event", () => {
    const plan = planOf(planMove({ base: series, occurrenceStart: MON_18, scope: "this", exceptions: [], ...ONE_HOUR_LATER }, makeCtx()));
    expect(plan.next.events[0]).toMatchObject({ title: "Team call", place: "Room 2", notes: "Bring the plan", starts_at: ONE_HOUR_LATER.startsAt });
    expect(plan.next.exceptions[0]).toMatchObject({ occurrence_start: MON_18, kind: "skip" });
  });
});

describe("editing this and later", () => {
  it("ends the series the day before, and starts a new series on the occurrence", () => {
    const plan = planOf(planEdit({ base: series, occurrenceStart: MON_18, scope: "thisAndLater", value: valueOf(series, { title: "Team call v2", ...onMon18 }), repeatChanged: false, exceptions: [] }, makeCtx()));
    const [trimmed, successor] = plan.next.events;
    expect(trimmed).toMatchObject({ id: "s1", repeat_until: "2027-01-17T18:29:59.999Z", deleted_at: null });
    expect(successor).toMatchObject({ id: "n1", title: "Team call v2", starts_at: MON_18, series_id: "s1", ics_uid: "n1@mission-me" });
    expect(successor?.repeat).toEqual({ kind: "weekly", interval: 1, weekdays: [0] });
  });

  it("moves the skips from that day on to the new series, and leaves earlier ones where they are", () => {
    const earlier = skip("x-early", MON_11);
    const later = skip("x-late", MON_25);
    const plan = planOf(
      planEdit({ base: series, occurrenceStart: MON_18, scope: "thisAndLater", value: valueOf(series, onMon18), repeatChanged: false, exceptions: [earlier, later] }, makeCtx()),
    );
    expect(plan.next.exceptions).toEqual([
      expect.objectContaining({ id: "x-late", deleted_at: NOW }),
      expect.objectContaining({ event_id: "n1", occurrence_start: MON_25, kind: "skip", deleted_at: null }),
    ]);
    expect(plan.next.exceptions.some((r) => r.id === "x-early")).toBe(false);
  });

  it("removes the original when the change starts at its first occurrence", () => {
    const plan = planOf(planEdit({ base: series, occurrenceStart: MON_11, scope: "thisAndLater", value: valueOf(series), repeatChanged: false, exceptions: [] }, makeCtx()));
    expect(plan.next.events[0]).toMatchObject({ id: "s1", deleted_at: NOW });
  });

  it("gives the new series the changed repeat rule, and the form's end date", () => {
    const until = "2027-03-01T18:29:59.999Z";
    const value = valueOf(series, { repeat: { kind: "weekly", interval: 2, weekdays: [0] }, until, ...onMon18 });
    const plan = planOf(planEdit({ base: series, occurrenceStart: MON_18, scope: "thisAndLater", value, repeatChanged: true, exceptions: [] }, makeCtx()));
    expect(plan.next.events[1]).toMatchObject({ repeat: { kind: "weekly", interval: 2, weekdays: [0] }, repeat_until: until });
  });
});

describe("editing the whole series (all)", () => {
  it("moves the series by the change in the occurrence's time, and moves the skips with it", () => {
    // The occurrence on 18 January moves from 09:00 to 11:00 in Kolkata, so the series moves two hours.
    const plan = planOf(
      planEdit(
        { base: series, occurrenceStart: MON_18, scope: "all", value: valueOf(series, { startsAt: "2027-01-18T05:30:00.000Z", endsAt: "2027-01-18T06:30:00.000Z" }), repeatChanged: false, exceptions: [skip("x1", MON_18)] },
        makeCtx(),
      ),
    );
    expect(plan.next.events).toEqual([expect.objectContaining({ id: "s1", starts_at: "2027-01-11T05:30:00.000Z", series_id: "s1" })]);
    expect(plan.next.exceptions).toEqual([
      expect.objectContaining({ id: "x1", deleted_at: NOW }),
      expect.objectContaining({ event_id: "s1", occurrence_start: "2027-01-18T05:30:00.000Z", kind: "skip", deleted_at: null }),
    ]);
  });

  it("keeps the dates and the skips when only the title changes", () => {
    const plan = planOf(planEdit({ base: series, occurrenceStart: MON_18, scope: "all", value: valueOf(series, { title: "Standup", ...onMon18 }), repeatChanged: false, exceptions: [skip("x1", MON_18)] }, makeCtx()));
    expect(plan.next.events[0]).toMatchObject({ title: "Standup", starts_at: MON_11, ends_at: series.ends_at });
    expect(plan.next.exceptions).toEqual([]);
  });

  it("undoes to the row as it was", () => {
    const plan = planOf(planEdit({ base: series, occurrenceStart: MON_18, scope: "all", value: valueOf(series, { title: "Standup", ...onMon18 }), repeatChanged: false, exceptions: [] }, makeCtx()));
    expect(plan.undo.events).toEqual([series]);
  });

  it("edits a one-off event as a whole, whatever scope was asked for", () => {
    const plan = planOf(planEdit({ base: oneOff, occurrenceStart: oneOff.starts_at, scope: "this", value: valueOf(oneOff, { title: "Dentist (checkup)" }), repeatChanged: false, exceptions: [] }, makeCtx()));
    expect(plan.next.events).toEqual([expect.objectContaining({ id: "o1", title: "Dentist (checkup)", series_id: null })]);
    expect(plan.next.exceptions).toEqual([]);
  });
});

describe("deleting", () => {
  it("deleting one occurrence adds a skip, and undo removes it", () => {
    const plan = planDelete({ base: series, occurrenceStart: MON_18, scope: "this", exceptions: [] }, makeCtx());
    expect(plan.next.events).toEqual([]);
    expect(plan.next.exceptions).toEqual([expect.objectContaining({ event_id: "s1", occurrence_start: MON_18, kind: "skip", deleted_at: null })]);
    expect(plan.undo.exceptions.map((r) => r.deleted_at)).toEqual([NOW]);
  });

  it("deleting this and following trims the series and removes the skips from that day on", () => {
    const later = skip("x-late", MON_25);
    const plan = planDelete({ base: series, occurrenceStart: MON_18, scope: "thisAndLater", exceptions: [skip("x-early", MON_11), later] }, makeCtx());
    expect(plan.next.events).toEqual([expect.objectContaining({ id: "s1", repeat_until: "2027-01-17T18:29:59.999Z", deleted_at: null })]);
    expect(plan.next.exceptions).toEqual([expect.objectContaining({ id: "x-late", deleted_at: NOW })]);
    expect(plan.undo.exceptions).toEqual([later]);
    expect(plan.undo.events).toEqual([series]);
  });

  it("deleting this and following from the first occurrence removes the series", () => {
    const plan = planDelete({ base: series, occurrenceStart: MON_11, scope: "thisAndLater", exceptions: [] }, makeCtx());
    expect(plan.next.events).toEqual([expect.objectContaining({ id: "s1", deleted_at: NOW })]);
  });

  it("deleting all removes the event, and undo restores it exactly", () => {
    const plan = planDelete({ base: series, occurrenceStart: MON_18, scope: "all", exceptions: [] }, makeCtx());
    expect(plan.next.events).toEqual([expect.objectContaining({ id: "s1", deleted_at: NOW })]);
    expect(plan.undo.events).toEqual([series]);
  });

  it("a one-off event is deleted as a whole, whatever scope was asked for", () => {
    const plan = planDelete({ base: oneOff, occurrenceStart: oneOff.starts_at, scope: "this", exceptions: [] }, makeCtx());
    expect(plan.next.events).toEqual([expect.objectContaining({ id: "o1", deleted_at: NOW })]);
    expect(plan.next.exceptions).toEqual([]);
  });
});

describe("what a plan writes", () => {
  it("only writes rows that belong to the user, and stamps every changed row with the time of the change", () => {
    const ctx = makeCtx();
    const plans = [
      planCreate(valueOf(oneOff), ctx),
      planOf(planEdit({ base: series, occurrenceStart: MON_18, scope: "thisAndLater", value: valueOf(series, onMon18), repeatChanged: false, exceptions: [skip("x1", MON_25)] }, ctx)),
      planOf(planEdit({ base: series, occurrenceStart: MON_18, scope: "all", value: valueOf(series, ONE_HOUR_LATER), repeatChanged: false, exceptions: [skip("x2", MON_25)] }, ctx)),
      planDelete({ base: series, occurrenceStart: MON_18, scope: "thisAndLater", exceptions: [skip("x3", MON_25)] }, ctx),
    ];
    for (const plan of plans) {
      for (const row of [...plan.next.events, ...plan.next.exceptions]) {
        expect(row.user_id).toBe("u1");
        expect(row.updated_at).toBe(NOW);
      }
    }
  });

  it("detects a repeat change, and ignores the order of the weekdays", () => {
    const twiceAWeek = { ...series, repeat: { kind: "weekly" as const, interval: 1, weekdays: [2, 0] } };
    expect(repeatDiffers(series, valueOf(series))).toBe(false);
    expect(repeatDiffers(twiceAWeek, valueOf(twiceAWeek, { repeat: { kind: "weekly", interval: 1, weekdays: [0, 2] } }))).toBe(false);
    expect(repeatDiffers(series, valueOf(series, { repeat: { kind: "weekly", interval: 1, weekdays: [0, 2] } }))).toBe(true);
    expect(repeatDiffers(series, valueOf(series, { repeat: null }))).toBe(true);
    expect(repeatDiffers(oneOff, valueOf(oneOff))).toBe(false);
  });

  it("moves only the event's own skips, even when other events' skips are passed in", () => {
    const theirs = skip("x-other", MON_25, { event_id: "someone-else" });
    const plan = planOf(
      planEdit({ base: series, occurrenceStart: MON_18, scope: "all", value: valueOf(series, ONE_HOUR_LATER), repeatChanged: false, exceptions: [theirs] }, makeCtx()),
    );
    expect([...plan.next.exceptions, ...plan.undo.exceptions].some((r) => r.id === "x-other" || r.event_id === "someone-else")).toBe(false);
  });

  it("leaves another event's skips alone when one event is deleted from this point on", () => {
    const theirs = skip("x-other", MON_25, { event_id: "someone-else" });
    const plan = planDelete({ base: series, occurrenceStart: MON_18, scope: "thisAndLater", exceptions: [theirs] }, makeCtx());
    expect(plan.next.exceptions).toEqual([]);
  });
});

describe("combining changes for the screen", () => {
  it("replaces a row with the same id in place, and adds new rows at the end", () => {
    const rows = [
      { id: "a", v: 1 },
      { id: "b", v: 2 },
    ];
    expect(replaceById(rows, [{ id: "a", v: 3 }, { id: "c", v: 4 }])).toEqual([
      { id: "a", v: 3 },
      { id: "b", v: 2 },
      { id: "c", v: 4 },
    ]);
  });

  it("keeps the later of two changes to the same row", () => {
    const first = { events: [series], exceptions: [] };
    const second = { events: [{ ...series, title: "Renamed" }], exceptions: [skip("x1", MON_18)] };
    const merged = mergeChanges(first, second);
    expect(merged.events).toEqual([expect.objectContaining({ id: "s1", title: "Renamed" })]);
    expect(merged.exceptions.map((r) => r.id)).toEqual(["x1"]);
  });
});
