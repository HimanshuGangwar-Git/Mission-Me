"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { InvestmentSheet } from "@/components/money/InvestmentSheet";
import { MoneyScreen, type MoneyContext } from "@/components/money/MoneyScreen";
import { TransferSheet } from "@/components/money/TransferSheet";
import { Button, EmptyBlock, useUndo } from "@/components/ui";
import { updateInvestment } from "@/lib/db/money";
import { INVESTMENT_KIND_LABEL } from "@/lib/finance/labels";
import { formatDate } from "@/lib/time";
import type { InvestmentRow } from "@/lib/types";

type InvestmentItem = MoneyContext["view"]["investments"][number];

export default function InvestmentsPage() {
  return <MoneyScreen title="Investments">{(ctx) => <InvestmentsView ctx={ctx} />}</MoneyScreen>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display tabular text-2xl font-semibold">{value}</p>
    </div>
  );
}

/** The gain or loss against the money put in, in words. */
function resultWords(gainPaise: number, fmt: (paise: number) => string): string {
  if (gainPaise > 0) return `Gain of ${fmt(gainPaise)}`;
  if (gainPaise < 0) return `Loss of ${fmt(-gainPaise)}`;
  return "No gain or loss";
}

function InvestmentsView({ ctx }: { ctx: MoneyContext }) {
  const app = useApp();
  const undo = useUndo();
  const { data, view, fmt, today } = ctx;
  const [editing, setEditing] = useState<InvestmentRow | "new" | null>(null);
  const [moving, setMoving] = useState<InvestmentRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const live = view.investments.filter((item) => !item.investment.archived);
  const archived = view.investments.filter((item) => item.investment.archived);

  async function setArchived(row: InvestmentRow, archivedNow: boolean) {
    setNotice(null);
    try {
      await updateInvestment(app.db, row.id, { archived: archivedNow });
      app.bumpData();
      undo.notify(archivedNow ? "Investment archived" : "Investment restored", async () => {
        await updateInvestment(app.db, row.id, { archived: !archivedNow });
        app.bumpData();
      });
    } catch (e) {
      setNotice(e instanceof Error && e.message ? e.message : "Could not change this investment. Try again.");
    }
  }

  function renderCard(item: InvestmentItem) {
    const row = item.investment;
    return (
      <li key={row.id} className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-display break-words text-lg font-semibold">{row.name}</p>
          <p className="text-sm text-muted">{INVESTMENT_KIND_LABEL[row.kind]}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[15px]">
          <dt className="text-muted">Put in</dt>
          <dd className="tabular text-right">{fmt(item.investedPaise)}</dd>
          <dt className="text-muted">Current value</dt>
          <dd className="tabular text-right font-semibold">{fmt(row.current_value_paise)}</dd>
          <dt className="text-muted">Value as of</dt>
          <dd className="text-right">{formatDate(row.value_date)}</dd>
          <dt className="text-muted">Result</dt>
          <dd className="text-right font-medium">{resultWords(item.gainPaise, fmt)}</dd>
        </dl>
        {row.archived ? null : (
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setMoving(row)}>
              Add money
            </Button>
            <Button onClick={() => setEditing(row)}>Edit</Button>
            <Button variant="ghost" onClick={() => setArchived(row, true)}>
              Archive
            </Button>
          </div>
        )}
      </li>
    );
  }

  const sheets = (
    <>
      {editing !== null ? (
        <InvestmentSheet onClose={() => setEditing(null)} today={today} investment={editing === "new" ? null : editing} />
      ) : null}
      {moving ? (
        <TransferSheet onClose={() => setMoving(null)} data={data} view={view} today={today} to={{ kind: "investment", id: moving.id }} />
      ) : null}
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted">
        Money you put in is recorded as a transfer from an account. The current value is the number you type in, so update it when it changes.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Stat label="Current value of investments" value={fmt(view.netWorth.assets.investments)} />
        {live.length > 0 ? <Button variant="primary" onClick={() => setEditing("new")}>Add an investment</Button> : null}
      </div>

      {notice ? (
        <p role="alert" className="text-sm text-danger">
          {notice}
        </p>
      ) : null}

      {live.length === 0 ? (
        <EmptyBlock
          title="No investments yet"
          text="Add an investment to see what you put in and what it is worth now."
          action={<Button variant="primary" onClick={() => setEditing("new")}>Add an investment</Button>}
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">{live.map(renderCard)}</ul>
      )}

      {archived.length > 0 ? (
        <section aria-labelledby="archived-h" className="flex flex-col gap-3">
          <h2 id="archived-h" className="font-display text-xl font-semibold">
            Archived investments
          </h2>
          <p className="text-sm text-muted">Archived investments are treated as sold, so they are left out of net worth.</p>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {archived.map((item) => (
              <li key={item.investment.id} className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
                <p className="break-words font-semibold">{item.investment.name}</p>
                <p className="text-sm text-muted">{INVESTMENT_KIND_LABEL[item.investment.kind]}</p>
                <Button variant="secondary" className="self-start" onClick={() => setArchived(item.investment, false)}>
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
