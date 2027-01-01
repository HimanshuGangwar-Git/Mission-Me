"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { Button, EmptyBlock, Field, inputClass, useUndo } from "@/components/ui";
import { buildCalendar, DEFAULT_POSTS_PER_WEEK, MAX_POSTS_PER_WEEK, MIN_POSTS_PER_WEEK, type CalendarWeek } from "@/lib/content/calendar";
import { FORMAT_LABELS } from "@/lib/content/board";
import { saveWeeklyTarget } from "@/lib/db/content";
import type { ContentContext } from "./ContentScreen";
import { Panel } from "./Panel";
import { dayLabel, plural, reason } from "./shared";

/** Planned posts by day for the next four weeks, with each week's gap against the weekly target. */
export function CalendarView({ ctx }: { ctx: ContentContext }) {
  const undo = useUndo();
  const saved = ctx.data.settings?.posts_per_week ?? DEFAULT_POSTS_PER_WEEK;
  const [target, setTarget] = useState(String(saved));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const weeks = useMemo(
    () => buildCalendar({ today: ctx.today, postsPerWeek: saved, ideas: ctx.data.items, versions: ctx.data.versions }),
    [ctx.today, saved, ctx.data.items, ctx.data.versions],
  );
  const planned = weeks.reduce((count, week) => count + week.planned, 0);
  const gapWeeks = weeks.filter((week) => week.state === "gap").length;

  async function saveTarget(e: FormEvent) {
    e.preventDefault();
    const text = target.trim();
    const value = /^\d+$/.test(text) ? Number(text) : NaN;
    if (!Number.isInteger(value) || value < MIN_POSTS_PER_WEEK || value > MAX_POSTS_PER_WEEK) {
      setError(`Enter a whole number from ${MIN_POSTS_PER_WEEK} to ${MAX_POSTS_PER_WEEK}.`);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await saveWeeklyTarget(ctx.db, ctx.userId, value);
      ctx.reload();
      undo.feedback(`Target set to ${plural(value, "post", "posts")} a week`);
    } catch (err) {
      undo.feedback(reason(err, "Could not save the target. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Panel title="Weekly target">
        <form onSubmit={saveTarget} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label="Posts a week" error={error} hint={`From ${MIN_POSTS_PER_WEEK} to ${MAX_POSTS_PER_WEEK}.`}>
            {(p) => (
              <input
                {...p}
                inputMode="numeric"
                className={`${inputClass} sm:max-w-[10rem]`}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save target"}
          </Button>
        </form>
        <p className="text-[15px] text-muted">
          A planned post is an idea&apos;s publish date, or a platform version with its own date. A week with fewer planned posts than the target is
          marked as a gap.
        </p>
        <p className="text-[15px]">
          {planned === 0
            ? "Nothing is planned in the next four weeks."
            : `${plural(planned, "post is", "posts are")} planned in the next four weeks. ${
                gapWeeks === 0 ? "Every week is on track." : `${plural(gapWeeks, "week has", "weeks have")} a gap.`
              }`}
        </p>
      </Panel>

      {planned === 0 ? (
        <EmptyBlock
          title="No posts planned yet"
          text="Give an idea a publish date on the board. It shows up here on its day, and the weeks without posts stay marked as gaps."
          action={
            <Link href="/life/content" className="tap inline-flex items-center rounded-xl bg-marigold px-4 font-medium text-on-marigold">
              Open the board
            </Link>
          }
        />
      ) : null}

      {weeks.map((week) => (
        <WeekPanel key={week.start} week={week} />
      ))}
    </div>
  );
}

function WeekStatus({ week }: { week: CalendarWeek }) {
  if (week.state === "on-track") {
    return <span className="rounded-full bg-ok/15 px-3 py-1 text-sm font-medium text-ok">On track · {plural(week.planned, "post", "posts")}</span>;
  }
  return (
    <span className="rounded-full bg-marigold px-3 py-1 text-sm font-semibold text-on-marigold">
      Gap · {plural(week.gap, "post", "posts")} short
    </span>
  );
}

function WeekPanel({ week }: { week: CalendarWeek }) {
  const gap = week.state === "gap";
  return (
    <Panel
      title={`Week of ${dayLabel(week.start)}`}
      action={<WeekStatus week={week} />}
      className={gap ? "ring-2 ring-marigold" : ""}
    >
      <p className="text-sm text-muted">
        {week.planned > week.target
          ? `${week.planned} planned · target ${week.target}`
          : `${week.planned} of ${week.target} planned`}
      </p>
      {/* On a phone each day is a row: its date on the left, its posts on the right. On a computer the days sit in columns. */}
      <ol className="grid gap-2 md:grid-cols-7">
        {week.days.map((day) => (
          <li
            key={day.date}
            className={`grid min-w-0 grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 rounded-xl p-3 md:grid-cols-1 ${
              day.isToday ? "bg-marigold/15 ring-1 ring-marigold" : "bg-surface-2/60"
            }`}
          >
            <p className="text-sm font-medium">
              {dayLabel(day.date)}
              {day.isToday ? <span className="block font-normal text-muted md:inline md:ml-1">Today</span> : null}
            </p>
            {day.posts.length === 0 ? (
              <p className="text-sm text-muted">Nothing planned</p>
            ) : (
              <ul className="flex min-w-0 flex-col gap-2">
                {day.posts.map((post) => (
                  <li key={post.key} className="min-w-0">
                    <Link href={`/life/content/${post.itemId}`} className="block break-words text-[15px] font-medium underline-offset-2 hover:underline">
                      {post.name}
                    </Link>
                    <span className="text-sm text-muted">
                      {FORMAT_LABELS[post.format]}
                      {post.kind === "version" ? " · version" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </Panel>
  );
}
