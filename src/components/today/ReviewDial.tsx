import { DIAL_CENTRE, DIAL_SIZE, REVIEW_DONE_RING, REVIEW_PLAN_RING, reviewRings, type DialBlock } from "@/lib/dial";

/** A planned block with its colour, as the review dial draws it. */
export type ReviewDialBlock = DialBlock & { color: string };

/**
 * The day review dial. The outer ring is the plan: every timed block for the day. The inner ring is
 * what really happened: only the blocks that were done. Sleep is not part of the plan.
 */
export function ReviewDial({
  plan,
  doneIds,
  centreValue,
  centreLabel,
}: {
  plan: ReadonlyArray<ReviewDialBlock>;
  doneIds: ReadonlySet<string>;
  centreValue: string;
  centreLabel: string;
}) {
  const rings = reviewRings(plan, doneIds);
  const colourOf = new Map(plan.map((block) => [block.id, block.color]));
  const description =
    plan.length === 0 ? "Nothing was planned with a time." : `${doneIds.size} of ${plan.length} planned blocks were done.`;

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[342px]">
      <svg viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`} className="h-full w-full" role="img" aria-label={description}>
        <circle cx={DIAL_CENTRE} cy={DIAL_CENTRE} r={REVIEW_PLAN_RING.radius} fill="none" strokeWidth={REVIEW_PLAN_RING.width} style={{ stroke: "var(--top-ring)" }} />
        <circle cx={DIAL_CENTRE} cy={DIAL_CENTRE} r={REVIEW_DONE_RING.radius} fill="none" strokeWidth={REVIEW_DONE_RING.width} style={{ stroke: "var(--top-ring)" }} />
        {rings.outer.map((arc) => (
          <path
            key={`plan-${arc.id}`}
            d={arc.path}
            fill="none"
            strokeWidth={arc.width}
            strokeLinecap="round"
            style={{ stroke: colourOf.get(arc.id) ?? "var(--arc-money)", opacity: 0.45 }}
          />
        ))}
        {rings.inner.map((arc) => (
          <path
            key={`done-${arc.id}`}
            d={arc.path}
            fill="none"
            strokeWidth={arc.width}
            strokeLinecap="round"
            style={{ stroke: colourOf.get(arc.id) ?? "var(--arc-money)" }}
          />
        ))}
      </svg>
      <div className="absolute inset-[96px] flex flex-col items-center justify-center text-center">
        <span className="font-display tabular text-[34px] font-extrabold leading-none">{centreValue}</span>
        <span className="mt-1 text-[14px] text-top-sub">{centreLabel}</span>
      </div>
    </div>
  );
}
