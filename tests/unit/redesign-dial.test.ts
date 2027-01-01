import { describe, expect, it } from "vitest";
import {
  arcPath,
  dayCentre,
  handAngle,
  isDayEmpty,
  layoutTracks,
  polar,
  reviewRings,
  type DialBlock,
  type NamedDialBlock,
} from "@/lib/dial";

/** Splits an arc path into its parts. Fails the test if the path is not exactly one arc. */
function parseArc(path: string) {
  const m = /^M (\S+) (\S+) A (\S+) (\S+) 0 ([01]) ([01]) (\S+) (\S+)$/.exec(path);
  if (!m) throw new Error(`Not a single arc path: "${path}"`);
  return {
    start: { x: Number(m[1]), y: Number(m[2]) },
    radius: Number(m[3]),
    largeArc: Number(m[5]),
    sweep: Number(m[6]),
    end: { x: Number(m[7]), y: Number(m[8]) },
  };
}

const day: NamedDialBlock[] = [
  { id: "sleep", name: "Sleep", startHour: 23, endHour: 6.5 },
  { id: "gym", name: "Gym", startHour: 7, endHour: 8 },
  { id: "work", name: "Deep work", startHour: 10, endHour: 13 },
  { id: "calls", name: "Calls", startHour: 14.5, endHour: 16.5 },
  { id: "dinner", name: "Family dinner", startHour: 20.5, endHour: 21.5 },
];

