"use client";

import { useMemo } from "react";
import { starField, skyPhase, type SkyPhase } from "@/lib/sky";
import type { Star } from "@/lib/types";

const PALETTE: Record<SkyPhase, { top: string; bottom: string; ink: string }> = {
  dawn: { top: "#F7C9A5", bottom: "#CFE3F4", ink: "#1B2036" },
  day: { top: "#A9D4F2", bottom: "#EAF4FB", ink: "#1B2036" },
  dusk: { top: "#E9896B", bottom: "#4B3F7A", ink: "#FFF8EE" },
  night: { top: "#0B1030", bottom: "#1F2456", ink: "#EEF0FA" },
};

export type PathItem = { id: string; label: string; minutes: number | null; done: boolean };

/** Point on a quadratic curve from wake (left) to sleep (right). */
function curvePoint(u: number) {
  const p0 = { x: 24, y: 150 };
  const p1 = { x: 180, y: 20 };
  const p2 = { x: 336, y: 150 };
  const x = (1 - u) ** 2 * p0.x + 2 * (1 - u) * u * p1.x + u * u * p2.x;
  const y = (1 - u) ** 2 * p0.y + 2 * (1 - u) * u * p1.y + u * u * p2.y;
  return { x, y };
}

export function Sky({
  minutesNow,
  dateKey,
  completedMissionIds,
  wakeMinutes,
  sleepMinutes,
  items,
  children,
}: {
  minutesNow: number;
  dateKey: string;
  completedMissionIds: string[];
  wakeMinutes: number;
  sleepMinutes: number;
  items: PathItem[];
  children?: React.ReactNode;
}) {
  const phase = skyPhase(minutesNow);
  const palette = PALETTE[phase];

  const stars: Star[] = useMemo(
    () => completedMissionIds.map((id) => starField(`${dateKey}|${id}`, 1)[0]!),
    [completedMissionIds, dateKey],
  );

  const span = Math.max(1, sleepMinutes - wakeMinutes);
  const fraction = (m: number) => Math.min(1, Math.max(0, (m - wakeMinutes) / span));
  const nowU = fraction(minutesNow);
  const nowPoint = curvePoint(nowU);
  const placed = items.map((item) => {
    const m = item.minutes ?? wakeMinutes;
    return { ...item, point: curvePoint(fraction(m)) };
  });

  return (
    <section aria-label="Your sky today" className="relative overflow-hidden rounded-3xl" style={{ background: `linear-gradient(180deg, ${palette.top} 0%, ${palette.bottom} 100%)`, color: palette.ink }}>
      <div className="relative z-10 px-5 pb-2 pt-5">{children}</div>
      <svg viewBox="0 0 360 180" className="block w-full" role="img" aria-label={`Day path. ${items.length} items. ${completedMissionIds.length} missions done.`}>
        {/* Night stars for the phase */}
        {phase === "night" || phase === "dusk"
          ? starField(`${dateKey}|bg`, 26).map((s, i) => (
              <circle key={`bg${i}`} cx={s.x * 360} cy={s.y * 180} r={s.size * 0.5} fill={palette.ink} opacity={0.55} />
            ))
          : null}
        {/* The day path */}
        <path d="M24 150 Q180 20 336 150" fill="none" stroke={palette.ink} strokeOpacity={0.45} strokeWidth={2} strokeDasharray="4 5" />
        {placed.map((item) => (
          <g key={item.id}>
            <circle cx={item.point.x} cy={item.point.y} r={6} fill={item.done ? "#F5A524" : palette.ink} stroke={palette.ink} strokeWidth={1.5} />
          </g>
        ))}
        {/* Now marker */}
        <circle cx={nowPoint.x} cy={nowPoint.y} r={7} fill="none" stroke="#F5A524" strokeWidth={3} />
        {/* Completed missions light a star */}
        {stars.map((s, i) => (
          <circle key={`m${i}`} className="star-rise" cx={s.x * 360} cy={s.y * 180} r={s.size + 2} fill="#FFD77A" style={{ animationDelay: `${i * 80}ms` }} />
        ))}
      </svg>
      <p className="sr-only">Wake-up at the left end of the path, sleep at the right. Items: {items.map((i) => i.label).join(", ") || "none"}.</p>
    </section>
  );
}
