import { describe, expect, it } from "vitest";
import { blockOnDay, buildCalendarItems, itemsOnDay, repeatOf, type CalendarSources, type ContentDateItem, type ContentDateVersion } from "@/lib/calendarItems";
import type { CalendarEventRow, CalendarExceptionRow, ObligationRow, TaskRow } from "@/lib/types";

// Asia/Kolkata: 09:30 on 14 January 2027 is 04:00 UTC.
const TZ = "Asia/Kolkata";

function eventRow(over: Partial<CalendarEventRow> = {}): CalendarEventRow {
  return {
    id: "e1",
    user_id: "u1",
    title: "Dentist",
    starts_at: "2027-01-14T04:00:00.000Z",
    ends_at: "2027-01-14T05:00:00.000Z",
    all_day: false,
    place: "",
    notes: "",
    life_area: null,
    repeat: null,
    repeat_until: null,
    reminder_minutes: null,
    ics_uid: null,
    series_id: null,
    deleted_at: null,
    created_at: "2027-01-01T00:00:00.000Z",
    updated_at: "2027-01-01T00:00:00.000Z",
    ...over,
  };
}

function taskRow(over: Partial<TaskRow> = {}): TaskRow {
  return {
    id: "t1",
    title: "Deep work",
    notes: "",
    life_area: "Work",
    priority: 2,
    planned_date: "2027-01-14",
    planned_time: "10:00:00",
    estimated_minutes: 90,
    mission_date: null,
    move_count: 0,
    repeat_kind: "none",
    repeat_days: [],
    repeat_interval: null,
    repeat_day: null,
    status: "open",
    completed_at: null,
    deleted_at: null,
    created_at: "2027-01-01T00:00:00.000Z",
    updated_at: "2027-01-01T00:00:00.000Z",
    ...over,
  };
}

function billRow(over: Partial<ObligationRow> = {}): ObligationRow {
  return {
    id: "b1",
    name: "Rent",
    kind: "bill",
    amount_paise: 150000,
    frequency: "monthly",
    due_day: 5,
    start_month: "2027-01-01",
    installments: null,
    category: "Bills",
    note: "",
    archived: false,
    created_at: "2027-01-01T00:00:00.000Z",
    updated_at: "2027-01-01T00:00:00.000Z",
    ...over,
  };
}

function sources(over: Partial<CalendarSources> = {}): CalendarSources {
  return {
    tz: TZ,
    from: "2027-01-11",
    to: "2027-01-17",
    events: [],
    exceptions: [],
    tasks: [],
    bills: [],
    contentItems: [],
    contentVersions: [],
    showHolidays: false,
    ...over,
  };
}

