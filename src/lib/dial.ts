/**
 * Geometry and rules for the 24-hour dial on the Today screen.
 *
 * Hours are angles. Hour h (0 to 24) sits (h - 12) * 15 degrees clockwise from
 * the top: noon at the top, 6 pm on the right, midnight at the bottom and 6 am
 * on the left. A block is a range of hours and may cross midnight. Everything
 * here is pure: no React, no DOM and no reading of the clock.
 */

/** Width and height of the dial SVG, in SVG units. */
export const DIAL_SIZE = 342;
/** Centre of the dial, in SVG units. */
export const DIAL_CENTRE = 171;
/** Track 0: the main ring. */
export const MAIN_RING = { radius: 128, width: 34 } as const;
/** Track 1: the thin inner ring for blocks that overlap another block. */
export const INNER_RING = { radius: 88, width: 12 } as const;
/** Width of the selected block's arc. */
export const SELECTED_WIDTH = 46;
/** Hours trimmed from each end of an arc, so neighbouring arcs keep a gap. */
export const ARC_GAP_HOURS = 0.06;
/** Review screen: the plan, as the outer ring. */
export const REVIEW_PLAN_RING = { radius: 114, width: 22 } as const;
/** Review screen: what really happened, as the inner ring. */
export const REVIEW_DONE_RING = { radius: 88, width: 22 } as const;

const HOURS_PER_DAY = 24;
const MINUTES_PER_DAY = HOURS_PER_DAY * 60;
/** An arc drawn over more than this many hours needs the SVG large-arc flag. */
const LARGE_ARC_HOURS = 12;
/** Track index for overlapping blocks. Anything beyond it is clamped here. */
const INNER_TRACK = 1;
/**
 * Added before the current minute is floored, so that 10.15 h (stored as
 * 10.1499999...) reads as 10:09 and not 10:08.
 */
const FLOOR_EPSILON_MINUTES = 1e-6;

/** A block of the day, with hours from 0 to 24. An end at or before the start crosses midnight. */
export type DialBlock = { id: string; startHour: number; endHour: number };

/** A block with the name shown in the centre of the dial. */
export type NamedDialBlock = DialBlock & { name: string };

/** One block placed on a ring by `layoutTracks`. */
export type TrackArc = {
  id: string;
  track: number;
  radius: number;
  width: number;
  path: string;
  /** True when the block needed track 2 or beyond and was drawn on track 1 anyway. */
  overflow: boolean;
};

/** One arc on a review ring. */
export type ReviewArc = { id: string; path: string; radius: number; width: number };

/** The two review rings: the plan (outer) and what really happened (inner). */
export type ReviewRings = { outer: ReviewArc[]; inner: ReviewArc[] };

