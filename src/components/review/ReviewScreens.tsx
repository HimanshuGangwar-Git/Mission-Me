"use client";

import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import { readParam, useMounted } from "@/components/useClientValue";
import { useApp } from "@/components/AppProvider";
import { Button, EmptyBlock, ErrorBlock, Loading, ProgressBar } from "@/components/ui";
import { useLoad } from "@/components/useLoad";
import { loadReviewInput } from "@/lib/db/review";
import { explainError } from "@/lib/errors";
import { formatCount, formatMinutes } from "@/lib/health/model";
import { MIN_SCORED_DAYS_FOR_BEST_MONTH, buildMonthReview, buildYearReview, type MonthReview, type YearReview } from "@/lib/review/monthly";
import { formatINR } from "@/lib/money";
import { formatDate, formatMonth, monthKeyOf, monthRange, shiftMonthKey, yearOf } from "@/lib/time";
import { todayFor } from "@/lib/today";
import type { ProfileRow } from "@/lib/types";

const targetsOf = (profile: Pick<ProfileRow, "sleep_target_minutes" | "water_target_ml">) => ({
  sleepMinutes: profile.sleep_target_minutes,
  waterMl: profile.water_target_ml,
});

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
      <h2 id={id} className="font-display text-xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display tabular text-2xl font-semibold">{value}</p>
      {note ? <p className="text-sm text-muted">{note}</p> : null}
    </div>
  );
}

function Nothing() {
  return <p className="text-[15px] text-muted">Nothing logged for this period.</p>;
}

function validMonth(value: string | null, current: string): boolean {
  return value !== null && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value <= current;
}

// ---------- Month ----------

export function MonthReviewScreen() {
  const app = useApp();
  const today = todayFor(app.profile);
  const current = monthKeyOf(today);
  const mounted = useMounted();
  const [chosen, setChosen] = useState<string | null>(null);
  // ?m=YYYY-MM opens a past month. Without it, the review opens on this month.
  const fromUrl = mounted ? readParam("m") : null;
  const monthKey = chosen ?? (mounted ? (fromUrl !== null && validMonth(fromUrl, current) ? fromUrl : current) : null);

  const load = useCallback(async () => {
    if (!monthKey) return { review: null as MonthReview | null };
    const { from, to } = monthRange(monthKey);
    const input = await loadReviewInput(app.db, app.userId, from, to, app.profile);
    return { review: buildMonthReview(input, monthKey, today, targetsOf(app.profile)) };
  }, [app.db, app.userId, app.profile, monthKey, today]);
  const { data, error, reload } = useLoad(load, app.dataVersion);

  function go(next: string) {
    setChosen(next);
    window.history.replaceState(null, "", `/review/month?m=${next}`);
  }

  if (error) {
    const explained = explainError(error);
    return <ErrorBlock title={explained.title} fix={explained.fix} onRetry={reload} />;
  }
  if (!monthKey || !data) return <Loading label="Building your month…" />;
  const review = data.review;
  if (!review) return <Loading label="Building your month…" />;

  const nav = (
    <nav aria-label="Change month" className="flex flex-wrap items-center gap-2">
      <Link href="/review" className="tap inline-flex items-center font-medium underline">
        ← Review
      </Link>
      <div className="ml-auto flex items-center gap-2">
        <Button variant="secondary" aria-label="Previous month" className="px-4" onClick={() => go(shiftMonthKey(monthKey, -1))}>
          ‹
        </Button>
        <Button variant="secondary" aria-label="Next month" className="px-4" disabled={monthKey >= current} onClick={() => go(shiftMonthKey(monthKey, 1))}>
          ›
        </Button>
      </div>
    </nav>
  );

  const statusText = review.status === "current" ? `So far: ${review.daysSoFar} day${review.daysSoFar === 1 ? "" : "s"} in.` : "Finished.";
  const nothingLogged = review.score.scoredDays === 0 && review.missions.chosen === 0 && review.money.loggedDays === 0 && review.work.logs === 0 && review.journal.daysWritten === 0 && review.content.posts === 0;

  return (
    <div className="flex flex-col gap-6">
      {nav}
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-semibold">{formatMonth(review.monthKey)}</h1>
        <p className="text-[15px] text-muted">
          {review.from && review.to ? `${formatDate(review.from)} to ${formatDate(review.to)}. ` : ""}
          {statusText}
        </p>
      </header>

      {nothingLogged ? (
        <EmptyBlock
          title={`Nothing logged in ${formatMonth(review.monthKey)} yet`}
          text="Your review fills in as you finish tasks, save debriefs, and log money, work or journal entries."
          action={
            <Link href="/" className="font-semibold underline">
              Go to Today
            </Link>
          }
        />
      ) : null}

      <MonthSections review={review} />

      <p className="text-sm text-muted">
        <Link href={`/review/year?y=${yearOf(review.monthKey + "-01")}`} className="font-semibold underline">
          See the whole year
        </Link>
      </p>
    </div>
  );
}

