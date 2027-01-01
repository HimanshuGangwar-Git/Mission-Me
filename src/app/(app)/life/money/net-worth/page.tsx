"use client";

import Link from "next/link";
import { MoneyScreen, type MoneyContext } from "@/components/money/MoneyScreen";

export default function NetWorthPage() {
  return <MoneyScreen title="Net worth">{(ctx) => <NetWorthView ctx={ctx} />}</MoneyScreen>;
}

function Breakdown({
  title,
  rows,
  total,
  fmt,
}: {
  title: string;
  rows: Array<[string, number]>;
  total: number;
  fmt: (paise: number) => string;
}) {
  const id = `${title.toLowerCase()}-h`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
      <h2 id={id} className="font-display text-xl font-semibold">
        {title}
      </h2>
      <ul className="flex flex-col gap-2">
        {rows.map(([label, amount]) => (
          <li key={label} className="flex items-baseline justify-between gap-3 text-[15px]">
            <span className="min-w-0 break-words">{label}</span>
            <span className="tabular shrink-0 font-medium">{fmt(amount)}</span>
          </li>
        ))}
      </ul>
      <p className="flex items-baseline justify-between gap-3 border-t border-line pt-3 font-semibold">
        <span>Total {title.toLowerCase()}</span>
        <span className="tabular">{fmt(total)}</span>
      </p>
    </section>
  );
}

function NetWorthView({ ctx }: { ctx: MoneyContext }) {
  const { view, fmt } = ctx;
  const nw = view.netWorth;

  const assets: Array<[string, number]> = [
    ["Accounts with money in them", nw.assets.accountsPositive],
    ["Savings goals", nw.assets.goals],
    ["Investments, at the value you typed in", nw.assets.investments],
    ["Money lent out", nw.assets.lent],
  ];
  const liabilities: Array<[string, number]> = [
    ["Credit cards owed", nw.liabilities.creditCardsOwed],
    ["Money borrowed", nw.liabilities.borrowed],
    ["EMIs still to pay", nw.liabilities.emis],
  ];

  return (
    <div className="flex flex-col gap-6">
      <section aria-label="Net worth" className="rounded-2xl bg-surface p-5">
        <p className="text-[15px] text-muted">Net worth</p>
        <p className="font-display tabular mt-1 break-words text-4xl font-semibold">{fmt(nw.netPaise)}</p>
        {nw.netPaise < 0 ? <p className="mt-2 text-sm font-semibold">You owe more than you hold.</p> : null}
        <p className="mt-2 text-sm text-muted">
          Assets minus what you owe. Each rupee counts once, so moving money between your own places does not change net worth.
          Investments count at the value you typed in.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Breakdown title="Assets" rows={assets} total={nw.assets.total} fmt={fmt} />
        <Breakdown title="Liabilities" rows={liabilities} total={nw.liabilities.total} fmt={fmt} />
      </div>

      <div className="flex flex-wrap gap-2">
        <Link href="/life/money/investments" className="tap inline-flex items-center rounded-xl bg-surface-2 px-4 text-[15px] font-medium">
          Update investment values
        </Link>
        <Link href="/life/money/accounts" className="tap inline-flex items-center rounded-xl bg-surface-2 px-4 text-[15px] font-medium">
          Open accounts
        </Link>
      </div>
    </div>
  );
}
