"use client";

import { useActionState, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, Field, inputClass } from "@/components/ui";
import { updateProfile } from "@/lib/db/data";
import { fetchAllUserData, download, toCsv } from "@/lib/export";
import { parseRupeesToPaise } from "@/lib/money";
import { parseTimeToMinutes } from "@/lib/time";
import { MODULES } from "@/lib/today";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { signOutAction } from "@/app/login/actions";
import { deleteAccountAction, type DeleteState } from "./actions";

const LIFE_AREAS = ["Work", "Money", "Health", "Personal"];

export default function SettingsPage() {
  const app = useApp();
  const p = app.profile;
  const [name, setName] = useState(p.display_name);
  const [wake, setWake] = useState(p.wake_time?.slice(0, 5) ?? "07:00");
  const [sleep, setSleep] = useState(p.sleep_time?.slice(0, 5) ?? "23:00");
  const [debrief, setDebrief] = useState(p.debrief_time.slice(0, 5));
  const [dayEnd, setDayEnd] = useState(p.day_end_time.slice(0, 5));
  const [water, setWater] = useState(String(p.water_target_ml));
  const [sleepTarget, setSleepTarget] = useState(String(p.sleep_target_minutes / 60));
  const [move, setMove] = useState(String(p.movement_target_minutes));
  const [theme, setTheme] = useState(p.theme);
  const [areas, setAreas] = useState<string[]>(p.life_areas);
  const [modules, setModules] = useState<string[]>(MODULES.map((m) => m.key).filter((k) => !p.disabled_modules.includes(k)));
  const [income, setIncome] = useState(p.monthly_income_paise !== null ? String(p.monthly_income_paise / 100) : "");
  const [savings, setSavings] = useState(String(p.savings_target_paise / 100));
  const [bills, setBills] = useState(String(p.fixed_bills_paise / 100));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteState, deleteForm, deletePending] = useActionState<DeleteState, FormData>(deleteAccountAction, {});

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function save() {
    setError(null);
    setMessage(null);
    const times = [wake, sleep, debrief, dayEnd].map((t) => parseTimeToMinutes(t));
    if (times.some((t) => t === null)) return setError("Times must look like 07:00.");
    const waterN = Number(water);
    const sleepH = Number(sleepTarget);
    const moveN = Number(move);
    if (!Number.isInteger(waterN) || waterN < 100 || waterN > 10000) return setError("Water target: between 100 and 10000 ml.");
    if (!(sleepH >= 1 && sleepH <= 24)) return setError("Sleep target: between 1 and 24 hours.");
    if (!Number.isInteger(moveN) || moveN < 0 || moveN > 600) return setError("Movement target: whole minutes, up to 600.");
    const inc = income.trim() ? parseRupeesToPaise(income) : null;
    const sav = savings.trim() ? parseRupeesToPaise(savings) : 0;
    const bil = bills.trim() ? parseRupeesToPaise(bills) : 0;
    if ((income.trim() && inc === null) || sav === null || bil === null) return setError("Money is in rupees, for example 50000.");
    if (areas.length === 0) return setError("Pick at least one life area.");

    setBusy(true);
    try {
      await updateProfile(app.db, app.userId, {
        display_name: name.trim(),
        wake_time: wake,
        sleep_time: sleep,
        debrief_time: debrief,
        day_end_time: dayEnd,
        water_target_ml: waterN,
        sleep_target_minutes: Math.round(sleepH * 60),
        movement_target_minutes: moveN,
        theme,
        life_areas: areas,
        disabled_modules: MODULES.map((m) => m.key).filter((k) => !modules.includes(k)),
        monthly_income_paise: inc,
        savings_target_paise: sav,
        fixed_bills_paise: bil,
      });
      await app.refreshProfile();
      app.bumpData();
      setMessage("Saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function changePassword() {
    setError(null);
    setMessage(null);
    if (password.length < 8) return setError("Use at least 8 characters.");
    const { error: err } = await getBrowserSupabase().auth.updateUser({ password });
    if (err) return setError("Could not change the password. Sign in again and retry.");
    setPassword("");
    setMessage("Password changed.");
  }

  async function exportData(kind: "json" | "csv") {
    setBusy(true);
    setError(null);
    try {
      const data = await fetchAllUserData(app.db);
      const stamp = new Date().toISOString().slice(0, 10);
      if (kind === "json") download(`mission-me-${stamp}.json`, JSON.stringify(data, null, 2), "application/json");
      else download(`mission-me-${stamp}.csv`, toCsv(data), "text/csv");
      setMessage(`Exported as ${kind.toUpperCase()}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-8 pb-8">
      <h1 className="font-display text-3xl font-semibold">Settings</h1>
      {message ? <p role="status" className="rounded-xl bg-surface-2 p-3">{message}</p> : null}
      {error ? <p role="alert" className="rounded-xl bg-surface-2 p-3 text-danger">{error}</p> : null}

      <section aria-labelledby="profile-h" className="flex flex-col gap-4 rounded-2xl bg-surface p-5">
        <h2 id="profile-h" className="font-display text-xl font-semibold">Profile and times</h2>
        <Field label="Name">{(f) => <input {...f} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Wake-up">{(f) => <input {...f} type="time" className={inputClass} value={wake} onChange={(e) => setWake(e.target.value)} />}</Field>
          <Field label="Sleep">{(f) => <input {...f} type="time" className={inputClass} value={sleep} onChange={(e) => setSleep(e.target.value)} />}</Field>
          <Field label="Debrief time">{(f) => <input {...f} type="time" className={inputClass} value={debrief} onChange={(e) => setDebrief(e.target.value)} />}</Field>
          <Field label="Day ends at" hint="Work before this time counts for the day before.">{(f) => <input {...f} type="time" className={inputClass} value={dayEnd} onChange={(e) => setDayEnd(e.target.value)} />}</Field>
        </div>
      </section>

      <section aria-labelledby="targets-h" className="flex flex-col gap-4 rounded-2xl bg-surface p-5">
        <h2 id="targets-h" className="font-display text-xl font-semibold">Health targets</h2>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Water (ml)">{(f) => <input {...f} inputMode="numeric" className={`${inputClass} tabular`} value={water} onChange={(e) => setWater(e.target.value)} />}</Field>
          <Field label="Sleep (h)">{(f) => <input {...f} inputMode="decimal" className={`${inputClass} tabular`} value={sleepTarget} onChange={(e) => setSleepTarget(e.target.value)} />}</Field>
          <Field label="Movement (min)">{(f) => <input {...f} inputMode="numeric" className={`${inputClass} tabular`} value={move} onChange={(e) => setMove(e.target.value)} />}</Field>
        </div>
      </section>

      <section aria-labelledby="money-h" className="flex flex-col gap-4 rounded-2xl bg-surface p-5">
        <h2 id="money-h" className="font-display text-xl font-semibold">Money targets (₹ per month)</h2>
        <Field label="Income" hint="Needed for safe to spend.">{(f) => <input {...f} inputMode="decimal" className={`${inputClass} tabular`} value={income} onChange={(e) => setIncome(e.target.value)} />}</Field>
        <Field label="Savings target">{(f) => <input {...f} inputMode="decimal" className={`${inputClass} tabular`} value={savings} onChange={(e) => setSavings(e.target.value)} />}</Field>
        <Field label="Fixed bills, total">{(f) => <input {...f} inputMode="decimal" className={`${inputClass} tabular`} value={bills} onChange={(e) => setBills(e.target.value)} />}</Field>
      </section>

      <section aria-labelledby="areas-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <h2 id="areas-h" className="font-display text-xl font-semibold">Life areas</h2>
        {LIFE_AREAS.map((a) => (
          <label key={a} className="tap flex items-center gap-3">
            <input type="checkbox" className="h-5 w-5 accent-[var(--marigold)]" checked={areas.includes(a)} onChange={() => setAreas((v) => toggle(v, a))} /> {a}
          </label>
        ))}
      </section>

      <section aria-labelledby="modules-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <h2 id="modules-h" className="font-display text-xl font-semibold">Modules</h2>
        <p className="text-sm text-muted">A switched-off module disappears from the app and from the score.</p>
        {MODULES.map((m) => (
          <label key={m.key} className="tap flex items-center justify-between gap-3">
            <span>{m.label}</span>
            <input type="checkbox" role="switch" className="h-6 w-11 accent-[var(--marigold)]" checked={modules.includes(m.key)} onChange={() => setModules((v) => toggle(v, m.key))} />
          </label>
        ))}
      </section>

      <section aria-labelledby="theme-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <h2 id="theme-h" className="font-display text-xl font-semibold">Theme</h2>
        <select aria-label="Theme" className={inputClass} value={theme} onChange={(e) => setTheme(e.target.value as typeof theme)}>
          <option value="system">Follow my phone or laptop</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </section>

      <div className="sticky bottom-24 z-10 md:bottom-4">
        <Button variant="primary" block onClick={save} disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button>
      </div>

      <section aria-labelledby="account-h" className="flex flex-col gap-4 rounded-2xl bg-surface p-5">
        <h2 id="account-h" className="font-display text-xl font-semibold">Account</h2>
        <Field label="New password">{(f) => <input {...f} type="password" autoComplete="new-password" minLength={8} className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Button onClick={changePassword} disabled={!password}>Change password</Button>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => exportData("json")} disabled={busy}>Export all data (JSON)</Button>
          <Button onClick={() => exportData("csv")} disabled={busy}>Export all data (CSV)</Button>
        </div>
        <form action={signOutAction}>
          <Button type="submit" block>Sign out</Button>
        </form>
      </section>

      <section aria-labelledby="delete-h" className="flex flex-col gap-3 rounded-2xl border border-danger/40 bg-surface p-5">
        <h2 id="delete-h" className="font-display text-xl font-semibold text-danger">Delete account</h2>
        <p className="text-[15px]">This deletes your account and all your data. It cannot be undone. Export first if you want a copy.</p>
        <form action={deleteForm} className="flex flex-col gap-3">
          <Field label="Type DELETE to confirm" error={deleteState.error ?? null}>
            {(f) => <input {...f} name="confirm" autoComplete="off" className={inputClass} />}
          </Field>
          <Button type="submit" variant="danger" disabled={deletePending}>{deletePending ? "Deleting…" : "Delete my account"}</Button>
        </form>
      </section>
    </div>
  );
}