describe("events", () => {
  it("shows a timed event once, with its own record and its own times", () => {
    const items = buildCalendarItems(sources({ events: [eventRow()] }));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      source: "event",
      recordId: "e1",
      title: "Dentist",
      startsAt: "2027-01-14T04:00:00.000Z",
      endsAt: "2027-01-14T05:00:00.000Z",
      allDay: false,
      firstDay: "2027-01-14",
      lastDay: "2027-01-14",
      readOnly: false,
      href: null,
      occurrenceStart: "2027-01-14T04:00:00.000Z",
    });
  });

  it("leaves out events that were deleted", () => {
    expect(buildCalendarItems(sources({ events: [eventRow({ deleted_at: "2027-01-10T00:00:00.000Z" })] }))).toHaveLength(0);
  });

  it("expands a weekly series, and leaves out an occurrence that was skipped", () => {
    // Mondays at 09:00 in Kolkata, from Monday 11 January 2027.
    const series = eventRow({
      id: "s1",
      title: "Team call",
      starts_at: "2027-01-11T03:30:00.000Z",
      ends_at: "2027-01-11T04:30:00.000Z",
      repeat: { kind: "weekly", interval: 1, weekdays: [0] },
      series_id: "s1",
    });
    const window = { from: "2027-01-11", to: "2027-01-24" };
    expect(buildCalendarItems(sources({ ...window, events: [series] })).map((i) => i.firstDay)).toEqual(["2027-01-11", "2027-01-18"]);

    const skip: CalendarExceptionRow = {
      id: "x1",
      user_id: "u1",
      event_id: "s1",
      occurrence_start: "2027-01-18T03:30:00+00:00",
      kind: "skip",
      override: null,
      deleted_at: null,
      created_at: "2027-01-01T00:00:00.000Z",
      updated_at: "2027-01-01T00:00:00.000Z",
    };
    const afterSkip = buildCalendarItems(sources({ ...window, events: [series], exceptions: [skip] }));
    expect(afterSkip.map((i) => i.firstDay)).toEqual(["2027-01-11"]);
  });

  it("shows an occurrence again when its skip was removed", () => {
    const series = eventRow({
      id: "s1",
      starts_at: "2027-01-11T03:30:00.000Z",
      ends_at: "2027-01-11T04:30:00.000Z",
      repeat: { kind: "weekly", interval: 1, weekdays: [0] },
    });
    const removedSkip: CalendarExceptionRow = {
      id: "x1",
      user_id: "u1",
      event_id: "s1",
      occurrence_start: "2027-01-18T03:30:00.000Z",
      kind: "skip",
      override: null,
      deleted_at: "2027-01-12T00:00:00.000Z",
      created_at: "2027-01-01T00:00:00.000Z",
      updated_at: "2027-01-12T00:00:00.000Z",
    };
    const items = buildCalendarItems(sources({ from: "2027-01-11", to: "2027-01-24", events: [series], exceptions: [removedSkip] }));
    expect(items.map((i) => i.firstDay)).toEqual(["2027-01-11", "2027-01-18"]);
  });

  it("reads a repeat rule from its stored form, and refuses an unknown kind", () => {
    expect(repeatOf(null)).toBeNull();
    expect(repeatOf({ kind: "weekly", interval: 2, weekdays: [1, 3] })).toEqual({ kind: "weekly", interval: 2, weekdays: [1, 3] });
    expect(repeatOf({ kind: "hourly" as never, interval: 1 })).toBeNull();
  });
});

describe("each source keeps its own record", () => {
  it("reads a task with a planned time from the task, and links to Plan", () => {
    const items = buildCalendarItems(sources({ tasks: [taskRow()] }));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      source: "task",
      recordId: "t1",
      title: "Deep work",
      startsAt: "2027-01-14T04:30:00.000Z",
      endsAt: "2027-01-14T06:00:00.000Z",
      readOnly: true,
      href: "/plan",
      detail: "Task · 90 min",
      lifeArea: "Work",
    });
  });

  it("leaves out tasks without a time, deleted tasks, and tasks outside the window", () => {
    const items = buildCalendarItems(
      sources({
        tasks: [
          taskRow({ id: "a", planned_time: null }),
          taskRow({ id: "b", deleted_at: "2027-01-10T00:00:00.000Z" }),
          taskRow({ id: "c", planned_date: "2027-02-01" }),
        ],
      }),
    );
    expect(items).toHaveLength(0);
  });

  it("puts a bill on its due date in each month it is due, and never when archived", () => {
    const window = { from: "2027-01-01", to: "2027-02-28" };
    const due = buildCalendarItems(sources({ ...window, bills: [billRow()] }));
    expect(due.map((i) => i.firstDay)).toEqual(["2027-01-05", "2027-02-05"]);
    expect(due[0]).toMatchObject({ source: "bill", recordId: "b1", allDay: true, readOnly: true, href: "/life/money/bills", detail: "Bill · ₹1,500" });
    expect(buildCalendarItems(sources({ ...window, bills: [billRow({ archived: true })] }))).toHaveLength(0);
  });

  it("uses the last day of a short month for a bill due on the 31st", () => {
    const items = buildCalendarItems(sources({ from: "2027-02-01", to: "2027-02-28", bills: [billRow({ due_day: 31 })] }));
    expect(items.map((i) => i.firstDay)).toEqual(["2027-02-28"]);
  });

  it("reads content dates from the item and from its planned versions, each with its own record", () => {
    const items: ContentDateItem[] = [
      { id: "c1", name: "Reel idea", format: "reel", publish_date: "2027-01-13", deleted_at: null },
      { id: "c2", name: "Gone", format: "post", publish_date: "2027-01-12", deleted_at: "2027-01-01T00:00:00.000Z" },
    ];
    const versions: ContentDateVersion[] = [
      { id: "v1", item_id: "c1", format: "post", publish_date: "2027-01-15", status: "planned", deleted_at: null },
      { id: "v2", item_id: "c1", format: "post", publish_date: "2027-01-16", status: "planned", deleted_at: "2027-01-01T00:00:00.000Z" },
      { id: "v3", item_id: "c2", format: "post", publish_date: "2027-01-14", status: "planned", deleted_at: null },
    ];
    const content = buildCalendarItems(sources({ contentItems: items, contentVersions: versions })).filter((i) => i.source === "content");
    expect(content.map((i) => [i.recordId, i.firstDay, i.title])).toEqual([
      ["c1", "2027-01-13", "Reel idea"],
      ["v1", "2027-01-15", "Reel idea"],
    ]);
    expect(content[0]).toMatchObject({ href: "/life/content/c1", detail: "Publish · Reel", readOnly: true });
    expect(content[1]).toMatchObject({ href: "/life/content/c1", detail: "Planned · Post", readOnly: true });
  });

  it("shows public holidays in the window only when the layer is on, each with its date as its record", () => {
    const window = { from: "2027-01-20", to: "2027-01-31" };
    const on = buildCalendarItems(sources({ ...window, showHolidays: true }));
    expect(on).toEqual([
      expect.objectContaining({ source: "holiday", recordId: "2027-01-26", title: "Republic Day", allDay: true, readOnly: true, href: null }),
    ]);
    expect(buildCalendarItems(sources({ ...window, showHolidays: false }))).toHaveLength(0);
  });
});

