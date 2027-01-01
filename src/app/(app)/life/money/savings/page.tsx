"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { GoalSheet } from "@/components/money/GoalSheet";
import { MoneyScreen, type MoneyContext } from "@/components/money/MoneyScreen";
import { TransferSheet } from "@/components/money/TransferSheet";
import { Button, EmptyBlock, useUndo } from "@/components/ui";
import { updateGoal } from "@/lib/db/money";
import { formatDate } from "@/lib/time";
import type { SavingsGoalRow } from "@/lib/types";

type GoalItem = MoneyContext["view"]["goals"][number];

export default function SavingsPage() {
  return <MoneyScreen title="Savings goals">{(ctx) => <SavingsView ctx={ctx} />}</MoneyScreen>;
}

/** What to put aside each month, in words. */
function monthlyWords(item: GoalItem, fmt: (paise: number) => string): string {
  if (item.reached) return "Reached";
  if (item.monthlyNeededPaise !== null) return `${fmt(item.monthlyNeededPaise)} a month`;
  if (item.goal.target_date === null) return "No target date";
  return "Target date has passed";
}

function SavingsView({ ctx }: { ctx: MoneyContext }) {
  const app = useApp();
  const undo = useUndo();
  const { data, view, fmt, today } = ctx;
  const [editing, setEditing] = useState<SavingsGoalRow | "new" | null>(null);
  const [moving, setMoving] = useState<SavingsGoalRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const live = view.goals.filter((item) => !item.goal.archived);
  const archived = view.goals.filter((item) => item.goal.archived);

  async function setArchived(goal: SavingsGoalRow, archivedNow: boolean) {
    setNotice(null);
    try {
      await updateGoal(app.db, goal.id, { archived: archivedNow });
      app.bumpData();
      undo.notify(archivedNow ? "Goal archived" : "Goal restored", async () => {
        await updateGoal(app.db, goal.id, { archived: !archivedNow });
        app.bumpData();
      });
    } catch (e) {
      setNotice(e instanceof Error && e.message ? e.message : "Could not change this goal. Try again.");
    }
  }

  const sheets = (
    <>
      {editing !== null ? (
        <GoalSheet onClose={() => setEditing(null)} today={today} goal={editing === "new" ? null : editing} />
      ) : null}
      {moving ? (
        <TransferSheet onClose={() => setMoving(null)} data={data} view={view} today={today} to={{ kind: "goal", id: moving.id }} />
      ) : null}
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-muted">Goals are archived, not deleted, so the money in them stays counted.</p>
        {live.length > 0 ? <Button variant="primary" onClick={() => setEditing("new")}>New goal</Button> : null}
      </div>
      {notice ? (
        <p role="alert" className="text-sm text-danger">
          {notice}
        </p>
      ) : null}

      {live.length === 0 ? (
        <EmptyBlock
          title="No savings goals yet"
          text="Start a goal to see how far you are and how much to put aside each month."
          action={<Button variant="primary" onClick={() => setEditing("new")}>Start a savings goal</Button>}
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {live.map((item) => (
            <li key={item.goal.id} className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-display break-words text-lg font-semibold">{item.goal.name}</p>
                <p className="text-sm font-semibold">{item.reached ? "Reached" : `${item.percent}% of target`}</p>
              </div>
              <div
                role="progressbar"
                aria-label={`Progress towards ${item.goal.name}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={item.percent}
                className="h-3 w-full overflow-hidden rounded-full bg-surface-2"
              >
                <div className="h-full rounded-full bg-money" style={{ width: `${Math.min(100, item.percent)}%` }} />
              </div>
              <p className="tabular text-[15px]">
                Saved {fmt(item.savedPaise)} of {fmt(item.goal.target_paise)}
              </p>
              <p className="text-sm text-muted">{item.reached ? "Target reached" : `${fmt(item.leftPaise)} left to save`}</p>
              <p className="break-words text-sm text-muted">
                Monthly needed: {monthlyWords(item, fmt)}
                {item.goal.target_date ? ` · Target date ${formatDate(item.goal.target_date)}` : ""}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => setMoving(item.goal)}>
                  Add money
                </Button>
                <Button onClick={() => setEditing(item.goal)}>Edit</Button>
                <Button variant="ghost" onClick={() => setArchived(item.goal, true)}>
                  Archive
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {archived.length > 0 ? (
        <section aria-labelledby="archived-h" className="flex flex-col gap-3">
          <h2 id="archived-h" className="font-display text-xl font-semibold">
            Archived goals
          </h2>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {archived.map((item) => (
              <li key={item.goal.id} className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
                <p className="break-words font-semibold">{item.goal.name}</p>
                <p className="text-sm text-muted">
                  {item.savedPaise > 0 ? `Still holds ${fmt(item.savedPaise)}. It still counts in net worth.` : "Nothing saved in it."}
                </p>
                <Button variant="secondary" className="self-start" onClick={() => setArchived(item.goal, false)}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {sheets}
    </div>
  );
}
