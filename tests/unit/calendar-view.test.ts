import { describe, expect, it } from "vitest";
import {
  CALENDAR_VIEWS,
  columnAt,
  daysOfView,
  dragMinutes,
  layoutLanes,
  moveCursor,
  moveDate,
  shiftAnchor,
  viewRange,
  viewTitle,
  weekStartOf,
} from "@/lib/calendarView";

// January 2027 starts on a Friday. 1 January 2027 is a Friday, so the Monday before is 28 December 2026.

describe("week starts on Monday", () => {
  it("finds the Monday that starts the week of a date", () => {
    expect(weekStartOf("2027-01-01")).toBe("2026-12-28");
    expect(weekStartOf("2026-12-28")).toBe("2026-12-28");
    expect(weekStartOf("2027-01-03")).toBe("2026-12-28");
    expect(weekStartOf("2027-01-04")).toBe("2027-01-04");
  });

  it("covers Monday to Sunday in the week view", () => {
    expect(viewRange("week", "2027-01-01")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(viewRange("week", "2027-01-03")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(daysOfView("week", "2027-01-01")[0]).toBe("2026-12-28");
    expect(daysOfView("week", "2027-01-01")).toHaveLength(7);
  });
});

describe("date ranges for each view", () => {
  it("reads one day for the day view", () => {
    expect(viewRange("day", "2027-01-14")).toEqual({ from: "2027-01-14", to: "2027-01-14" });
    expect(daysOfView("day", "2027-01-14")).toEqual(["2027-01-14"]);
  });

  it("covers whole weeks for January 2027, with the neighbouring days at both edges", () => {
    // The grid starts on Monday 28 December 2026. It ends on Sunday 31 January 2027, which is a Sunday.
    expect(viewRange("month", "2027-01-14")).toEqual({ from: "2026-12-28", to: "2027-01-31" });
    expect(daysOfView("month", "2027-01-14")).toHaveLength(35);
  });

  it("starts the grid on the 1st when the month starts on a Monday, and ends on its last Sunday", () => {
    // February 2027 starts on a Monday and ends on a Sunday: exactly four weeks.
    expect(viewRange("month", "2027-02-10")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(daysOfView("month", "2027-02-10")).toHaveLength(28);
  });

  it("handles a leap February whose grid runs into March", () => {
    // 1 February 2028 is a Tuesday. The grid starts on Monday 31 January and ends on Sunday 5 March.
    expect(viewRange("month", "2028-02-15")).toEqual({ from: "2028-01-31", to: "2028-03-05" });
  });

  it("lists the views in the order the screen shows them", () => {
    expect(CALENDAR_VIEWS).toEqual(["month", "week", "day"]);
  });
});

describe("moving the anchor", () => {
  it("moves by a day, a week, or a month", () => {
    expect(shiftAnchor("day", "2027-01-31", 1)).toBe("2027-02-01");
    expect(shiftAnchor("week", "2027-01-01", 1)).toBe("2027-01-08");
    expect(shiftAnchor("week", "2027-01-01", -1)).toBe("2026-12-25");
  });

  it("keeps the day number when moving by a month, or uses the last day of a short month", () => {
    expect(shiftAnchor("month", "2027-01-15", -1)).toBe("2026-12-15");
    expect(shiftAnchor("month", "2027-12-15", 1)).toBe("2028-01-15");
    expect(shiftAnchor("month", "2027-01-31", 1)).toBe("2027-02-28");
    expect(shiftAnchor("month", "2027-03-31", -1)).toBe("2027-02-28");
    expect(shiftAnchor("month", "2027-01-31", 13)).toBe("2028-02-29");
  });
});

describe("titles", () => {
  it("names the month, the week and the day", () => {
    expect(viewTitle("month", "2027-01-14")).toBe("January 2027");
    expect(viewTitle("week", "2027-01-14")).toBe("11 to 17 January 2027");
    expect(viewTitle("week", "2027-01-01")).toBe("28 Dec 2026 to 3 Jan 2027");
    expect(viewTitle("day", "2027-01-01")).toBe("Friday 1 January 2027");
  });
});

describe("keyboard cursor", () => {
  it("moves by a slot up and down, and by a day left and right", () => {
    expect(moveCursor({ date: "2027-01-14", minutes: 540 }, "ArrowDown")).toEqual({ date: "2027-01-14", minutes: 555 });
    expect(moveCursor({ date: "2027-01-14", minutes: 540 }, "ArrowUp")).toEqual({ date: "2027-01-14", minutes: 525 });
    expect(moveCursor({ date: "2027-01-14", minutes: 540 }, "ArrowRight")).toEqual({ date: "2027-01-15", minutes: 540 });
    expect(moveCursor({ date: "2027-01-14", minutes: 540 }, "ArrowLeft")).toEqual({ date: "2027-01-13", minutes: 540 });
  });

  it("wraps from the top of a day to the bottom of the day before, and back", () => {
    expect(moveCursor({ date: "2027-01-14", minutes: 0 }, "ArrowUp")).toEqual({ date: "2027-01-13", minutes: 1425 });
    expect(moveCursor({ date: "2027-01-13", minutes: 1425 }, "ArrowDown")).toEqual({ date: "2027-01-14", minutes: 0 });
  });

  it("moves a month-grid date by a day left and right, and by a week up and down", () => {
    expect(moveDate("2027-01-14", "ArrowRight")).toBe("2027-01-15");
    expect(moveDate("2027-01-14", "ArrowDown")).toBe("2027-01-21");
    expect(moveDate("2027-01-14", "ArrowUp")).toBe("2027-01-07");
  });
});

describe("drag maths", () => {
  it("turns pixels into whole 15-minute steps", () => {
    // The grid draws 60 pixels an hour, so 15 pixels is 15 minutes.
    expect(dragMinutes(15)).toBe(15);
    expect(dragMinutes(7)).toBe(0);
    expect(dragMinutes(-30)).toBe(-30);
    expect(dragMinutes(1000)).toBe(1005);
  });

  it("finds the column under a pointer and keeps it inside the grid", () => {
    expect(columnAt(150, 100, 700, 7)).toBe(0);
    expect(columnAt(399, 100, 700, 7)).toBe(2);
    expect(columnAt(900, 100, 700, 7)).toBe(6);
    expect(columnAt(0, 100, 700, 7)).toBe(0);
    expect(columnAt(50, 100, 0, 7)).toBe(0);
  });
});

describe("side-by-side layout", () => {
  it("places overlapping blocks in separate lanes, and blocks that only touch in the same lane", () => {
    const laid = layoutLanes([
      { start: 540, end: 600 },
      { start: 570, end: 630 },
      { start: 600, end: 660 },
    ]);
    expect(laid.map((b) => [b.lane, b.lanes])).toEqual([
      [0, 2],
      [1, 2],
      [0, 2],
    ]);
  });

  it("gives a block its own full width when nothing overlaps it", () => {
    const laid = layoutLanes([
      { start: 0, end: 60 },
      { start: 120, end: 180 },
    ]);
    expect(laid.map((b) => [b.lane, b.lanes])).toEqual([
      [0, 1],
      [0, 1],
    ]);
  });

  it("leaves out zero-length blocks and keeps the input order", () => {
    const laid = layoutLanes([
      { start: 10, end: 10 },
      { start: 0, end: 30 },
    ]);
    expect(laid).toHaveLength(1);
    expect(laid[0]?.start).toBe(0);
  });
});