describe("order and placement", () => {
  it("lists all-day items first, then timed items by their start", () => {
    const items = buildCalendarItems(
      sources({
        from: "2027-01-14",
        to: "2027-01-14",
        bills: [billRow({ due_day: 14 })],
        events: [
          eventRow({ id: "late", title: "Late", starts_at: "2027-01-14T10:00:00.000Z", ends_at: "2027-01-14T11:00:00.000Z" }),
          eventRow({ id: "early", title: "Early", starts_at: "2027-01-14T03:00:00.000Z", ends_at: "2027-01-14T03:30:00.000Z" }),
        ],
        // 07:00 in Kolkata is 01:30 UTC, so the task comes before the two events.
        tasks: [taskRow({ planned_date: "2027-01-14", planned_time: "07:00:00" })],
      }),
    );
    expect(items.map((i) => i.title)).toEqual(["Rent", "Deep work", "Early", "Late"]);
    expect(items.map((i) => i.allDay)).toEqual([true, false, false, false]);
  });

  it("places a block that runs past midnight on each of its days", () => {
    // 14 January 23:00 to 15 January 01:00, in Kolkata.
    const late = eventRow({ starts_at: "2027-01-14T17:30:00.000Z", ends_at: "2027-01-14T19:30:00.000Z" });
    const [item] = buildCalendarItems(sources({ from: "2027-01-14", to: "2027-01-15", events: [late] }));
    expect(item?.firstDay).toBe("2027-01-14");
    expect(item?.lastDay).toBe("2027-01-15");
    expect(blockOnDay(item!, "2027-01-14", TZ)).toEqual({ start: 1380, end: 1440 });
    expect(blockOnDay(item!, "2027-01-15", TZ)).toEqual({ start: 0, end: 60 });
    expect(blockOnDay(item!, "2027-01-16", TZ)).toBeNull();
    expect(itemsOnDay([item!], "2027-01-15")).toHaveLength(1);
  });

  it("does not spill onto the next day when an item ends exactly at midnight", () => {
    // 23:00 to 24:00 in Kolkata.
    const ending = eventRow({ starts_at: "2027-01-14T17:30:00.000Z", ends_at: "2027-01-14T18:30:00.000Z" });
    const [item] = buildCalendarItems(sources({ from: "2027-01-14", to: "2027-01-15", events: [ending] }));
    expect(item?.lastDay).toBe("2027-01-14");
    expect(blockOnDay(item!, "2027-01-14", TZ)).toEqual({ start: 1380, end: 1440 });
  });
});
