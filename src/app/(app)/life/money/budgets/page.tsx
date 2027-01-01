"use client";

import { useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { budgetWords } from "@/components/money/budgetWords";
import { MoneyScreen, type MoneyContext } from "@/components/money/MoneyScreen";
import { Button, EmptyBlock, Field, inputClass, useUndo } from "@/components/ui";
import { deleteBudget, restoreBudget, saveBudget } from "@/lib/db/money";
import { MONEY_CATEGORIES } from "@/lib/finance/labels";
import { budgetState, spentInCategory, type BudgetState } from "@/lib/finance/planning";
import { parseRupeesToPaise } from "@/lib/money";
import type { BudgetRow } from "@/lib/types";

type Figures = { percent: number; state: BudgetState; leftPaise: number };

function reason(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

function CategoryBudget({
  ctx,
  category,
  budget,
  spentPaise,
  figures,
}: {
  ctx: MoneyContext;
  category: string;
  budget: BudgetRow | null;
  spentPaise: number;
  figures: Figures | null;
}) {
  const app = useApp();
  const undo = useUndo();
  const [draft, setDraft] = useState(budget ? String(budget.amount_paise / 100) : "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    const paise = parseRupeesToPaise(draft);
    if (paise === null || paise <= 0) return setError("Enter the limit in rupees, for example 5000.");
    setSaving(true);
    try {
      await saveBudget(ctx.db, ctx.userId, category, paise);
      app.bumpData();
      undo.feedback(`${category} limit saved`);
    } catch (e) {
      setError(reason(e, "Could not save the limit. Try again."));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!budget) return;
    try {
      await deleteBudget(ctx.db, budget.id);
      app.bumpData();
      undo.notify(`${category} budget removed`, async () => {
        try {
          await restoreBudget(ctx.db, ctx.userId, budget);
          app.bumpData();
        } catch (e) {
          undo.feedback(reason(e, "Could not undo. Try again."));
        }
      });
    } catch (e) {
      undo.feedback(reason(e, "Could not remove the budget. Try again."));
    }
  }

  const barWidth = figures ? Math.min(figures.percent, 100) : 0;
  const barColor = figures?.state === "warn100" ? "bg-danger" : figures?.state === "warn80" ? "bg-marigold" : "bg-money";

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="font-display text-lg font-semibold">{category}</h3>
        <p className="tabular text-sm text-muted">
          {budget ? `${ctx.fmt(spentPaise)} of ${ctx.fmt(budget.amount_paise)}` : `${ctx.fmt(spentPaise)} spent`}
        </p>
      </div>

      {budget && figures ? (
        <>
          <div
            role="progressbar"
            aria-label={`${category} spending this month`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={barWidth}
            aria-valuetext={budgetWords(figures, ctx.fmt)}
            className="h-3 w-full overflow-hidden rounded-full bg-surface-2"
          >
            <div className={`h-full rounded-full ${barColor}`} style={{ width: `${barWidth}%` }} />
          </div>
          <p className={`text-sm ${figures.state === "warn100" ? "font-semibold text-danger" : figures.state === "warn80" ? "font-semibold" : "text-muted"}`}>
            {budgetWords(figures, ctx.fmt)}
          </p>
        </>
      ) : (
        <p className="text-sm text-muted">No limit set for this category.</p>
      )}

      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          // Enter in the limit field saves, the same as the button.
          e.preventDefault();
          void save();
        }}
      >
        <Field label={`Monthly limit for ${category} (₹)`} error={error}>
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              placeholder="For example 5000"
              className={`${inputClass} tabular`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          )}
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Saving…" : budget ? "Update limit" : "Save limit"}
          </Button>
          {budget ? (
            <Button type="button" variant="ghost" aria-label={`Remove the ${category} budget`} onClick={remove}>
              Remove
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}

function BudgetsBody({ ctx }: { ctx: MoneyContext }) {
  const listRef = useRef<HTMLDivElement>(null);
  // Budgets for categories outside the standard list still show, so none is hidden.
  const extra = ctx.data.budgets.map((b) => b.category).filter((c) => !(MONEY_CATEGORIES as readonly string[]).includes(c));
  const categories: string[] = [...MONEY_CATEGORIES, ...extra];

  return (
    <div className="flex flex-col gap-5">
      <p className="text-[15px] text-muted">
        Set a monthly limit for a category. You get a warning at 80% and again at 100%. Bill payments count in their category, so a
        Bills budget includes the rent and other bills you pay.
      </p>

      {ctx.data.budgets.length === 0 ? (
        <EmptyBlock
          title="No budgets yet"
          text="Start with the category you spend the most on."
          action={
            <Button variant="primary" onClick={() => listRef.current?.querySelector<HTMLInputElement>("input")?.focus()}>
              Set a budget
            </Button>
          }
        />
      ) : null}

      <div ref={listRef} className="grid gap-4 md:grid-cols-2">
        {categories.map((category) => {
          const budget = ctx.data.budgets.find((b) => b.category === category) ?? null;
          const row = ctx.view.budgets.find((b) => b.budget.category === category) ?? null;
          const spentPaise = row?.spentPaise ?? spentInCategory(ctx.data.entries, category, ctx.view.monthKey);
          const figures: Figures | null = row
            ? { percent: row.percent, state: row.state, leftPaise: row.leftPaise }
            : budget
              ? budgetState(budget.amount_paise, spentPaise)
              : null;
          return (
            <CategoryBudget
              key={`${category}:${budget?.amount_paise ?? "none"}`}
              ctx={ctx}
              category={category}
              budget={budget}
              spentPaise={spentPaise}
              figures={figures}
            />
          );
        })}
      </div>
    </div>
  );
}

export default function BudgetsPage() {
  return <MoneyScreen title="Budgets">{(ctx) => <BudgetsBody ctx={ctx} />}</MoneyScreen>;
}
