"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useApp } from "@/components/AppProvider";
import { Screen } from "@/components/Screen";
import { EmptyBlock, ErrorBlock, Loading } from "@/components/ui";
import { loadMoneyData } from "@/lib/db/money";
import { buildMoneyView, type MoneyData, type MoneyView } from "@/lib/finance/view";
import { formatINR } from "@/lib/money";
import { isModuleOn, todayFor } from "@/lib/today";
import { useLocalValue } from "@/lib/useStore";
import { MoneyNav } from "./MoneyNav";

export const HIDE_AMOUNTS_KEY = "mm:hide-amounts";

export type MoneyContext = {
  db: ReturnType<typeof useApp>["db"];
  userId: string;
  data: MoneyData;
  view: MoneyView;
  /** The user's day, in the app's time zone. */
  today: string;
  /** Formats an amount, or hides it when the user has chosen Hide amounts. */
  fmt: (paise: number) => string;
  hidden: boolean;
};

/**
 * Every Money screen uses this. It checks the module is on, loads the rows once, works out the view,
 * and shows the loading, error and empty states. Children get the numbers through `ctx`.
 */
export function MoneyScreen({ title, children, actions }: { title: string; children: (ctx: MoneyContext) => ReactNode; actions?: ReactNode }) {
  const app = useApp();
  const today = todayFor(app.profile);
  const [hideRaw, setHideRaw] = useLocalValue(HIDE_AMOUNTS_KEY);
  const hidden = hideRaw === "1";
  const [loaded, setLoaded] = useState<{ data: MoneyData; view: MoneyView } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadMoneyData(app.db, app.userId)
      .then((data) => {
        if (cancelled) return;
        setError(null);
        setLoaded({ data, view: buildMoneyView(data, app.profile, today) });
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load money.");
      });
    return () => {
      cancelled = true;
    };
  }, [app.db, app.userId, app.profile, app.dataVersion, today]);

  if (!isModuleOn(app.profile, "money")) {
    return (
      <Screen title="Money">
        <EmptyBlock
          title="Money is switched off"
          text="Switch it on in Settings to use it."
          action={
            <Link href="/settings" className="tap inline-flex items-center font-semibold underline">
              Open Settings
            </Link>
          }
        />
      </Screen>
    );
  }
  if (error) {
    return (
      <Screen title={title}>
        <ErrorBlock title="Money could not load" fix={`${error} Check your connection, then try again.`} onRetry={() => app.bumpData()} />
      </Screen>
    );
  }
  if (!loaded)
    return (
      <Screen title={title}>
        <Loading label="Loading money…" />
      </Screen>
    );

  const ctx: MoneyContext = {
    db: app.db,
    userId: app.userId,
    data: loaded.data,
    view: loaded.view,
    today,
    hidden,
    fmt: (paise: number) => (hidden ? "₹••••" : formatINR(paise)),
  };

  return (
    <Screen title={title}>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {actions}
        <button
          type="button"
          onClick={() => setHideRaw(hidden ? "0" : "1")}
          aria-pressed={hidden}
          className="tap rounded-full bg-surface-2 px-4 text-[15px]"
        >
          {hidden ? "Show amounts" : "Hide amounts"}
        </button>
      </div>
      <MoneyNav />
      {loaded.view.balancesAddUp ? null : (
        <ErrorBlock
          title="Balances do not add up"
          fix="A row points at something that no longer exists. Check your transfers and loans, or ask for help before you rely on the balances."
        />
      )}
      {children(ctx)}
    </Screen>
  );
}