function MonthSections({ review }: { review: MonthReview }) {
  const { score, missions, habits, money, work, planning, content, journal } = review;
  return (
    <>
      <Section id="score-h" title="Score">
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Average" value={score.average !== null ? String(score.average) : "—"} note={`${score.scoredDays} scored day${score.scoredDays === 1 ? "" : "s"}`} />
          <Stat label="Best day" value={score.best ? String(score.best.score) : "—"} note={score.best ? formatDate(score.best.date) : undefined} />
        </div>
        {score.lowest ? <p className="text-[15px]">Lowest: {score.lowest.score} on {formatDate(score.lowest.date)}.</p> : null}
        {score.scoredDays === 0 ? <Nothing /> : null}
      </Section>

      <Section id="missions-h" title="Missions and habits">
        <p className="text-[15px]">
          Missions: {missions.done} of {missions.chosen} done.
        </p>
        <p className="text-[15px]">
          Habits: {habits.checkIns} check-in{habits.checkIns === 1 ? "" : "s"} on {habits.daysWithCheckIns} day{habits.daysWithCheckIns === 1 ? "" : "s"}.
        </p>
        <p className="text-[15px]">Rest days: {review.restDays}.</p>
      </Section>

      <Section id="health-h" title="Health">
        {review.health.some((l) => l.hasData) ? (
          <>
            <ul className="flex flex-col gap-1 text-[15px]">
              {review.health
                .filter((l) => l.hasData)
                .map((l) => (
                  <li key={l.key}>{l.text}</li>
                ))}
            </ul>
            {review.health.some((l) => !l.hasData) ? (
              <p className="text-sm text-muted">Not enough data yet for {review.health.filter((l) => !l.hasData).map((l) => l.label.toLowerCase()).join(", ")}.</p>
            ) : null}
          </>
        ) : (
          <Nothing />
        )}
      </Section>

      <Section id="money-h" title="Money">
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Spent" value={formatINR(money.spent)} note={`${money.loggedDays} day${money.loggedDays === 1 ? "" : "s"} with an entry`} />
          <Stat label="Income" value={formatINR(money.income)} note={`${money.noSpendDays} no-spend day${money.noSpendDays === 1 ? "" : "s"}`} />
        </div>
        {money.topCategories.length > 0 ? (
          <ul className="flex flex-col gap-1 text-[15px]">
            {money.topCategories.map((c) => (
              <li key={c.category} className="flex justify-between gap-3">
                <span>{c.category}</span>
                <span className="tabular">{formatINR(c.paise)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Nothing />
        )}
      </Section>

      <Section id="work-h" title="Work and planning">
        <p className="text-[15px]">
          Logged work: {formatMinutes(work.minutes)} across {work.logs} session{work.logs === 1 ? "" : "s"}.
        </p>
        <p className="text-[15px]">
          Planned on tasks: {formatMinutes(planning.plannedMinutes)}. Tasks without an estimate: {planning.tasksWithoutEstimate}.
        </p>
        {work.topProjects.length > 0 ? (
          <ul className="flex flex-col gap-1 text-[15px]">
            {work.topProjects.map((p) => (
              <li key={p.project} className="flex justify-between gap-3">
                <span>{p.project}</span>
                <span className="tabular">{formatMinutes(p.minutes)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Section>

      <Section id="finished-h" title="Finished by area">
        {review.finishedByArea.length === 0 ? (
          <Nothing />
        ) : (
          <ul className="flex flex-col gap-1 text-[15px]">
            {review.finishedByArea.map((a) => (
              <li key={a.area} className="flex justify-between gap-3">
                <span>
                  {a.area.charAt(0).toUpperCase() + a.area.slice(1)} · {a.tasks} task{a.tasks === 1 ? "" : "s"}
                </span>
                <span className="tabular">{formatMinutes(a.minutes)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="content-h" title="Content">
        <p className="text-[15px]">
          {content.posts} post{content.posts === 1 ? "" : "s"} with {formatCount(content.views)} views.
        </p>
      </Section>

      <Section id="journal-h" title="Journal">
        <p className="text-[15px]">
          {journal.daysWritten} day{journal.daysWritten === 1 ? "" : "s"} written · {journal.gratitudeItems} thing{journal.gratitudeItems === 1 ? "" : "s"} you were grateful for.
        </p>
      </Section>

      <Section id="learning-h" title="Learning">
        {review.learningFinished.length === 0 ? (
          <Nothing />
        ) : (
          <ul className="flex flex-col gap-1 text-[15px]">
            {review.learningFinished.map((title) => (
              <li key={title}>Finished: {title}</li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="birthdays-h" title="Birthdays">
        {review.birthdays.length === 0 ? (
          <Nothing />
        ) : (
          <ul className="flex flex-col gap-1 text-[15px]">
            {review.birthdays.map((b) => (
              <li key={`${b.name}-${b.day}`}>
                {b.name} · {formatDate(`${review.monthKey}-${String(b.day).padStart(2, "0")}`)}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

// ---------- Year ----------

export function YearReviewScreen() {
  const app = useApp();
  const today = todayFor(app.profile);
  const currentYear = yearOf(today);
  const mounted = useMounted();
  const [chosen, setChosen] = useState<number | null>(null);
  // ?y=YYYY opens a past year. Without it, the review opens on this year.
  const fromUrl = mounted ? Number(readParam("y")) : Number.NaN;
  const year = chosen ?? (mounted ? (Number.isInteger(fromUrl) && fromUrl >= 2000 && fromUrl <= currentYear ? fromUrl : currentYear) : null);

  const load = useCallback(async () => {
    if (year === null) return { review: null as YearReview | null };
    const input = await loadReviewInput(app.db, app.userId, `${year}-01-01`, `${year}-12-31`, app.profile);
    return { review: buildYearReview(input, year, today, targetsOf(app.profile)) };
  }, [app.db, app.userId, app.profile, year, today]);
  const { data, error, reload } = useLoad(load, app.dataVersion);

  function go(next: number) {
    setChosen(next);
    window.history.replaceState(null, "", `/review/year?y=${next}`);
  }

  if (error) {
    const explained = explainError(error);
    return <ErrorBlock title={explained.title} fix={explained.fix} onRetry={reload} />;
  }
  if (year === null || !data?.review) return <Loading label="Building your year…" />;
  const review = data.review;
  const t = review.totals;

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Change year" className="flex flex-wrap items-center gap-2">
        <Link href="/review" className="tap inline-flex items-center font-medium underline">
          ← Review
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="secondary" aria-label="Previous year" className="px-4" onClick={() => go(year - 1)}>
            ‹
          </Button>
          <Button variant="secondary" aria-label="Next year" className="px-4" disabled={year >= currentYear} onClick={() => go(year + 1)}>
            ›
          </Button>
        </div>
      </nav>
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-semibold">{review.year}</h1>
        <p className="text-[15px] text-muted">{review.status === "current" ? "The year so far." : "The whole year."}</p>
      </header>

      <Section id="year-totals-h" title="The year in numbers">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Stat label="Average score" value={t.averageScore !== null ? String(t.averageScore) : "—"} note={`${t.scoredDays} scored days`} />
          <Stat label="Missions done" value={`${t.missionsDone}`} note={`of ${t.missionsChosen} chosen`} />
          <Stat label="Workouts" value={String(t.workouts)} note={t.workoutMinutes ? formatMinutes(t.workoutMinutes) : undefined} />
          <Stat label="Spent" value={formatINR(t.spent)} note={`Income ${formatINR(t.income)}`} />
          <Stat label="Journal days" value={String(t.journalDays)} />
          <Stat label="Learning finished" value={String(t.learningFinished)} />
          <Stat label="Posts" value={String(t.posts)} />
          <Stat label="Rest days" value={String(t.restDays)} />
        </div>
        {t.bestMonth ? (
          <p className="text-[15px]">
            Best month: {t.bestMonth.label}, with an average of {t.bestMonth.average} over {t.bestMonth.scoredDays} scored days.
          </p>
        ) : (
          <p className="text-[15px] text-muted">
            A best month appears once a month has at least {MIN_SCORED_DAYS_FOR_BEST_MONTH} scored days.
          </p>
        )}
      </Section>

      <Section id="year-months-h" title="Month by month">
        <ul className="flex flex-col gap-2">
          {review.months.map((m) => {
            const empty = m.status === "future" || (m.score.scoredDays === 0 && m.money.spent === 0 && m.missions.chosen === 0);
            return (
              <li key={m.monthKey}>
                <Link href={`/review/month?m=${m.monthKey}`} className="tap flex flex-col gap-2 rounded-xl bg-surface-2 p-3">
                  <span className="flex items-center justify-between gap-3">
                    <span className="font-semibold">{m.label}</span>
                    <span className="tabular text-sm text-muted">
                      {m.score.average !== null ? `Average ${m.score.average}` : empty ? "Nothing logged" : "No scores yet"}
                    </span>
                  </span>
                  <ProgressBar percent={m.score.average} label={`Average score for ${m.label}`} />
                  <span className="tabular text-sm text-muted">
                    Spent {formatINR(m.money.spent)} · {m.missions.done} of {m.missions.chosen} missions
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Section>
      <p className="text-sm text-muted">Each month opens its own review. Score bars show the average score out of 100.</p>
    </div>
  );
}
