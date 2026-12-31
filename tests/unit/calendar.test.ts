import { describe, expect, it } from "vitest";
import {
  blockPosition,
  blocksOverlap,
  minutesFromDrag,
  monthCells,
  overlappingPairs,
  snapMinutes,
  weekDates,
} from "@/lib/calendar";
import { childLevel, progressOf } from "@/lib/projects";

describe("week view", () => {
  it("lists Monday to Sunday of the week containing the date", () => {
    // 2027-01-14 is a Thursday
    expect(weekDates("2027-01-14")).toEqual([
      "2027-01-11",
      "2027-01-12",
      "2027-01-13",
      "2027-01-14",
      "2027-01-15",
      "2027-01-16",
      "2027-01-17",
    ]);
  });

  it("starts on the Monday even when the date is a Sunday", () => {
    expect(weekDates("2027-01-17")[0]).toBe("2027-01-11");
  });
});

describe("month view", () => {
  it("fills whole weeks from Monday, with days from the neighbouring months", () => {
    // January 2027 starts on a Friday and ends on a Sunday
    const cells = monthCells("2027-01-14");
    expect(cells).toHaveLength(35);
    expect(cells[0]).toEqual({ date: "2026-12-28", inMonth: false });
    expect(cells[4]).toEqual({ date: "2027-01-01", inMonth: true });
    expect(cells[34]).toEqual({ date: "2027-01-31", inMonth: true });
  });

  it("marks only the days of the shown month as in the month", () => {
    const inMonth = monthCells("2027-01-14").filter((c) => c.inMonth);
    expect(inMonth).toHaveLength(31);
  });
});

describe("snapping and dragging", () => {
  it("snaps to the nearest 15 minutes", () => {
    expect(snapMinutes(428)).toBe(435); // 07:08 → 07:15
    expect(snapMinutes(420)).toBe(420); // 07:00 stays
  });

  it("keeps a snapped time inside the day", () => {
    expect(snapMinutes(-20)).toBe(0);
    expect(snapMinutes(1500)).toBe(1440);
  });

  it("turns a drag distance into minutes", () => {
    expect(minutesFromDrag(60, 2)).toBe(30);
  });
});

describe("placing a block in the day column", () => {
  it("positions a block by its start and length within the visible day", () => {
    // Visible day 06:00 to 22:00 (960 minutes). A 09:00 block lasting an hour.
    const pos = blockPosition(540, 60, 360, 1320);
    expect(pos?.topPercent).toBeCloseTo(18.75);
    expect(pos?.heightPercent).toBeCloseTo(6.25);
  });

  it("clips a block that starts before the visible day", () => {
    const pos = blockPosition(300, 120, 360, 1320); // 05:00 to 07:00
    expect(pos?.topPercent).toBeCloseTo(0);
    expect(pos?.heightPercent).toBeCloseTo((60 / 960) * 100);
  });

  it("returns nothing for a block outside the visible day", () => {
    expect(blockPosition(1400, 60, 360, 1320)).toBeNull();
  });
});

describe("clashes", () => {
  it("detects overlapping blocks", () => {
    expect(blocksOverlap(540, 60, 570, 30)).toBe(true);
  });

  it("does not count blocks that only touch", () => {
    expect(blocksOverlap(540, 60, 600, 30)).toBe(false);
  });

  it("lists every clashing pair", () => {
    const pairs = overlappingPairs([
      { id: "a", start: 540, duration: 60 },
      { id: "b", start: 570, duration: 30 },
      { id: "c", start: 900, duration: 30 },
    ]);
    expect(pairs).toEqual([["a", "b"]]);
  });
});

describe("projects and goals", () => {
  it("reports progress from linked tasks", () => {
    expect(progressOf([{ status: "done" }, { status: "open" }, { status: "done" }])).toEqual({
      done: 2,
      total: 3,
      percent: 67,
    });
  });

  it("shows no percentage when nothing is linked yet", () => {
    expect(progressOf([])).toEqual({ done: 0, total: 0, percent: null });
  });

  it("nests goals as yearly, then monthly, then weekly", () => {
    expect(childLevel("yearly")).toBe("monthly");
    expect(childLevel("monthly")).toBe("weekly");
    expect(childLevel("weekly")).toBeNull();
  });
});