describe("polar", () => {
  it("puts noon at the top, 6 pm on the right, midnight at the bottom and 6 am on the left", () => {
    expect(polar(12, 128)).toEqual({ x: 171, y: 43 });
    expect(polar(18, 128)).toEqual({ x: 299, y: 171 });
    expect(polar(0, 128)).toEqual({ x: 171, y: 299 });
    expect(polar(6, 128)).toEqual({ x: 43, y: 171 });
  });

  it("rounds to 2 decimals", () => {
    // 9 am is 45 degrees anti-clockwise from the top: 171 - 128 * sin(45 deg) = 80.49 (to 2 dp).
    expect(polar(9, 128)).toEqual({ x: 80.49, y: 80.49 });
  });

  it("wraps hours outside 0 to 24, since a full turn is 24 hours", () => {
    expect(polar(30, 128)).toEqual(polar(6, 128));
  });

  it("throws on non-finite input", () => {
    expect(() => polar(Number.NaN, 128)).toThrow(RangeError);
    expect(() => polar(10, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe("arcPath", () => {
  it("draws a plain block from 0.06 h inside each end, clockwise", () => {
    const arc = parseArc(arcPath(9, 12, 128));
    expect(arc.start).toEqual(polar(9.06, 128));
    expect(arc.end).toEqual(polar(11.94, 128));
    expect(arc.radius).toBe(128);
    expect(arc.largeArc).toBe(0);
    expect(arc.sweep).toBe(1);
  });

  it("draws a midnight-crossing block (23 to 6.5, 7.5 h) as one path with large-arc 0", () => {
    const path = arcPath(23, 6.5, 128);
    const arc = parseArc(path);
    expect(path.match(/M/g)).toHaveLength(1);
    expect(arc.start).toEqual(polar(23.06, 128));
    expect(arc.end).toEqual(polar(6.44, 128));
    expect(arc.largeArc).toBe(0);
  });

  it("sets the large-arc flag for a 13 h block", () => {
    expect(parseArc(arcPath(8, 21, 128)).largeArc).toBe(1);
  });

  it("keeps large-arc 0 for a 12.1 h block, because the drawn arc is 11.98 h (12.1 minus the two gaps)", () => {
    expect(parseArc(arcPath(8, 20.1, 128)).largeArc).toBe(0);
  });

  it("treats equal start and end as a full 24-hour block", () => {
    const arc = parseArc(arcPath(9, 9, 128));
    expect(arc.largeArc).toBe(1);
    expect(arc.start).toEqual(polar(9.06, 128));
    expect(arc.end).toEqual(polar(8.94, 128));
  });

  it("uses the radius it is given", () => {
    expect(parseArc(arcPath(9, 12, 88)).radius).toBe(88);
  });

  it("returns an empty path for a block too short to draw (under 0.12 h)", () => {
    expect(arcPath(10, 10.1, 128)).toBe("");
  });

  it("throws on non-finite input", () => {
    expect(() => arcPath(Number.NaN, 12, 128)).toThrow(RangeError);
  });
});

describe("layoutTracks", () => {
  it("keeps non-overlapping blocks on track 0 and does not treat touching blocks as overlapping", () => {
    const blocks: DialBlock[] = [
      { id: "gym", startHour: 7, endHour: 8 },
      { id: "work", startHour: 8, endHour: 13 },
    ];
    const arcs = layoutTracks(blocks);
    expect(arcs.map((a) => [a.id, a.track, a.overflow])).toEqual([
      ["gym", 0, false],
      ["work", 0, false],
    ]);
    expect(arcs[0]).toEqual({
      id: "gym",
      track: 0,
      radius: 128,
      width: 34,
      path: arcPath(7, 8, 128),
      overflow: false,
    });
  });

  it("puts an overlapping block on the thin inner track (radius 88, width 12)", () => {
    const arcs = layoutTracks([
      { id: "work", startHour: 9, endHour: 13 },
      { id: "call", startHour: 10, endHour: 11 },
    ]);
    expect(arcs[0]).toMatchObject({ id: "work", track: 0, radius: 128, width: 34, overflow: false });
    expect(arcs[1]).toEqual({
      id: "call",
      track: 1,
      radius: 88,
      width: 12,
      path: arcPath(10, 11, 88),
      overflow: false,
    });
  });

  it("detects overlap across midnight", () => {
    const arcs = layoutTracks([
      { id: "sleep", startHour: 23, endHour: 6.5 },
      { id: "late", startHour: 2, endHour: 3 },
    ]);
    expect(arcs.map((a) => a.track)).toEqual([0, 1]);
  });

  it("reuses track 0 once the clash with track 1 is over", () => {
    const arcs = layoutTracks([
      { id: "work", startHour: 9, endHour: 12 },
      { id: "call", startHour: 10, endHour: 11 },
      { id: "lunch", startHour: 12, endHour: 13 },
    ]);
    expect(arcs.map((a) => [a.id, a.track])).toEqual([
      ["work", 0],
      ["call", 1],
      ["lunch", 0],
    ]);
  });

  it("clamps a block that needs track 2 to track 1 and flags it as overflow", () => {
    const arcs = layoutTracks([
      { id: "a", startHour: 9, endHour: 12 },
      { id: "b", startHour: 10, endHour: 11 },
      { id: "c", startHour: 10.5, endHour: 10.75 },
    ]);
    expect(arcs[2]).toEqual({
      id: "c",
      track: 1,
      radius: 88,
      width: 12,
      path: arcPath(10.5, 10.75, 88),
      overflow: true,
    });
  });

  it("returns one entry per block, in input order", () => {
    const arcs = layoutTracks([
      { id: "z", startHour: 20, endHour: 21 },
      { id: "a", startHour: 1, endHour: 2 },
    ]);
    expect(arcs.map((a) => a.id)).toEqual(["z", "a"]);
  });

  it("returns an empty list for a day with no blocks", () => {
    expect(layoutTracks([])).toEqual([]);
  });
});

describe("handAngle", () => {
  it("is -180 at midnight, -90 at 6 am and 0 at noon", () => {
    expect(handAngle(0)).toBe(-180);
    expect(handAngle(6)).toBe(-90);
    expect(handAngle(12)).toBe(0);
  });

  it("is about 179.75 at 23:59 (23 + 59/60 hours)", () => {
    expect(handAngle(23 + 59 / 60)).toBeCloseTo(179.75, 5);
  });

  it("is 179.7 at exactly 23.98 hours (the spec's 179.75 is for 23:59)", () => {
    expect(handAngle(23.98)).toBeCloseTo(179.7, 5);
  });

  it("throws on non-finite input", () => {
    expect(() => handAngle(Number.NaN)).toThrow(RangeError);
  });
});

describe("dayCentre", () => {
  it("shows the active block and 'until' its end", () => {
    expect(dayCentre({ hour: 10.15 }, day, null)).toEqual({
      timeLabel: "10:09",
      suffix: "am",
      name: "Deep work",
      sub: "until 1:00 pm",
      empty: false,
    });
  });

  it("shows the selected block with its start and end, ahead of the active block", () => {
    expect(dayCentre({ hour: 10.15 }, day, "calls")).toMatchObject({
      name: "Calls",
      sub: "2:30 pm to 4:30 pm",
    });
  });

  it("falls back to 'Free time' until the next start when no block is active", () => {
    expect(dayCentre({ hour: 13.5 }, day, null)).toEqual({
      timeLabel: "1:30",
      suffix: "pm",
      name: "Free time",
      sub: "until 2:30 pm",
      empty: false,
    });
  });

  it("treats a block's end as not active and its start as active", () => {
    expect(dayCentre({ hour: 13 }, day, null)).toMatchObject({ name: "Free time", sub: "until 2:30 pm" });
    expect(dayCentre({ hour: 10 }, day, null)).toMatchObject({ name: "Deep work", sub: "until 1:00 pm" });
  });

  it("finds the next block across midnight", () => {
    expect(dayCentre({ hour: 22 }, day, null)).toMatchObject({ name: "Free time", sub: "until 11:00 pm" });
    expect(dayCentre({ hour: 6.75 }, day, null)).toMatchObject({ name: "Free time", sub: "until 7:00 am" });
  });

  it("wraps to the first block of tomorrow when no block is left today", () => {
    const onlyWork: NamedDialBlock[] = [{ id: "work", name: "Deep work", startHour: 10, endHour: 13 }];
    expect(dayCentre({ hour: 14 }, onlyWork, null)).toMatchObject({ name: "Free time", sub: "until 10:00 am" });
  });

  it("ignores a selected id that is not in the list", () => {
    expect(dayCentre({ hour: 10.15 }, day, "gone")).toMatchObject({ name: "Deep work" });
  });

  it("formats the clock label at the edges of the day", () => {
    expect(dayCentre({ hour: 0 }, [], null)).toMatchObject({ timeLabel: "12:00", suffix: "am" });
    expect(dayCentre({ hour: 5 / 60 }, [], null)).toMatchObject({ timeLabel: "12:05", suffix: "am" });
    expect(dayCentre({ hour: 12 }, [], null)).toMatchObject({ timeLabel: "12:00", suffix: "pm" });
    expect(dayCentre({ hour: 23 + 59 / 60 }, [], null)).toMatchObject({ timeLabel: "11:59", suffix: "pm" });
  });

  it("is empty for a day with no blocks", () => {
    expect(dayCentre({ hour: 5 / 60 }, [], null)).toEqual({
      timeLabel: "12:05",
      suffix: "am",
      name: "Free time",
      sub: "",
      empty: true,
    });
  });

  it("rounds block boundaries to the nearest minute", () => {
    const block: NamedDialBlock[] = [
      { id: "x", name: "Review", startHour: 9 + 20 / 60, endHour: 9 + 50 / 60 },
    ];
    expect(dayCentre({ hour: 8 }, block, "x")).toMatchObject({ sub: "9:20 am to 9:50 am" });
  });
});

describe("isDayEmpty", () => {
  it("is true only when there are no blocks", () => {
    expect(isDayEmpty([])).toBe(true);
    expect(isDayEmpty([{ id: "a", startHour: 1, endHour: 2 }])).toBe(false);
  });
});

describe("reviewRings", () => {
  const plan: DialBlock[] = [
    { id: "work", startHour: 10, endHour: 13 },
    { id: "gym", startHour: 7, endHour: 8 },
    { id: "calls", startHour: 14.5, endHour: 16.5 },
  ];

  it("draws every planned block on the outer ring (radius 114, width 22)", () => {
    const rings = reviewRings(plan, new Set(["gym"]));
    expect(rings.outer.map((a) => a.id)).toEqual(["work", "gym", "calls"]);
    expect(rings.outer[1]).toEqual({ id: "gym", path: arcPath(7, 8, 114), radius: 114, width: 22 });
  });

  it("draws only the done blocks on the inner ring (radius 88, width 22), in plan order", () => {
    const rings = reviewRings(plan, new Set(["calls", "gym", "not-in-plan"]));
    expect(rings.inner.map((a) => a.id)).toEqual(["gym", "calls"]);
    expect(rings.inner[0]).toEqual({ id: "gym", path: arcPath(7, 8, 88), radius: 88, width: 22 });
  });

  it("leaves the inner ring empty when nothing was done", () => {
    expect(reviewRings(plan, new Set()).inner).toEqual([]);
  });
});
