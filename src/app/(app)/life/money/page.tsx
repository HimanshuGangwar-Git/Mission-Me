"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useLocalValue } from "@/lib/useStore";
import { useApp } from "@/components/AppProvider";
import { Button, EmptyBlock, ErrorBlock, Field, Loading, Sheet, inputClass, useUndo } from "@/components/ui";
import { addMoney, loadDayData, loadMoney, restoreMoney, softDeleteMoney, updateMoney, type NewMoney } from "@/lib/db/data";
import { computeDay, type DayComputed, type DayData } from "@/lib/dayModel";
import { formatINR, parseRupeesToPaise } from "@/lib/money";
import { formatDate, daysInMonth, dayOfMonth } from "@/lib/time";
import { isModuleOn, todayFor } from "@/lib/today";
import type { MoneyEntryRow, MoneyKind } from "@/lib/types";

const CATEGORIES = ["Food", "Transport", "Shopping", "Bills", "Health", "Fun", "Other"];
const PAYMENTS = ["UPI", "Cash", "Card", "Bank", "Wallet"];
const HIDE_KEY = "mm:hide-amounts";

type Form = { id: string | null; kind: "expense" | "income"; amount: string; category: string; payment: string; note: string; date: string };

export default function MoneyPage() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const [data, setData] = useState<DayData | null>(null);
  const [computed, setComputed] = useState<DayComputed | null>(null);
  const [entries, setEntries] = useState<MoneyEntryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hideRaw, setHideRaw] = useLocalValue(HIDE_KEY);
  const hide = hideRaw === "1";
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Loads the month once per data change. State is set only inside the promise callbacks.
  useEffect(() => {
    let cancelled = false;
    loadDayData(app.db, app.userId, app.profile)
      .then(async (d) => {
        const list = await loadMoney(app.db, app.userId, d.today.slice(0, 8) + "01", d.today);
        if (cancelled) return;
        setData(d);
        setComputed(computeDay(d));
        setEntries(list);
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : "Could not load money."));
    return () => {
      cancelled = true;
    };
  }, [app.db, app.userId, app.profile, app.dataVersion]);

  const money = useMemo(() => {
    const list = entries ?? [];
    const spentMonth = list.filter((e) => e.kind === "expense").reduce((s, e) => s + e.amount_paise, 0);
    const spentToday = list.filter((e) => e.kind === "expense" && e.entry_date === today).reduce((s, e) => s + e.amount_paise, 0);
    const byDate = new Map<string, MoneyEntryRow[]>();
    for (const e of list) byDate.set(e.entry_date, [...(byDate.get(e.entry_date) ?? []), e]);
    return { spentMonth, spentToday, byDate: [...byDate.entries()] };
  }, [entries, today]);

  if (!isModuleOn(app.profile, "money")) {
    return <EmptyBlock title="Money is switched off" text="Switch it on in Settings to use it." action={<Link href="/settings" className="font-semibold underline">Open Settings</Link>} />;
  }
  if (error) return <ErrorBlock title="Money could not load" fix={`${error} Check your connection and try again.`} onRetry={() => app.bumpData()} />;
  if (!data || !computed || !entries) return <Loading label="Loading money…" />;

  const safe = computed.safe;
  const toggleHide = () => setHideRaw(hide ? "0" : "1");
  const amt = (paise: number) => (hide ? "₹••••" : formatINR(paise));

  const openNew = (kind: "expense" | "income") =>
    setForm({ id: null, kind, amount: "", category: "Food", payment: "", note: "", date: today });
  const openEdit = (e: MoneyEntryRow) =>
    setForm({
      id: e.id,
      kind: e.kind === "income" ? "income" : "expense",
      amount: String(e.amount_paise / 100),
      category: e.category,
      payment: e.payment_mode ?? "",
      note: e.note,
      date: e.entry_date,
    });

  async function save() {
    if (!form) return;
    setFormError(null);
    const paise = parseRupeesToPaise(form.amount);
    if (paise === null || paise <= 0) return setFormError("Enter the amount in rupees, for example 250.");
    if (form.date > today) return setFormError("That date is in the future.");
    const patch: NewMoney = {
      kind: form.kind as MoneyKind,
      entry_date: form.date,
      amount_paise: paise,
      category: form.kind === "income" ? "Income" : form.category,
      payment_mode: form.kind === "income" ? null : form.payment || null,
      note: form.note.trim(),
    };
    setSaving(true);
    try {
      if (form.id) {
        await updateMoney(app.db, form.id, patch);
        undo.feedback("Entry updated");
      } else {
        await addMoney(app.db, app.userId, patch);
        undo.feedback(form.kind === "income" ? "Income saved" : "Expense saved");
      }
      setForm(null);
      app.bumpData();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Could not save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(e: MoneyEntryRow) {
    await softDeleteMoney(app.db, e.id);
    app.bumpData();
    undo.notify("Entry deleted", async () => {
      await restoreMoney(app.db, e.id);
      app.bumpData();
    });
  }

  async function noSpendToday() {
    await addMoney(app.db, app.userId, { kind: "no_spend", entry_date: today, amount_paise: 0, category: "Other", note: "No spend" });
    app.bumpData();
    undo.feedback("No spend confirmed for today");
  }

  const daysLeft = daysInMonth(today) - dayOfMonth(today) + 1;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">Money</h1>
        <button onClick={toggleHide} aria-pressed={hide} className="tap rounded-full bg-surface-2 px-4 text-[15px]">
          {hide ? "Show amounts" : "Hide amounts"}
        </button>
      </div>

      <section aria-labelledby="safe-h" className="rounded-2xl bg-surface p-5">
        <h2 id="safe-h" className="text-[15px] text-muted">Safe to spend today</h2>
        {safe.status === "not_set" ? (
          <>
            <p className="font-display mt-1 text-2xl font-semibold">Not set yet</p>
            <p className="mt-1 text-[15px] text-muted">Add your monthly income and targets in Settings to see how much is safe to spend each day.</p>
            <Link href="/settings" className="mt-3 inline-block font-semibold underline">Add income</Link>
          </>
        ) : (
          <>
            <p className={`font-display tabular mt-1 text-3xl font-semibold ${safe.status === "over" ? "text-danger" : ""}`}>
              {safe.status === "over" ? `Over by ${amt(safe.overByPaise)}` : amt(safe.safePaise)}
            </p>
            <p className="mt-2 text-sm text-muted tabular">
              ({amt(safe.poolPaise)} left this month ÷ {daysLeft} day{daysLeft === 1 ? "" : "s"}) minus {amt(money.spentToday)} spent today.
            </p>
          </>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-surface p-4">
          <p className="text-sm text-muted">Spent this month</p>
          <p className="font-display tabular text-2xl font-semibold">{amt(money.spentMonth)}</p>
        </div>
        <div className="rounded-2xl bg-surface p-4">
          <p className="text-sm text-muted">Spent today</p>
          <p className="font-display tabular text-2xl font-semibold">{amt(money.spentToday)}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => openNew("expense")}>+ Expense</Button>
        <Button onClick={() => openNew("income")}>+ Income</Button>
        {!computed.facts.spendLogged ? <Button variant="ghost" onClick={noSpendToday}>No spend today</Button> : null}
      </div>

      <section aria-labelledby="list-h" className="flex flex-col gap-4">
        <h2 id="list-h" className="font-display text-xl font-semibold">This month</h2>
        {money.byDate.length === 0 ? (
          <EmptyBlock title="No money logged this month" text="Add your first expense, or confirm a no-spend day." action={<Button variant="primary" onClick={() => openNew("expense")}>Add expense</Button>} />
        ) : (
          money.byDate.map(([date, list]) => (
            <div key={date} className="flex flex-col gap-2">
              <p className="text-sm text-muted">{formatDate(date)}</p>
              <ul className="flex flex-col gap-2">
                {list.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 rounded-xl bg-surface px-4 py-3">
                    <span aria-hidden className={`h-3 w-3 shrink-0 rounded-full ${e.kind === "income" ? "bg-money" : "bg-health"}`} />
                    <button className="tap min-w-0 flex-1 text-left" onClick={() => e.kind !== "no_spend" && openEdit(e)} disabled={e.kind === "no_spend"}>
                      <span className="block truncate text-[16px]">
                        {e.kind === "no_spend" ? "No spend" : e.note || e.category}
                      </span>
                      <span className="block text-sm text-muted">
                        {e.kind === "income" ? "Income" : e.category}
                        {e.payment_mode ? ` · ${e.payment_mode}` : ""}
                      </span>
                    </button>
                    {e.kind !== "no_spend" ? (
                      <span className={`tabular font-semibold ${e.kind === "income" ? "text-money" : ""}`}>
                        {e.kind === "income" ? "+" : "−"}
                        {amt(e.amount_paise)}
                      </span>
                    ) : null}
                    <Button variant="ghost" className="px-2 text-[14px]" onClick={() => remove(e)} aria-label={`Delete ${e.note || e.category}`}>Delete</Button>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      <Sheet
        open={form !== null}
        onClose={() => setForm(null)}
        title={form?.id ? "Edit entry" : form?.kind === "income" ? "Add income" : "Add expense"}
        footer={
          <Button variant="primary" block onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        }
      >
        {form ? (
          <div className="flex flex-col gap-4">
            <Field label="Amount (₹)" error={formError?.includes("rupees") ? formError : null}>
              {(p) => <input {...p} inputMode="decimal" className={`${inputClass} tabular`} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />}
            </Field>
            <Field label="Date">
              {(p) => <input {...p} type="date" max={today} className={inputClass} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />}
            </Field>
            {form.kind === "expense" ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Category">
                  {(p) => (
                    <select {...p} className={inputClass} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                      {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                    </select>
                  )}
                </Field>
                <Field label="Payment">
                  {(p) => (
                    <select {...p} className={inputClass} value={form.payment} onChange={(e) => setForm({ ...form, payment: e.target.value })}>
                      <option value="">Not set</option>
                      {PAYMENTS.map((x) => <option key={x}>{x}</option>)}
                    </select>
                  )}
                </Field>
              </div>
            ) : null}
            <Field label="Note">
              {(p) => <input {...p} className={inputClass} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />}
            </Field>
            {formError && !formError.includes("rupees") ? <p role="alert" className="text-sm text-danger">{formError}</p> : null}
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
