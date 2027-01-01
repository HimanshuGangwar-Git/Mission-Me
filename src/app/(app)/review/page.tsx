"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { EmptyBlock, ErrorBlock, Loading } from "@/components/ui";
import { loadDebriefs } from "@/lib/db/data";
import { addDays, formatDate } from "@/lib/time";
import { todayFor } from "@/lib/today";
import type { DebriefRow } from "@/lib/types";

export default function ReviewPage() {
  const app = useApp();
  const today = todayFor(app.profile);
  const [debriefs, setDebriefs] = useState<DebriefRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadDebriefs(app.db, app.userId, addDays(today, -365))
      .then((d) => !cancelled && setDebriefs(d))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : "Could not load Review."));
    return () => {
      cancelled = true;
    };
  }, [app.db, app.userId, today, app.dataVersion]);

  const stats = useMemo(() => {
    const scored = (debriefs ?? []).filter((d) => d.score !== null);
    const within = (days: number) => {
      const from = addDays(today, -(days - 1));
      const list = scored.filter((d) => d.debrief_date >= from && d.debrief_date <= today);
      return { n: list.length, avg: list.length ? Math.round(list.reduce((s, d) => s + (d.score ?? 0), 0) / list.length) : null };
    };
    return { week: within(7), month: within(30), total: scored.length };
  }, [debriefs, today]);

  if (error) return <ErrorBlock title="Review could not load" fix={`${error} Check your connection and try again.`} onRetry={() => app.bumpData()} />;
  if (!debriefs) return <Loading label="Loading your days…" />;

  const bars = Array.from({ length: 30 }, (_, i) => {
    const date = addDays(today, -(29 - i));
    const d = debriefs.find((x) => x.debrief_date === date);
    return { date, score: d?.score ?? null, saved: Boolean(d) };
  });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-3xl font-semibold">Review</h1>

      <nav aria-label="Review periods" className="grid gap-3 md:grid-cols-2">
        <Link href="/review/month" className="tap flex flex-col gap-1 rounded-2xl bg-surface p-5">
          <span className="font-display text-lg font-semibold">This month</span>
          <span className="text-[15px] text-muted">Score, missions, health, money, work and more for one month.</span>
        </Link>
        <Link href="/review/year" className="tap flex flex-col gap-1 rounded-2xl bg-surface p-5">
          <span className="font-display text-lg font-semibold">This year</span>
          <span className="text-[15px] text-muted">The year in numbers, and each month side by side.</span>
        </Link>
      </nav>

      {debriefs.length === 0 ? (
        <EmptyBlock
          title="No days reviewed yet"
          text="Your first score appears after tonight's debrief."
          action={<Link href="/" className="font-semibold underline">Go to Today</Link>}
        />
      ) : (
        <>
          <section aria-labelledby="trend-h" className="rounded-2xl bg-surface p-5">
            <h2 id="trend-h" className="font-display text-xl font-semibold">Score trend</h2>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Stat label="Last 7 days" n={stats.week.n} avg={stats.week.avg} />
              <Stat label="Last 30 days" n={stats.month.n} avg={stats.month.avg} />
            </div>
            {stats.week.n < 3 ? <p className="mt-3 text-sm text-muted">Not enough scored days yet for a reliable trend.</p> : null}
            <div className="mt-4 flex h-40 items-end gap-1" role="img" aria-label="Scores for the last 30 days. Days without a saved debrief are blank.">
              {bars.map((b) => (
                <div key={b.date} className="flex h-full flex-1 flex-col justify-end" title={`${formatDate(b.date)}: ${b.score ?? "no score"}`}>
                  <div
                    className={`w-full rounded-t ${b.score === null ? "bg-transparent" : "bg-marigold"}`}
                    style={{ height: b.score === null ? (b.saved ? "4px" : "0") : `${Math.max(4, b.score)}%`, opacity: b.score === null && b.saved ? 0.4 : 1, background: b.score === null && b.saved ? "var(--muted)" : undefined }}
                  />
                </div>
              ))}
            </div>
            <p className="mt-2 text-sm text-muted">Each bar is a day. Grey: saved without a score.</p>
          </section>

          <section aria-labelledby="sky-h" className="flex flex-col gap-3">
            <h2 id="sky-h" className="font-display text-xl font-semibold">Your sky</h2>
            <p className="text-[15px] text-muted">Each debrief saves a small constellation from that day. It stays the same each time you open it.</p>
            <ul className="grid grid-cols-3 gap-3 md:grid-cols-6">
              {debriefs.slice(0, 30).map((d) => (
                <li key={d.id}>
                  <button className="tap flex w-full flex-col items-center gap-1 rounded-2xl bg-[#1F2456] p-2 text-[#EEF0FA]" onClick={() => setOpen(open === d.id ? null : d.id)} aria-expanded={open === d.id}>
                    <svg viewBox="0 0 100 60" className="w-full" aria-hidden>
                      {d.constellation.map((s, i, arr) =>
                        i < arr.length - 1 ? <line key={i} x1={s.x * 100} y1={s.y * 60} x2={arr[i + 1]!.x * 100} y2={arr[i + 1]!.y * 60} stroke="#FFD77A" strokeWidth={0.6} /> : null,
                      )}
                      {d.constellation.map((s, i) => <circle key={`c${i}`} cx={s.x * 100} cy={s.y * 60} r={Math.max(1, s.size / 2)} fill="#FFD77A" />)}
                    </svg>
                    <span className="text-xs tabular">{formatDate(d.debrief_date)}</span>
                    <span className="text-xs tabular">{d.score !== null ? `${d.score}/100` : "not scored"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="history-h" className="flex flex-col gap-3">
            <h2 id="history-h" className="font-display text-xl font-semibold">Daily history</h2>
            <ul className="flex flex-col gap-2">
              {debriefs.map((d) => {
                const expanded = open === d.id;
                return (
                  <li key={d.id} className="rounded-xl bg-surface">
                    <button className="tap flex w-full items-center justify-between gap-3 px-4 py-3 text-left" onClick={() => setOpen(expanded ? null : d.id)} aria-expanded={expanded}>
                      <span>{formatDate(d.debrief_date)}</span>
                      <span className="tabular font-semibold">{d.score !== null ? `${d.score} / 100` : "Not scored"}</span>
                    </button>
                    {expanded ? (
                      <div className="flex flex-col gap-3 border-t border-line px-4 py-3 text-[15px]">
                        {d.feedback && "summary" in d.feedback ? (
                          <>
                            <p>{d.feedback.summary}</p>
                            {d.feedback.wentWell?.length ? <div><p className="font-semibold">What went well</p><ul className="list-disc pl-5">{d.feedback.wentWell.map((w) => <li key={w}>{w}</li>)}</ul></div> : null}
                            {d.feedback.slipped?.length ? <div><p className="font-semibold">What slipped</p><ul className="list-disc pl-5">{d.feedback.slipped.map((w) => <li key={w}>{w}</li>)}</ul></div> : null}
                            {d.feedback.pattern ? <p><span className="font-semibold">Pattern: </span>{d.feedback.pattern}</p> : null}
                            <p><span className="font-semibold">Tomorrow: </span>{d.feedback.tomorrowAction}</p>
                          </>
                        ) : null}
                        <div>
                          <p className="font-semibold">How the score was worked out</p>
                          <ul className="mt-1 flex flex-col gap-1">
                            {d.score_breakdown.map((p) => (
                              <li key={p.key}>{p.label}: {p.included ? `${p.points.toFixed(1)} points` : "left out"} · {p.detail}</li>
                            ))}
                          </ul>
                        </div>
                        {d.note ? <p className="text-muted">Note: {d.note}</p> : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
          <p className="text-sm text-muted">{stats.total} scored day{stats.total === 1 ? "" : "s"} so far. Weekly reviews come in a later update.</p>
        </>
      )}
    </div>
  );
}

function Stat({ label, n, avg }: { label: string; n: number; avg: number | null }) {
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display tabular text-2xl font-semibold">{avg !== null ? avg : "—"}</p>
      <p className="text-sm text-muted">{n} scored day{n === 1 ? "" : "s"}</p>
    </div>
  );
}