/** Text shown in the centre of the dial. */
export type DayCentre = {
  /** "h:mm" on a 12-hour clock, without am or pm. */
  timeLabel: string;
  suffix: "am" | "pm";
  name: string;
  sub: string;
  /** True when the day has no blocks at all. */
  empty: boolean;
};

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number, got ${value}`);
  }
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Wraps an hour value into the range [0, 24). */
function wrapHours(hour: number): number {
  return ((hour % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
}

/**
 * Length of a block in hours. An end at or before the start crosses midnight,
 * so 23 to 6.5 is 7.5 hours. Equal start and end is a full 24-hour block.
 */
function spanHours(startHour: number, endHour: number): number {
  const span = wrapHours(endHour - startHour);
  return span === 0 ? HOURS_PER_DAY : span;
}

/** True when the block covers the given hour. The end is not included. */
function isActive(block: DialBlock, hour: number): boolean {
  return wrapHours(hour - block.startHour) < spanHours(block.startHour, block.endHour);
}

/**
 * True when two blocks share some time on the 24-hour circle. Blocks that
 * only touch (one ends exactly when the other starts) do not overlap.
 */
function overlaps(a: DialBlock, b: DialBlock): boolean {
  return (
    wrapHours(b.startHour - a.startHour) < spanHours(a.startHour, a.endHour) ||
    wrapHours(a.startHour - b.startHour) < spanHours(b.startHour, b.endHour)
  );
}

/** Returns the clock label and am/pm for a minute of the day (0 to 1439). */
function clockLabel(minuteOfDay: number): { timeLabel: string; suffix: "am" | "pm" } {
  const hour24 = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return {
    timeLabel: `${hour12}:${String(minute).padStart(2, "0")}`,
    suffix: hour24 < 12 ? "am" : "pm",
  };
}

/** The current time as a minute of the day, rounded down, for the big readout. */
function minuteOfNow(hour: number): number {
  return Math.floor(wrapHours(hour) * 60 + FLOOR_EPSILON_MINUTES) % MINUTES_PER_DAY;
}

/** A block boundary as text such as "10:00 am", rounded to the nearest minute. */
function blockTime(hour: number): string {
  const { timeLabel, suffix } = clockLabel(Math.round(wrapHours(hour) * 60) % MINUTES_PER_DAY);
  return `${timeLabel} ${suffix}`;
}

/** The block whose start comes soonest after the given hour, wrapping past midnight. */
function nextBlock(blocks: ReadonlyArray<NamedDialBlock>, hour: number): NamedDialBlock | null {
  let best: NamedDialBlock | null = null;
  let bestWait = Infinity;
  for (const block of blocks) {
    const wait = wrapHours(block.startHour - hour);
    if (wait < bestWait) {
      best = block;
      bestWait = wait;
    }
  }
  return best;
}

/** The first track (0, then 1) that has no block overlapping `block`, or a new track. */
function firstFreeTrack(tracks: ReadonlyArray<ReadonlyArray<DialBlock>>, block: DialBlock): number {
  const index = tracks.findIndex((members) => !members.some((other) => overlaps(other, block)));
  return index === -1 ? tracks.length : index;
}

/**
 * Converts an hour on a ring of the given radius into SVG coordinates.
 * Coordinates are rounded to 2 decimals. Throws a RangeError for non-finite input.
 * @param hour Hour of the day. 0 is midnight at the bottom, 12 is noon at the top.
 * @param radius Distance from the dial centre, in SVG units.
 * @returns The point on the ring.
 */
export function polar(hour: number, radius: number): { x: number; y: number } {
  assertFinite("hour", hour);
  assertFinite("radius", radius);
  const angle = ((hour - 12) * 15 * Math.PI) / 180;
  return {
    x: round2(DIAL_CENTRE + radius * Math.sin(angle)),
    y: round2(DIAL_CENTRE - radius * Math.cos(angle)),
  };
}

/**
 * SVG path for one arc of the dial. The arc runs clockwise from the start
 * hour to the end hour, trimmed by ARC_GAP_HOURS at each end. An end at or
 * before the start crosses midnight. The large-arc flag is set when the drawn
 * arc is longer than 12 hours, so a 12.1-hour block gets flag 0. A block
 * shorter than the two gaps (under 0.12 h, about 7 minutes) has no drawable
 * arc and returns "".
 * @param startHour Hour the block starts, 0 to 24.
 * @param endHour Hour the block ends, 0 to 24.
 * @param radius Ring radius, in SVG units.
 * @returns An SVG path such as "M 173.01 43.03 A 128 128 0 0 1 298.98 169.01", or "".
 */
export function arcPath(startHour: number, endHour: number, radius: number): string {
  assertFinite("startHour", startHour);
  assertFinite("endHour", endHour);
  assertFinite("radius", radius);
  const drawnHours = spanHours(startHour, endHour) - 2 * ARC_GAP_HOURS;
  if (drawnHours <= 0) return "";
  const from = polar(wrapHours(startHour + ARC_GAP_HOURS), radius);
  const to = polar(wrapHours(endHour - ARC_GAP_HOURS), radius);
  const largeArc = drawnHours > LARGE_ARC_HOURS ? 1 : 0;
  return `M ${from.x} ${from.y} A ${radius} ${radius} 0 ${largeArc} 1 ${to.x} ${to.y}`;
}

/**
 * Places blocks on the main ring and the inner ring. Blocks are placed in the
 * order given. Each takes the first track (0, then 1) where it does not
 * overlap a block already there. A block that would need track 2 or beyond is
 * drawn on track 1 with `overflow: true`, so it may overlap. Returns one entry
 * per block, in input order.
 * @param blocks The day's blocks.
 * @returns One arc per block with its track, ring geometry, path and overflow flag.
 */
export function layoutTracks(blocks: ReadonlyArray<DialBlock>): TrackArc[] {
  const tracks: DialBlock[][] = [];
  return blocks.map((block) => {
    const free = firstFreeTrack(tracks, block);
    const overflow = free > INNER_TRACK;
    const track = overflow ? INNER_TRACK : free;
    (tracks[track] ??= []).push(block);
    const ring = track === 0 ? MAIN_RING : INNER_RING;
    return {
      id: block.id,
      track,
      radius: ring.radius,
      width: ring.width,
      path: arcPath(block.startHour, block.endHour, ring.radius),
      overflow,
    };
  });
}

/**
 * Rotation in degrees for the dial hand, used as `rotate(angle 171 171)`.
 * Noon is 0, 6 am is -90, midnight is -180. Throws a RangeError for non-finite input.
 * @param hour Hour of the day, from 0 to 24 (23:59 is 23 + 59/60).
 * @returns The angle in degrees.
 */
export function handAngle(hour: number): number {
  assertFinite("hour", hour);
  return (hour - 12) * 15;
}

/**
 * Text for the centre of the dial at the given time. Rules, in order:
 * 1. A selected block shows its name and "start to end".
 * 2. Otherwise, the first block active now shows its name and "until <end>".
 * 3. Otherwise "Free time" and "until <next start>". The next start may be
 *    after midnight.
 * 4. With no blocks, "Free time", an empty sub and `empty: true`.
 * @param now The current time as fractional hours, 10:09 is about 10.15.
 * @param blocks The day's blocks, with names.
 * @param selectedId The selected block's id, or null.
 * @returns The text and the `empty` flag for the dial centre.
 */
export function dayCentre(
  now: { hour: number },
  blocks: ReadonlyArray<NamedDialBlock>,
  selectedId: string | null,
): DayCentre {
  assertFinite("now.hour", now.hour);
  const clock = clockLabel(minuteOfNow(now.hour));
  if (blocks.length === 0) {
    return { ...clock, name: "Free time", sub: "", empty: true };
  }
  const selected = blocks.find((block) => block.id === selectedId);
  if (selected) {
    return {
      ...clock,
      name: selected.name,
      sub: `${blockTime(selected.startHour)} to ${blockTime(selected.endHour)}`,
      empty: false,
    };
  }
  const active = blocks.find((block) => isActive(block, now.hour));
  if (active) {
    return { ...clock, name: active.name, sub: `until ${blockTime(active.endHour)}`, empty: false };
  }
  const next = nextBlock(blocks, now.hour);
  return {
    ...clock,
    name: "Free time",
    sub: next ? `until ${blockTime(next.startHour)}` : "",
    empty: false,
  };
}

/**
 * True when the day has no blocks.
 * @param blocks The day's blocks.
 * @returns Whether the list is empty.
 */
export function isDayEmpty(blocks: ReadonlyArray<DialBlock>): boolean {
  return blocks.length === 0;
}

/**
 * Builds the review dial. The outer ring shows every planned block. The inner
 * ring shows only the planned blocks whose id is in `doneIds`, in plan order.
 * @param planBlocks The planned blocks.
 * @param doneIds Ids of the blocks that were done.
 * @returns The outer (plan) and inner (done) arcs.
 */
export function reviewRings(
  planBlocks: ReadonlyArray<DialBlock>,
  doneIds: ReadonlySet<string>,
): ReviewRings {
  const toArc = (block: DialBlock, ring: { radius: number; width: number }): ReviewArc => ({
    id: block.id,
    path: arcPath(block.startHour, block.endHour, ring.radius),
    radius: ring.radius,
    width: ring.width,
  });
  return {
    outer: planBlocks.map((block) => toArc(block, REVIEW_PLAN_RING)),
    inner: planBlocks.filter((block) => doneIds.has(block.id)).map((block) => toArc(block, REVIEW_DONE_RING)),
  };
}
