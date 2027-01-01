"use client";

import { useState, type ReactNode } from "react";
import {
  DIAL_CENTRE,
  DIAL_SIZE,
  MAIN_RING,
  SELECTED_WIDTH,
  dayCentre,
  handAngle,
  layoutTracks,
  polar,
  type NamedDialBlock,
} from "@/lib/dial";
import type { DialEntry } from "@/lib/dayBlocks";

/**
 * The 24-hour day dial (redesign section 1). Noon is at the top and midnight at the bottom.
 * Tapping a block's button thickens its arc and shows its name and times in the centre.
 * Tapping it again returns the centre to the current time. The hand moves with `nowHour`.
 */
export function DayDial({ entries, nowHour, emptyAction }: { entries: DialEntry[]; nowHour: number; emptyAction?: ReactNode }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const blocks: NamedDialBlock[] = entries.map(({ id, name, startHour, endHour }) => ({ id, name, startHour, endHour }));
  const centre = dayCentre({ hour: nowHour }, blocks, selectedId);
  const colourOf = new Map(entries.map((entry) => [entry.id, entry.color]));
  const arcs = layoutTracks(blocks);
  const pills = entries.filter((entry) => entry.inPills);
  const hand = handAngle(nowHour);
  const centreLabel = centre.sub ? `${centre.name}, ${centre.sub}` : centre.name;

  return (
    <div className="flex flex-col">
      <div className="relative mx-auto aspect-square w-full max-w-[342px]">
        <svg
          viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}
          className="absolute inset-0 h-full w-full"
          role="img"
          aria-label={`Day dial. ${pills.length} planned ${pills.length === 1 ? "block" : "blocks"}. Now: ${centreLabel}`}
        >
          {/* Base ring */}
          <circle cx={DIAL_CENTRE} cy={DIAL_CENTRE} r={MAIN_RING.radius} fill="none" strokeWidth={MAIN_RING.width} style={{ stroke: "var(--top-ring)" }} />

          {/* Blocks. The selected block is drawn wider. */}
          {arcs.map((arc) => {
            const isSelected = arc.id === selectedId;
            // Main ring: 34px grows to SELECTED_WIDTH (46px). Inner track: grows by the same 12px.
            const width = isSelected ? (arc.track === 0 ? SELECTED_WIDTH : arc.width + 12) : arc.width;
            return (
              <path
                key={`${arc.id}-${arc.track}`}
                d={arc.path}
                fill="none"
                strokeWidth={width}
                style={{ stroke: colourOf.get(arc.id) ?? "var(--arc-money)", transition: "stroke-width 200ms ease-out" }}
              />
            );
          })}

          {/* Hour ticks: every hour short, every six hours long */}
          {Array.from({ length: 24 }, (_, hour) => {
            const major = hour % 6 === 0;
            const from = polar(hour, 104);
            const to = polar(hour, major ? 93 : 99);
            return (
              <line
                key={`tick-${hour}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                strokeWidth={major ? 3 : 1.5}
                strokeLinecap="round"
                style={{ stroke: "var(--top-fg)" }}
              />
            );
          })}

          <text x={DIAL_CENTRE} y={95} textAnchor="middle" fontSize={13} fontWeight={600} style={{ fill: "var(--top-sub)" }}>
            noon
          </text>
          <text x={DIAL_CENTRE} y={257} textAnchor="middle" fontSize={13} fontWeight={600} style={{ fill: "var(--top-sub)" }}>
            midnight
          </text>

          {/* The hand: no transition, so it never sweeps the long way round at midnight */}
          <g transform={`rotate(${hand} ${DIAL_CENTRE} ${DIAL_CENTRE})`}>
            <line x1={DIAL_CENTRE} y1={14} x2={DIAL_CENTRE} y2={68} strokeWidth={5} strokeLinecap="round" style={{ stroke: "var(--top-fg)" }} />
            <circle cx={DIAL_CENTRE} cy={14} r={9} style={{ fill: "var(--top-fg)" }} />
          </g>
        </svg>

        {/* Centre text */}
        <div className="absolute inset-[76px] flex flex-col items-center justify-center text-center">
          <p className="font-display tabular text-[52px] font-extrabold leading-none">{centre.timeLabel}</p>
          <p className="mt-2 max-w-full truncate text-[17px] font-bold">{centre.name}</p>
          {centre.sub ? <p className="max-w-full truncate text-[15px] text-top-sub">{centre.sub}</p> : null}
        </div>
      </div>

      {/* Block buttons under the dial */}
      {pills.length > 0 ? (
        <div className="-mx-5 mt-5 overflow-x-auto px-5 pb-1 lg:mx-0 lg:px-0" role="group" aria-label="Blocks today">
          <div className="flex w-max gap-2">
            {pills.map((entry) => {
              const isSelected = entry.id === selectedId;
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedId(isSelected ? null : entry.id)}
                  className={`tap flex h-11 items-center gap-2 rounded-full pl-3 pr-4 text-[15px] font-semibold ${
                    isSelected ? "bg-top-active text-top-active-fg" : "bg-top-quiet text-top-quiet-fg"
                  }`}
                >
                  <span aria-hidden className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: entry.color }} />
                  {entry.name}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="mt-5 flex flex-col items-center gap-3 text-center">
          <p className="text-[15px] text-top-sub">Nothing planned yet. Sleep is shown on the ring.</p>
          {emptyAction}
        </div>
      )}
    </div>
  );
}
